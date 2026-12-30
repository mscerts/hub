#!/usr/bin/env node
/**
 * Model proposals (docs/course-proposals.md): a model names, from its own knowledge, the Microsoft Learn pages for
 * each task of an exam's study guide (for a GitHub exam also pages of GitHub Docs), and the phrases to search the
 * documentation for; the pages that exist join the shortlist of the candidate generator as a fifth source, P5, and
 * are judged like every other candidate. No AI runs here: the prompts are files a person or an agent session gives
 * to a model, and the answers are files they save back.
 *
 *   node scripts/course-propose.mjs prepare <CODE> [--group TEXT] [--out DIR]
 *       One batch per skill group of the stored study guide: <prefix>.propose-batch.json and <prefix>.propose.md
 *       (the prompt) in DIR (default <tmp>/course-propose), <prefix> being <CODE>.<nn>-<group>. Only the tasks
 *       go to the model, never what the word search found.
 *   node scripts/course-propose.mjs check <prefix>
 *       Validates <prefix>.proposals.json (the model's answer) against the batch. Exit 1 when it is not valid.
 *   node scripts/course-propose.mjs merge <CODE> [--candidates FILE] [--answers DIR] [--out FILE] [--only-new] [--probe]
 *       Looks every proposed page up in learnsync's catalogs (its address, Learn's moves, then its title) and adds
 *       the ones that exist to the shortlist as P5 (a page the word search had is marked alsoProposed). Writes
 *       <CODE>.merged.json beside the candidates file, which course-search.mjs and course-judge.mjs prepare read,
 *       and OUT.report.json, and prints what became of the proposals. --only-new keeps the new candidates only, to
 *       judge just them. --probe asks the sites themselves (one request each, PROBE_DELAY_MS apart, default 250):
 *       Learn's own redirects find the pages that moved, which learnsync's move list lacks, and the pages without a
 *       text in the catalog (Power BI, Teams, Purview, ... and GitHub Docs) are read so that they can be judged.
 *   ... prepare|merge <CODE> --gaps [--course FILE]
 *       The gap round (docs/course-search.md): only the skills that no page of a course covers (default: the course the
 *       run has built, else the one on the site). The files are named <CODE>.gaps-..., merge writes <CODE>.gaps.json.
 *
 * Inputs: the stored guide (src/data_files/learn-exams.json, LEARN_EXAMS_FILE); for merge also the candidates file
 * of scripts/course-candidates.mjs and learnsync's data (LEARNSYNC_DIR or GitHub main, with the documentation
 * files: about 50 MB).
 * Exit code: 0 done, 1 an answer is not valid, 2 usage or input error.
 */

