#!/usr/bin/env node
/**
 * The search step (docs/course-search.md): looks for pages for every skill of an exam and adds them to the shortlist.
 * The candidate generator only takes a page that shares most of a skill's words; this step ranks everything that
 * learnsync knows, also the areas it has only addresses of, and GitHub Docs for a GitHub exam (GH-*). It searches the
 * cache, so it costs the sites nothing. No AI runs here, and what is found is judged like every other candidate.
 *
 *   node scripts/course-search.mjs <CODE> [--run-dir DIR] [--candidates FILE] [--answers DIR] [--out FILE] [--only-new]
 *       For the shortlist of a run (course-candidates.mjs, with the pages a model named when course-propose.mjs
 *       merge has run). Writes <CODE>.merged.json, which course-judge.mjs prepare reads. The search phrases of the
 *       model's answers (<CODE>.*.proposals.json) are searched for as well.
 *   node scripts/course-search.mjs <CODE> --gaps [--course FILE] [--run-dir DIR] ...
 *       The gap round: only for the skills that no page of a course covers, because they have none or supporting pages
 *       only (default: the course the run has built, else the one on the site). Takes more pages per skill and, because
 *       only few skills are left, also asks the search of Microsoft Learn (for GH-* that of GitHub Docs too), which
 *       reads the text of the pages. Leaves out what a judge or the maintainer has already decided. Writes
 *       <CODE>.gaps.json, which course-judge.mjs prepare --gaps reads.
 *   ... --print
 *       Prints the pages per skill with their closest sentence, for a person to choose from, and writes no shortlist.
 *
 *   --offline                     asks no site anything: a page that learnsync has no title for is left out
 *   --limit N, --github-limit N   pages kept per skill (default 10 and 15; in a gap round 30 each)
 *
 * A page that the cache has no text for is read on its site, one at a time, so that the judge has something to quote.
 * What the sites answer is kept in the run (search/<CODE>.answers.json): nothing is asked twice.
 *
 * Inputs: the stored study guide (for the exam's name) and learnsync's data (LEARNSYNC_DIR or GitHub main).
 * Exit code: 0 done, 1 a site did not answer everything (the file is written with what is known; run it again later
 * and only the rest is asked), 2 usage or input error.
 */

