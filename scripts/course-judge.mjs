#!/usr/bin/env node
/**
 * The judging protocol (docs/course-judging.md): turn the candidates of an exam into prompts for an AI judge,
 * check the judge's answers mechanically and merge them into the judged file. No AI runs here: the prompts are
 * files a person or an agent session gives to a model, and the answers are files they save back.
 *
 *   node scripts/course-judge.mjs prepare <CODE> [--candidates FILE] [--group TEXT] [--out DIR] [--max-candidates N]
 *                                  [--foundations-only] [--gaps]
 *       One batch per skill group of the shortlist (scripts/course-candidates.mjs; <CODE>.merged.json when
 *       course-propose.mjs merge or course-search.mjs added to it), with the text a judge may quote:
 *       <prefix>.batch.json and <prefix>.judge.md (prompt) in DIR (default <tmp>/course-judge),
 *       where <prefix> is <CODE>.<nn>-<group>. A group with more than N candidates (default 150, so that a
 *       prompt stays within one session) is cut into parts <CODE>.<nn>-<group>-p<k>of<n>, each judged on its
 *       own; nothing is left out. Prints the size of each prompt (a rough token count). --gaps judges the gap round
 *       (docs/course-search.md): <CODE>.gaps.json, the skills that ended up without a page, as <CODE>.gaps-....
 *   node scripts/course-judge.mjs check <prefix>
 *       Validates <prefix>.judgments.json against the batch: every candidate judged once, a verdict, a reason, a
 *       relation for a supporting pick, and for every pick a quote that is really in the evidence. Exit 1 when
 *       something is wrong (the judge redoes those entries).
 *   node scripts/course-judge.mjs merge <prefix> [--keep-unverified]
 *       Validates <prefix>.judgments.json and writes <prefix>.judged.json: every candidate with the judge's answer.
 *
 * Exit code: 0 done, 1 an answer is not valid, 2 usage or input error.
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadPools } from "./course-candidates.mjs";
import { readGuides } from "./course-source.mjs";
import {
  batchName,
  gapRoundName,
  gapsFile,
  judgeDir,
  readJson,
  shortlistFile,
} from "./lib/course-run.mjs";
import {
  applyReuseToBatches,
  buildBatches,
  buildReuseIndex,
  estimateTokens,
  judgePrompt,
  mergeJudged,
  validateJudgments,
} from "./lib/course-judge.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = `Usage: node scripts/course-judge.mjs prepare <CODE> [--candidates FILE] [--group TEXT] [--out DIR] [--run-dir DIR] [--max-candidates N] [--foundations-only] [--gaps] [--reuse DIR_OR_FILE] [--no-propagate-rejects]
       node scripts/course-judge.mjs check <prefix>
       node scripts/course-judge.mjs merge <prefix> [--keep-unverified]`;

const COMMANDS = ["prepare", "check", "merge"];

function parseArgs(argv) {
  const options = {
    command: null,
    subject: null,
    candidates: null,
    group: null,
    out: null,
    runDir: null,
    reuse: null,
    noPropagateRejects: false,
    maxCandidates: null,
    keepUnverified: false,
    foundationsOnly: false,
    gaps: false,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--keep-unverified") options.keepUnverified = true;
    else if (arg === "--foundations-only") options.foundationsOnly = true;
    else if (arg === "--gaps") options.gaps = true;
    else if (arg === "--no-propagate-rejects")
      options.noPropagateRejects = true;
    else if (arg === "--max-candidates") {
      if (argv[i + 1] === undefined) throw new Error(`${arg} needs a value`);
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1)
        throw new Error(
          "--max-candidates must be a whole number of at least 1",
        );
      options.maxCandidates = n;
    } else if (
      ["--candidates", "--group", "--out", "--run-dir", "--reuse"].includes(arg)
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
      options.command === "prepare"
        ? "An exam code is required"
        : "A file prefix is required",
    );
  if (options.command === "prepare")
    options.subject = options.subject.toUpperCase();
  if (options.gaps && options.foundationsOnly)
    throw new Error("A gap round has no fundamentals to judge");
  return options;
}

const write = (file, data) =>
  writeFileSync(
    file,
    typeof data === "string" ? data : `${JSON.stringify(data, null, 2)}\n`,
  );

/** The problems of a validated answer as lines; a quote that is not in the evidence is one unless it is kept. */
function problemLines(result, { keepUnverified }) {
  const lines = result.errors.map((e) => `  ${e}`);
  if (!keepUnverified)
    for (const u of result.unverified)
      lines.push(
        `  ${u.task} | ${u.target}: the quote is not in the evidence: "${u.quote}"`,
      );
  return lines;
}

const hasProblems = (result, { keepUnverified }) =>
  result.errors.length > 0 || (!keepUnverified && result.unverified.length > 0);

/** The command line, dependencies injectable. Returns the exit code. */
export async function main(argv, deps = {}) {
  const {
    env = process.env,
    log = console.log,
    error = console.error,
    fetchImpl = globalThis.fetch,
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
      return await prepare(options, {
        env,
        log,
        error,
        fetchImpl,
        root,
        tmp,
        loadPoolsImpl,
      });
    return afterwards(options, { log, error });
  } catch (e) {
    error(e.message);
    return 2;
  }
}