import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadPools } from "./course-candidates.mjs";
import { readGuides } from "./course-source.mjs";
import { parseGuide } from "./lib/course-guide.mjs";
import { flattenTasks } from "./lib/course-status.mjs";
import {
  buildProposalBatches,
  mergeProposals,
  probeLiveMoves,
  proposalPrompt,
  validateProposals,
} from "./lib/course-propose.mjs";
import { readPages } from "./lib/course-page.mjs";
import {
  answersFile,
  batchName,
  courseFile,
  gapRoundName,
  gapsFile,
  judgeDir,
  judgedFiles,
  mergedFile,
  proposeDir,
  readJson,
  savedAnswers,
  shortlistFile,
} from "./lib/course-run.mjs";
import { gapCandidates, judgedPairs } from "./lib/course-search.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = `Usage: node scripts/course-propose.mjs prepare <CODE> [--group TEXT] [--out DIR] [--run-dir DIR] [--candidates FILE] [--gaps [--course FILE]]
       node scripts/course-propose.mjs check <prefix>
       node scripts/course-propose.mjs merge <CODE> [--candidates FILE] [--answers DIR] [--out FILE] [--run-dir DIR] [--only-new] [--probe] [--gaps [--course FILE]]`;
const COMMANDS = ["prepare", "check", "merge"];

function parseArgs(argv) {
  const options = {
    command: null,
    subject: null,
    group: null,
    out: null,
    runDir: null,
    candidates: null,
    answers: null,
    course: null,
    gaps: false,
    onlyNew: false,
    probe: false,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--only-new") options.onlyNew = true;
    else if (arg === "--probe") options.probe = true;
    else if (arg === "--gaps") options.gaps = true;
    else if (
      [
        "--group",
        "--out",
        "--run-dir",
        "--candidates",
        "--answers",
        "--course",
      ].includes(arg)
    ) {
      if (argv[i + 1] === undefined) throw new Error(`${arg} needs a value`);
      const key = arg === "--run-dir" ? "runDir" : arg.slice(2);
      options[key] = argv[++i];
    } else if (arg.startsWith("-")) throw new Error(`Unknown option ${arg}`);
    else positional.push(arg);
  }
  if (positional.length === 0) throw new Error("A command is required");
  [options.command, options.subject] = positional;
  if (!COMMANDS.includes(options.command))
    throw new Error(`Unknown command ${options.command}`);
  if (positional.length > 2) throw new Error("Too many arguments");
  if (!options.subject)
    throw new Error(
      options.command === "check"
        ? "A file prefix is required"
        : "An exam code is required",
    );
  if (options.command !== "check")
    options.subject = options.subject.toUpperCase();
  if (options.course && !options.gaps)
    throw new Error("--course is the course of a gap round: add --gaps");
  if (options.gaps && options.candidates)
    throw new Error(
      "--gaps takes its skills from a course: use --course, not --candidates",
    );
  return options;
}

const write = (file, data) =>
  writeFileSync(
    file,
    typeof data === "string" ? data : `${JSON.stringify(data, null, 2)}\n`,
  );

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
  try {
    if (options.command === "prepare")
      return prepare(options, { env, log, error, root, tmp });
    if (options.command === "check") return check(options, { log, error });
    return await merge(options, {
      env,
      log,
      error,
      fetchImpl,
      wait,
      root,
      tmp,
      loadPoolsImpl,
    });
  } catch (e) {
    error(e.message);
    return 2;
  }
}

/**
 * What a gap round starts from: the skills no page of the course covers, as a candidates file, and what a judge or the
 * maintainer has already decided about them.
 */
function gapRound(code, options, { root, where }) {
  const course = readJson(
    courseFile(where, code, { root, given: options.course }),
    "the course file",
  );
  if (course.code !== code)
    throw new Error(`the course file is for ${course.code}, not ${code}`);
  const judged = judgedPairs(judgedFiles(judgeDir(where), code));
  for (const { taskKey, path } of course.rejected ?? [])
    judged.add(`${taskKey}|${path}`);
  // only a run knows what its course was built from
  const own = (file) =>
    options.runDir && existsSync(file) ? readJson(file, file) : null;
  return {
    course,
    judged,
    candidates: gapCandidates({
      code,
      course,
      base: own(shortlistFile(where, code)),
      gaps: own(gapsFile(where, code)),
      judged,
    }),
  };
}

function prepare(options, { env, log, error, root, tmp }) {
  const code = options.subject;
  const where = { runDir: options.runDir, tmp };
  const outDir = options.out ?? proposeDir(where);
  if (options.gaps) {
    const { course, candidates } = gapRound(code, options, { root, where });
    if (candidates.tasks.length === 0) {
      log(`${code}: every skill has a page. There is no gap to fill.`);
      return 0;
    }
    return writeBatches(options, {
      batches: buildProposalBatches({
        tasks: candidates.tasks,
        exam: { code, name: course.name ?? null },
        guideHash: candidates.inputs.guideHash,
        docPrefixes: docPrefixesOf(candidates),
      }),
      name: `${gapRoundName(outDir, code, ".proposals.json")}-`,
      outDir,
      log,
      error,
    });
  }
  const guides = readGuides(
    env.LEARN_EXAMS_FILE || join(root, "src", "data_files", "learn-exams.json"),
  );
  const stored = guides.get(code);
  if (!stored) {
    error(`No stored study guide text for ${code}.`);
    return 2;
  }
  const guide = { ...parseGuide(stored.lines), hash: stored.hash };
  if (!guide.ok) {
    error(`${code}: the study guide does not parse completely.`);
    return 2;
  }
  const candPath =
    options.candidates ??
    (options.runDir
      ? join(options.runDir, "candidates", `${code}.candidates.json`)
      : null);
  return writeBatches(options, {
    batches: buildProposalBatches({
      tasks: flattenTasks(guide),
      exam: { code, name: stored.name ?? null },
      guideHash: stored.hash ?? null,
      docPrefixes:
        candPath && existsSync(candPath)
          ? docPrefixesOf(readJson(candPath, "the candidates file"))
          : null,
    }),
    name: "",
    outDir,
    log,
    error,
  });
}

/** The areas of the documentation that the exam's own course uses, as a hint for the model. */
const docPrefixesOf = (candidates) =>
  [
    ...new Set([
      ...(candidates?.exam?.families ?? []),
      ...(candidates?.exam?.sections ?? []),
    ]),
  ].slice(0, 20);

/** Writes the batch and the prompt of every skill group: <CODE>.<name><nn>-<group>.propose-batch.json / .propose.md */
function writeBatches(options, { batches, name, outDir, log, error }) {
  const code = options.subject;
  if (options.group) {
    const needle = options.group.toLowerCase();
    batches = batches.filter((b) =>
      `${b.group.domain} ${b.group.title}`.toLowerCase().includes(needle),
    );
    if (batches.length === 0) {
      error(`No skill group of ${code} contains "${options.group}".`);
      return 2;
    }
  }
  mkdirSync(outDir, { recursive: true });
  let total = 0;
  batches.forEach((batch, i) => {
    const prefix = join(
      outDir,
      `${code}.${name}${batchName(i, batches.length, batch.group.title)}`,
    );
    const prompt = proposalPrompt(batch);
    write(`${prefix}.propose-batch.json`, batch);
    write(`${prefix}.propose.md`, prompt);
    const tokens = Math.ceil(prompt.length / 4);
    total += tokens;
    log(
      `${prefix}: ${batch.tasks.length} tasks, prompt about ${tokens} tokens`,
    );
  });
  log(
    `${batches.length} batches, about ${total} prompt tokens in all. Files are in ${outDir}`,
  );
  return 0;
}

function check(options, { log, error }) {
  const prefix = options.subject;
  const batch = readJson(`${prefix}.propose-batch.json`, "the batch file");
  const file = readJson(`${prefix}.proposals.json`, "the proposals file");
  const { problems, tasks, searches } = validateProposals(batch, file);
  if (problems.length > 0) {
    for (const p of problems) error(`  ${p}`);
    error(
      `${problems.length} problem${problems.length === 1 ? "" : "s"} in ${prefix}.proposals.json: the model corrects only these entries.`,
    );
    return 1;
  }
  const pages = [...tasks.values()].reduce((n, list) => n + list.length, 0);
  const empty = batch.tasks.filter(
    (t) => !tasks.has(t.key) || tasks.get(t.key).length === 0,
  ).length;
  log(
    `${prefix}: ${tasks.size} of ${batch.tasks.length} tasks answered, ${pages} pages proposed${empty ? `, ${empty} tasks without a page` : ""}, search phrases for ${searches.size} tasks.`,
  );
  return 0;
}

async function merge(
  options,
  { env, log, error, fetchImpl, wait, root, tmp, loadPoolsImpl },
) {
  const code = options.subject;
  const where = { runDir: options.runDir, tmp };
  let candidates;
  let judged = new Set();
  if (options.gaps) {
    ({ candidates, judged } = gapRound(code, options, { root, where }));
  } else {
    const candidatesFile = options.candidates ?? shortlistFile(where, code);
    candidates = readJson(candidatesFile, "the candidates file");
    if (candidates.code !== code) {
      error(`${candidatesFile} is for ${candidates.code}, not ${code}.`);
      return 2;
    }
  }
  const answersDir = options.answers ?? proposeDir(where);
  if (!existsSync(answersDir)) {
    error(`No proposals: ${answersDir} does not exist. Run prepare first.`);
    return 2;
  }
  const files = readdirSync(answersDir)
    .filter((f) => f.startsWith(`${code}.`) && f.endsWith(".proposals.json"))
    .sort();
  if (files.length === 0) {
    error(`No ${code}.*.proposals.json files in ${answersDir}.`);
    return 2;
  }
  const answers = [];
  for (const f of files) {
    const prefix = join(answersDir, f.replace(/\.proposals\.json$/, ""));
    const batch = readJson(`${prefix}.propose-batch.json`, "the batch file");
    const result = validateProposals(batch, readJson(join(answersDir, f), f));
    if (result.problems.length > 0) {
      for (const p of result.problems) error(`  ${f}: ${p}`);
      error(
        `${f} is not valid: fix it (node scripts/course-propose.mjs check ${prefix}).`,
      );
      return 1;
    }
    answers.push(result);
  }
  let loaded;
  try {
    loaded = await loadPoolsImpl({ root, env, fetchImpl });
  } catch (e) {
    error(`Cannot load the inputs: ${e.message}`);
    return 2;
  }
  const redirects = loaded.docs?.redirects ?? loaded.world?.redirects ?? [];
  const saved = savedAnswers(answersFile(where, code));
  let moves = [];
  const mergeAll = () =>
    mergeProposals({
      candidates,
      answers,
      pools: loaded.pools,
      redirects: [...redirects, ...moves],
      read: saved.pages,
      judged,
      onlyNew: options.onlyNew,
    });
  let { candidates: merged, report } = mergeAll();
  if (options.probe) {
    const delayMs = Number(env.PROBE_DELAY_MS ?? 250);
    const askedFor = (reason) => [
      ...new Set(
        report.unresolvedPages
          .filter((p) => p.reason === reason && p.asked)
          .map((p) => p.asked),
      ),
    ];
    const probe = {};
    const unknown = askedFor("not-found");
    if (unknown.length > 0) {
      log(
        `Asking learn.microsoft.com about ${unknown.length} addresses the catalogs do not know...`,
      );
      const answer = await probeLiveMoves({
        paths: unknown,
        fetchImpl,
        delayMs,
      });
      moves = answer.moves;
      Object.assign(probe, {
        asked: unknown.length,
        moved: moves.length,
        failed: answer.failed.length,
      });
      ({ candidates: merged, report } = mergeAll());
    }
    // after the moves: a page can have moved to one that has no text in the catalog either
    const silent = askedFor("no-catalog-text");
    if (silent.length > 0) {
      log(`Reading ${silent.length} pages that the catalog has no text for...`);
      const read = await readPages(silent, {
        fetchImpl,
        markdown: true,
        pauseMs: delayMs,
        ...(wait ? { wait } : {}),
      });
      for (const [path, page] of read) saved.pages.set(path, page);
      saved.save();
      const failed = [...read.values()].filter((p) => p instanceof Error);
      Object.assign(probe, {
        toRead: silent.length,
        read: [...read.values()].filter((p) => p && !(p instanceof Error))
          .length,
        readFailed: failed.length,
      });
      ({ candidates: merged, report } = mergeAll());
    }
    if (Object.keys(probe).length > 0) report.probe = probe;
  }
  const outFile =
    options.out ??
    (options.gaps ? gapsFile(where, code) : mergedFile(where, code));
  mkdirSync(dirname(outFile), { recursive: true });
  write(outFile, merged);
  write(`${outFile}.report.json`, report);
  const pct = (n) =>
    report.proposed ? ` (${Math.round((100 * n) / report.proposed)}%)` : "";
  log(`${report.proposed} pages proposed for ${report.tasksAnswered} tasks:`);
  log(
    `  exist: ${report.ok}${pct(report.ok)} (by address ${report.how.path}, after the catalogs' moves ${report.how.moved}, after a live redirect ${report.how.live}, module of a unit ${report.how.unit}, by title ${report.how.title}, read on the site ${report.how.read})`,
  );
  log(
    `  already on the shortlist: ${report.alreadyCandidates}; new candidates: ${report.added} (${report.addedByKind.docs} docs, ${report.addedByKind.module} modules, ${report.addedByKind.unit} units${report.addedByKind.github ? `, ${report.addedByKind.github} GitHub Docs pages` : ""}) for ${report.tasksWithNew} tasks${report.alreadyJudged ? `; ${report.alreadyJudged} were judged before and are left out` : ""}`,
  );
  const reasons = (m) =>
    Object.entries(m)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}`)
      .join(", ");
  if (Object.keys(report.unresolved).length > 0)
    log(
      `  not found: ${Object.values(report.unresolved).reduce((a, b) => a + b, 0)} (${reasons(report.unresolved)})${report.unresolved["no-catalog-text"] && !options.probe ? "; no-catalog-text: these pages exist, add --probe to read them" : ""}`,
    );
  if (Object.keys(report.dropped).length > 0)
    log(
      `  dropped by a hard filter: ${Object.values(report.dropped).reduce((a, b) => a + b, 0)} (${reasons(report.dropped)})`,
    );
  log(`Wrote ${outFile}${options.onlyNew ? " (the new candidates only)" : ""}`);
  return 0;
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