import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadPools } from "./course-candidates.mjs";
import { readGuides } from "./course-source.mjs";
import { buildCacheSearch } from "./lib/course-cache-search.mjs";
import { eachPick } from "./lib/course-format.mjs";
import {
  githubSearch,
  learnSearch,
  remembered,
} from "./lib/course-live-search.mjs";
import { readPages } from "./lib/course-page.mjs";
import { searchPhrases, validateProposals } from "./lib/course-propose.mjs";
import {
  answersFile,
  courseFile,
  gapsFile,
  judgeDir,
  judgedFiles,
  mergedFile,
  proposeDir,
  readJson,
  savedAnswers,
  shortlistFile,
} from "./lib/course-run.mjs";
import {
  SEARCH_LIMITS,
  gapCandidates,
  judgedPairs,
  mergeFound,
  searchTasks,
} from "./lib/course-search.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = `Usage: node scripts/course-search.mjs <CODE> [--run-dir DIR] [--candidates FILE] [--answers DIR] [--out FILE] [--only-new] [--print]
                                    [--gaps [--course FILE]] [--offline] [--limit N] [--github-limit N]`;

const VALUES = {
  "--run-dir": "runDir",
  "--candidates": "candidates",
  "--answers": "answers",
  "--out": "out",
  "--course": "course",
  "--limit": "limit",
  "--github-limit": "githubLimit",
};
const FLAGS = {
  "--only-new": "onlyNew",
  "--print": "print",
  "--gaps": "gaps",
  "--offline": "offline",
};

function parseArgs(argv) {
  const options = {
    code: null,
    gaps: false,
    offline: false,
    onlyNew: false,
    print: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (Object.hasOwn(FLAGS, arg)) options[FLAGS[arg]] = true;
    else if (Object.hasOwn(VALUES, arg)) {
      if (argv[i + 1] === undefined) throw new Error(`${arg} needs a value`);
      options[VALUES[arg]] = argv[++i];
    } else if (arg.startsWith("-")) throw new Error(`Unknown option ${arg}`);
    else if (options.code) throw new Error("Only one exam code can be given");
    else options.code = arg.toUpperCase();
  }
  if (!options.code) throw new Error("An exam code is required");
  for (const key of ["limit", "githubLimit"])
    if (options[key] !== undefined) {
      const n = Number(options[key]);
      if (!Number.isInteger(n) || n < 1)
        throw new Error("a limit must be a whole number of at least 1");
      options[key] = n;
    }
  if (options.course && !options.gaps)
    throw new Error("--course is the course of a gap round: add --gaps");
  if (options.gaps && options.candidates)
    throw new Error(
      "--gaps takes its skills from a course: use --course, not --candidates",
    );
  return options;
}

/** The search phrases of the model's answers for this exam: Map(task key -> [phrase]). */
function phrasesOf(dir, code, log) {
  if (!existsSync(dir)) return new Map();
  const answers = [];
  for (const name of readdirSync(dir)
    .filter((f) => f.startsWith(`${code}.`) && f.endsWith(".proposals.json"))
    .sort()) {
    const batch = join(dir, name.replace(/\.proposals\.json$/, ""));
    const checked = validateProposals(
      readJson(`${batch}.propose-batch.json`, "the batch file"),
      readJson(join(dir, name), name),
    );
    if (checked.problems.length > 0)
      log(
        `warning: ${name} is not valid (node scripts/course-propose.mjs check ${batch}): its valid entries are used`,
      );
    answers.push(checked);
  }
  return searchPhrases(answers);
}

/** The pages found for one skill, as lines of text. `shownUnder` says where a page already is in the course. */
export function describeFound(task, shownUnder = new Map()) {
  const lines = [`${task.text}  (${task.domain} > ${task.group})`];
  if (task.candidates.length === 0) lines.push("  nothing found");
  for (const c of task.candidates) {
    const under = shownUnder.get(c.target.path);
    lines.push(
      `  ${c.title}  ${c.target.path}${under ? `  [already under "${under}"]` : ""}`,
    );
    const said = (c.excerpts ?? []).filter(
      (e) => e.where !== "heading on the page",
    );
    if (said[0]) lines.push(`      ${said[0].text}`);
  }
  return lines;
}

/** What a gap round starts from: the skills that no page of the course covers, and what has been decided about them. */
function gapRound(code, options, { root, where }) {
  const course = readJson(
    courseFile(where, code, { root, given: options.course ?? null }),
    "the course file",
  );
  if (course.code !== code)
    throw new Error(`the course file is for ${course.code}, not ${code}`);
  const judged = judgedPairs(judgedFiles(judgeDir(where), code));
  for (const { taskKey, path } of course.rejected ?? [])
    judged.add(`${taskKey}|${path}`);
  // only a run knows what its course was built from, and what an earlier gap round has found
  const ofTheRun = (file, what) =>
    options.runDir && existsSync(file) ? readJson(file, what) : null;
  return {
    judged,
    shownUnder: new Map(
      [...eachPick(course)].map(({ task, pick }) => [
        pick.target.path,
        task.text ?? task.key,
      ]),
    ),
    candidates: gapCandidates({
      code,
      course,
      base: ofTheRun(shortlistFile(where, code), "the candidates file"),
      gaps: ofTheRun(gapsFile(where, code), "the gap round's file"),
      judged,
    }),
  };
}

/** The command line, dependencies injectable. Returns the exit code. */
export async function main(argv, deps = {}) {
  const {
    env = process.env,
    log = console.log,
    error = console.error,
    fetchImpl = globalThis.fetch,
    wait,
    root = repoRoot,
    tmp = tmpdir(),
    loadPoolsImpl = loadPools,
  } = deps;
  let options;
  try {
    options = parseArgs(argv);
  } catch (e) {
    error(`${e.message}\n${USAGE}`);
    return 2;
  }
  const { code, gaps } = options;
  const where = { runDir: options.runDir, tmp };

  let candidates;
  let judged = new Set();
  let shownUnder = new Map();
  let exam;
  let phrases;
  let answers;
  let loaded;
  try {
    const guide = readGuides(
      env.LEARN_EXAMS_FILE ||
        join(root, "src", "data_files", "learn-exams.json"),
    ).get(code);
    exam = { code, name: guide?.name ?? null };
    if (gaps) {
      ({ candidates, judged, shownUnder } = gapRound(code, options, {
        root,
        where,
      }));
      if (candidates.tasks.length === 0) {
        log(`${code}: every skill has a page. There is no gap to fill.`);
        return 0;
      }
    } else {
      const file = options.candidates ?? shortlistFile(where, code);
      candidates = readJson(file, "the candidates file");
      if (candidates.code !== code)
        throw new Error(`${file} is for ${candidates.code}, not ${code}`);
      log(`Adding to ${file}`);
    }
    phrases = phrasesOf(options.answers ?? proposeDir(where), code, log);
    answers = savedAnswers(answersFile(where, code));
    // the search has no use for the list of Learn's courses, so Learn is not asked for it
    loaded = await loadPoolsImpl({ root, env, fetchImpl, courseList: [] });
  } catch (e) {
    error(`Cannot load the inputs: ${e.message}`);
    return 2;
  }
  const { pools, docs } = loaded;

  const client = { fetchImpl, ...(wait ? { wait } : {}) };
  const { found, asked, failed } = await searchTasks({
    tasks: candidates.tasks,
    exam,
    cache: buildCacheSearch({ pools, ...docs }),
    live:
      gaps && !options.offline
        ? {
            learn: remembered(learnSearch(client), answers.learn),
            github: remembered(githubSearch(client), answers.github),
          }
        : null,
    phrases,
    families: candidates.exam?.families,
  });
  if (asked > 0) answers.save();

  const limits = SEARCH_LIMITS[gaps ? "gaps" : "first"];
  const merge = () =>
    mergeFound({
      candidates,
      found,
      pools,
      judged,
      pages: answers.pages,
      limits: {
        learn: options.limit ?? limits.learn,
        github: options.githubLimit ?? limits.github,
      },
      holdUnread: !options.offline,
      onlyNew: options.onlyNew,
    });
  let { candidates: merged, report } = merge();
  const unreadable = [];
  // a page that turns out to be gone or moved makes room for the next one, which may have to be read as well
  while (!options.offline && report.unread.length > 0) {
    log(
      `Reading ${report.unread.length} pages that the cache has no text for, one at a time...`,
    );
    const read = await readPages(report.unread, { ...client, markdown: true });
    for (const [path, page] of read) {
      answers.pages.set(path, page);
      if (page instanceof Error) unreadable.push(`${path} (${page.message})`);
    }
    answers.save();
    ({ candidates: merged, report } = merge());
  }

  if (options.print)
    for (const task of merged.tasks)
      for (const line of describeFound(task, shownUnder)) log(line);
  const withPhrases = candidates.tasks.filter((t) => phrases.has(t.key)).length;
  log(
    `${code}: searched the cache${asked ? ` and asked the sites ${asked} questions` : ""} for ${report.tasks} ${gaps ? "skills that no page covers" : "skills"}${withPhrases ? ` (${withPhrases} with search phrases of a model)` : ""}.`,
  );
  log(
    `  ${report.found} pages found: ${report.alreadyCandidates} were on the shortlist, ${report.added} are new (${report.addedByKind.docs} documentation pages, ${report.addedByKind.module} modules${report.addedByKind.github ? `, ${report.addedByKind.github} GitHub Docs pages` : ""}) for ${report.tasksWithNew} skills${report.alreadyJudged ? `; ${report.alreadyJudged} left out because they were judged before` : ""}`,
  );
  const reasons = Object.entries(report.dropped).sort((a, b) => b[1] - a[1]);
  if (reasons.length > 0)
    log(
      `  dropped by a hard filter: ${reasons.map(([k, n]) => `${k} ${n}`).join(", ")}`,
    );
  if (options.offline && report.unread.length > 0)
    log(
      `  ${report.unread.length} pages that the cache has no text for were not read (--offline): a judge has little to go by`,
    );
  if (report.tasksWithoutCandidates.length > 0)
    log(
      `  ${report.tasksWithoutCandidates.length} skills have no candidate at all: ${report.tasksWithoutCandidates.join("; ")}`,
    );
  if (!options.print) {
    const out =
      options.out ?? (gaps ? gapsFile(where, code) : mergedFile(where, code));
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify(merged, null, 2)}\n`);
    log(`Wrote ${out}`);
  }
  if (failed.length > 0)
    error(
      `${failed.length} of ${asked} questions got no answer, so pages may be missing. The first: "${failed[0].query}" (${failed[0].error})`,
    );
  if (unreadable.length > 0)
    error(
      `${unreadable.length} pages could not be read, so a judge has little to go by. The first: ${unreadable[0]}`,
    );
  if (failed.length + unreadable.length === 0) return 0;
  error("Run it again later: only what is missing is asked again.");
  return 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(e.message);
      process.exit(2);
    },
  );
}