async function prepare(
  options,
  { env, log, error, fetchImpl, root, tmp, loadPoolsImpl },
) {
  const code = options.subject;
  const where = { runDir: options.runDir, tmp };
  const candidatesFile =
    options.candidates ??
    (options.gaps ? gapsFile(where, code) : shortlistFile(where, code));
  if (!existsSync(candidatesFile)) {
    error(
      `No candidates file for ${code}: ${candidatesFile}. Run node scripts/${options.gaps ? `course-search.mjs ${code} --gaps` : `course-candidates.mjs ${code}`} first.`,
    );
    return 2;
  }
  log(`Judging the candidates of ${candidatesFile}`);
  const candidates = readJson(candidatesFile, "the candidates file");
  if (candidates.code !== code) {
    error(`${candidatesFile} is for ${candidates.code}, not ${code}.`);
    return 2;
  }
  const guides = readGuides(
    env.LEARN_EXAMS_FILE || join(root, "src", "data_files", "learn-exams.json"),
  );
  const guide = guides.get(code);
  if (!guide) {
    error(`No stored study guide text for ${code}.`);
    return 2;
  }
  // a gap round on a course of the site has no candidates file to compare with: its skills are the course's own
  if (
    candidates.inputs?.guideHash !== guide.hash &&
    !(options.gaps && !candidates.inputs?.guideHash)
  )
    log(
      `warning: the candidates were built from another study guide text than the stored one: run course-candidates again`,
    );
  let loaded;
  try {
    loaded = await loadPoolsImpl({ root, env, fetchImpl });
  } catch (e) {
    error(`Cannot load the inputs: ${e.message}`);
    return 2;
  }
  let batches = buildBatches({
    candidates,
    pools: loaded.pools,
    exam: { code, name: guide.name ?? null },
    ...(options.maxCandidates ? { maxCandidates: options.maxCandidates } : {}),
    foundationsOnly: options.foundationsOnly,
  });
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
  // a skill that the gap round found nothing new for has nothing to judge
  if (options.gaps) {
    batches = batches
      .map((b) => ({
        ...b,
        tasks: b.tasks.filter((t) => t.candidates.length > 0),
      }))
      .filter((b) => b.tasks.length > 0);
    if (batches.length === 0) {
      log(
        `${code}: the gap round found nothing new. There is nothing to judge.`,
      );
      return 0;
    }
  }
  const outDir = options.out ?? judgeDir(where);
  const round = options.gaps
    ? `${gapRoundName(outDir, code, ".judged.json")}-`
    : "";
  mkdirSync(outDir, { recursive: true });

  if (options.reuse) {
    if (!existsSync(options.reuse)) {
      error(`--reuse path not found: ${options.reuse}`);
      return 2;
    }
    const priorDocs = [];
    const st = statSync(options.reuse);
    if (st.isDirectory()) {
      for (const name of readdirSync(options.reuse)) {
        if (name.endsWith(".judged.json")) {
          priorDocs.push(
            readJson(join(options.reuse, name), "prior judged file"),
          );
        }
      }
    } else {
      priorDocs.push(readJson(options.reuse, "prior judged file"));
    }
    const reuseIndex = buildReuseIndex(priorDocs, loaded.pools, {
      propagateOutOfScope: !options.noPropagateRejects,
    });
    const applied = applyReuseToBatches(batches, reuseIndex);
    batches = applied.remainingBatches;
    if (applied.reusedJudged) {
      const reusedFile = join(outDir, `${code}.${round}00-reused.judged.json`);
      write(reusedFile, applied.reusedJudged);
      log(
        `Reused ${applied.stats.reusedExact} cached + ${applied.stats.reusedPropagated} propagated out-of-scope verdicts (${applied.stats.remaining} remaining to judge) -> ${reusedFile}`,
      );
    }
  }
  let total = 0;
  batches.forEach((batch, i) => {
    const prefix = join(
      outDir,
      `${code}.${round}${batchName(i, batches.length, batch.group.title)}${batch.part ? `-p${batch.part.n}of${batch.part.of}` : ""}`,
    );
    const prompt = judgePrompt(batch);
    write(`${prefix}.batch.json`, batch);
    write(`${prefix}.judge.md`, prompt);
    const count = batch.tasks.reduce((n, t) => n + t.candidates.length, 0);
    const tokens = estimateTokens(prompt);
    total += tokens;
    log(
      `${prefix}: ${batch.tasks.length} tasks, ${count} candidates, prompt about ${tokens} tokens`,
    );
  });
  log(
    `${batches.length} batches, about ${total} prompt tokens in all. Files are in ${outDir}`,
  );
  return 0;
}

function afterwards(options, { log, error }) {
  const prefix = options.subject;
  const batch = readJson(`${prefix}.batch.json`, "the batch file");
  const judgmentsFile = `${prefix}.judgments.json`;
  const judged = validateJudgments(
    batch,
    readJson(judgmentsFile, "the judgments file"),
  );

  if (options.command === "check") {
    const lines = problemLines(judged, options);
    if (lines.length === 0 && !hasProblems(judged, options)) {
      const picks = [...judged.items.values()].filter(
        (i) => i.judgment.verdict !== "reject",
      ).length;
      log(
        `${prefix}: ${judged.items.size} candidates judged, ${picks} picks, every quote is in the evidence.`,
      );
      return 0;
    }
    log(`${prefix}: the judgments need another pass:`);
    for (const l of lines) log(l);
    return 1;
  }

  if (hasProblems(judged, options)) {
    error(
      `The judgments are not valid (run check ${prefix}); nothing was written.`,
    );
    for (const l of problemLines(judged, options)) error(l);
    return 1;
  }

  // merge
  const out = mergeJudged(batch, judged);
  write(`${prefix}.judged.json`, out);
  const s = out.stats;
  log(
    `${prefix}: ${s.candidates} candidates: ${s.core} core, ${s.supporting} supporting, ${s.reject} reject${s.unverifiedQuotes ? `; ${s.unverifiedQuotes} unverified quotes kept` : ""}. Wrote ${prefix}.judged.json`,
  );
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
