#!/usr/bin/env node
/**
 * The approval gates (docs/course-gates.md): decide what happens to every judged candidate of an exam, queue what
 * needs the maintainer, and remember the maintainer's decisions so nothing is asked twice.
 *
 *   node scripts/course-gates.mjs gate <CODE> [--judged DIR] [--out DIR] [--decisions FILE] [--today YYYY-MM-DD]
 *                                 [--urls [--live]] [--force] [--queue-unsure]
 *       Reads <CODE>.*.judged.json of DIR (default <tmp>/course-judge; node scripts/course-judge.mjs merge writes
 *       them) and writes <CODE>.gated.json (a decision for every candidate) and <CODE>.queue.json (what waits for the
 *       maintainer) to OUT (default <tmp>/course-gates). --urls also asks learnsync's validator whether each page is a
 *       current Learn page. A queue file that has answers not yet applied is never overwritten (run resolve, or --force).
 *       --queue-unsure queues the picks the judge is not sure of, or flagged as another role or product area, for
 *       the maintainer (the review sheets of 2026-10-21); by default they are accepted and marked on the review
 *       copy of the course page.
 *   node scripts/course-gates.mjs show <CODE> [--out DIR]
 *       Prints the queue in a readable form.
 *   node scripts/course-gates.mjs review <CODE> --course FILE --drop NUMBERS [--review FILE] [--note TEXT]
 *                                 [--decisions FILE] [--today YYYY-MM-DD] [--replace]
 *       The answers on the review copy of the course page (node scripts/course-file.mjs render ... --review):
 *       the numbered orange cards in NUMBERS (a list like 3,8,10-12) are dropped, every other marked pick is
 *       kept. Both are remembered in the decisions file, so the marks go away the next time the course is built.
 *   node scripts/course-gates.mjs resolve <CODE> [--out DIR] [--decisions FILE] [--today YYYY-MM-DD] [--replace]
 *       Applies the answers written by hand into the queue file to the decisions file
 *       (default src/data_files/course-decisions/<CODE>.json, committed like a course file), and removes the answered
 *       items from the queue file.
 *
 * Exit code: 0 done, 1 answers in the queue file or the decisions file are not valid, 2 usage or input error.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { currentFromVerdict, learnsyncVerdicts } from "./course-file.mjs";
import { learnsyncDir } from "./course-source.mjs";
import { isLearnKind, kindOfPath } from "./lib/course-format.mjs";
import { numberReview } from "./lib/course-render.mjs";
import {
  ageInDays,
  answersForTargetDrop,
  answersFromReview,
  applyAnswers,
  buildQueue,
  countOutOfScopeReviewMarks,
  emptyDecisions,
  formatAuditSheet,
  gateJudged,
  parseNumbers,
  validateDecisions,
} from "./lib/course-gates.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = `Usage: node scripts/course-gates.mjs gate <CODE> [--judged DIR] [--out DIR] [--run-dir DIR] [--decisions FILE] [--today YYYY-MM-DD] [--urls [--live]] [--force] [--queue-unsure]
       node scripts/course-gates.mjs show <CODE> [--out DIR] [--run-dir DIR]
       node scripts/course-gates.mjs review <CODE> [--course FILE] --drop NUMBERS|none [--review FILE] [--run-dir DIR] [--note TEXT] [--decisions FILE] [--today YYYY-MM-DD] [--replace]
       node scripts/course-gates.mjs resolve <CODE> [--out DIR] [--run-dir DIR] [--decisions FILE] [--today YYYY-MM-DD] [--replace]
       node scripts/course-gates.mjs drop-target <CODE> <TARGET_PATH> [--gated FILE] [--run-dir DIR] [--note TEXT] [--decisions FILE] [--today YYYY-MM-DD] [--replace]
       node scripts/course-gates.mjs audit <CODE> [--run-dir DIR] [--gated FILE] [--course FILE] [--judged DIR] [--out FILE]`;
const COMMANDS = ["gate", "show", "review", "resolve", "drop-target", "audit"];

function parseArgs(argv) {
  const options = {
    command: null,
    code: null,
    targets: [],
    judged: null,
    gated: null,
    out: null,
    runDir: null,
    decisions: null,
    today: null,
    urls: false,
    live: false,
    force: false,
    queueUnsure: false,
    replace: false,
    course: null,
    review: null,
    drop: null,
    note: null,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--urls") options.urls = true;
    else if (arg === "--live") options.live = options.urls = true;
    else if (arg === "--force") options.force = true;
    else if (arg === "--queue-unsure") options.queueUnsure = true;
    else if (arg === "--replace") options.replace = true;
    else if (
      [
        "--judged",
        "--gated",
        "--out",
        "--run-dir",
        "--decisions",
        "--today",
        "--course",
        "--review",
        "--drop",
        "--note",
      ].includes(arg)
    ) {
      if (argv[i + 1] === undefined) throw new Error(`${arg} needs a value`);
      const key = arg === "--run-dir" ? "runDir" : arg.slice(2);
      options[key] = argv[++i];
    } else if (arg.startsWith("-")) throw new Error(`Unknown option ${arg}`);
    else positional.push(arg);
  }
  if (positional.length === 0) throw new Error("A command is required");
  if (!COMMANDS.includes(positional[0]))
    throw new Error(`Unknown command ${positional[0]}`);
  if (positional.length < 2) throw new Error("An exam code is required");
  options.command = positional[0];
  options.code = positional[1].toUpperCase();
  if (options.command === "drop-target") {
    if (positional.length < 3)
      throw new Error("drop-target requires at least one target path");
    options.targets = positional.slice(2);
  } else if (positional.length > 2) throw new Error("Too many arguments");
  if (options.today && !/^\d{4}-\d{2}-\d{2}$/.test(options.today))
    throw new Error("--today must be a YYYY-MM-DD day");
  return options;
}

const readJson = (file, what) => {
  if (!existsSync(file)) throw new Error(`${what} not found: ${file}`);
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`${what} is not valid JSON (${file}): ${e.message}`);
  }
};
const write = (file, data) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
};

/**
 * How old a page is, from learnsync: the lastmod of docs-urls.txt for a documentation page, the catalog's
 * lastModified for a module and its units. Null when learnsync has nothing, so that nothing is queued for age.
 */
export function loadAges(dir, today) {
  if (!dir) return null;
  const lastmod = new Map();
  const urls = join(dir, "data", "docs-urls.txt");
  if (existsSync(urls))
    for (const line of readFileSync(urls, "utf8").split("\n")) {
      const [path, stamp] = line.split("\t");
      if (path?.startsWith("/") && stamp && stamp.trim() !== "-")
        lastmod.set(path, stamp.trim());
    }
  const catalog = join(dir, "data", "learn-catalog.json");
  if (existsSync(catalog))
    for (const m of JSON.parse(readFileSync(catalog, "utf8")).modules ?? [])
      if (m.path && m.lastModified) lastmod.set(m.path, m.lastModified);
  if (lastmod.size === 0) return null;
  return (target) => {
    const path =
      target.kind === "docs"
        ? target.path
        : target.path.split("/").slice(0, 4).join("/");
    return ageInDays(lastmod.get(path), today);
  };
}

const today = (now) => now().toISOString().slice(0, 10);

/** The command line, dependencies injectable. Returns the exit code. */
export async function main(argv, deps = {}) {
  const {
    env = process.env,
    log = console.log,
    error = console.error,
    root = repoRoot,
    tmp = tmpdir(),
    now = () => new Date(),
    verdictsFor,
  } = deps;
  let options;
  try {
    options = parseArgs(argv);
  } catch (e) {
    error(`${e.message}\n${USAGE}`);
    return 2;
  }
  const code = options.code;
  const outDir =
    options.out ??
    (options.runDir
      ? join(options.runDir, "gates")
      : join(tmp, "course-gates"));
  const queueFile = join(outDir, `${code}.queue.json`);
  const decisionsFile =
    options.decisions ??
    join(root, "src", "data_files", "course-decisions", `${code}.json`);
  const day = options.today ?? today(now);

  try {
    if (options.command === "show")
      return show(readJson(queueFile, "the queue file"), log);

    let store = null;
    if (existsSync(decisionsFile)) {
      store = readJson(decisionsFile, "the decisions file");
      const problems = validateDecisions(store, code);
      if (problems.length) {
        error(`The decisions file is not valid (${decisionsFile}):`);
        for (const p of problems) error(`  ${p}`);
        return 1;
      }
    }

    if (options.command === "review") {
      const courseArg =
        options.course ??
        (options.runDir ? join(options.runDir, "build", `${code}.json`) : null);
      if (!courseArg || options.drop === null) {
        error(
          `review needs --course FILE and --drop NUMBERS (or --run-dir DIR)\n${USAGE}`,
        );
        return 2;
      }
      const courseFile = resolve(courseArg);
      const course = readJson(courseFile, "the course file");
      const review = readJson(
        options.review
          ? resolve(options.review)
          : courseFile.replace(/\.json$/, "") + ".review.json",
        "the review file",
      );
      if (review.kind !== "review" || review.code !== code) {
        error(`The review file is not the review file of ${code}.`);
        return 2;
      }
      const numbered = numberReview(course, review);
      if (numbered.length !== review.picks.length) {
        error(
          `The review file lists ${review.picks.length} picks but ${numbered.length} of them are in the course file: it belongs to another build; nothing was written.`,
        );
        return 1;
      }
      let drop;
      try {
        drop =
          options.drop.trim().toLowerCase() === "none"
            ? []
            : parseNumbers(options.drop, numbered.length);
      } catch (e) {
        error(`--drop: ${e.message}`);
        return 2;
      }
      const outOfScopeMarks = countOutOfScopeReviewMarks(numbered);
      if (drop.length === 0 && outOfScopeMarks > 0) {
        log(
          `warning: 0 picks dropped although ${outOfScopeMarks} marked pick(s) carry out-of-scope flags (other-role, other-sub-product, licensing-tier); double-check none were rubber-stamped.`,
        );
      }
      const result = applyAnswers(
        store ?? emptyDecisions(code),
        answersFromReview(code, numbered, drop, { note: options.note ?? "" }),
        { today: day, replace: options.replace },
      );
      if (result.problems.length) {
        error("The answers cannot be applied; nothing was written:");
        for (const p of result.problems) error(`  ${p}`);
        return 1;
      }
      write(decisionsFile, result.store);
      log(
        `${code}: ${result.applied.length} marked picks decided (${result.applied.length - drop.length} kept, ${drop.length} dropped). Wrote ${decisionsFile}; run gate and build again.`,
      );
      return 0;
    }

    if (options.command === "drop-target") {
      const gatedFile = resolve(
        options.gated ?? join(outDir, `${code}.gated.json`),
      );
      const gated = readJson(gatedFile, "the gated file");
      if (gated.kind !== "gated" || gated.code !== code) {
        error(`${gatedFile} is not a gated file of ${code}.`);
        return 2;
      }
      const baseStore = store ?? emptyDecisions(code);
      const { queue, matchedTasks, skippedExisting } = answersForTargetDrop(
        code,
        gated,
        options.targets,
        {
          note: options.note ?? "",
          existing: baseStore,
          replace: options.replace,
        },
      );
      if (matchedTasks === 0) {
        log(
          `${code}: no accepted or queued tasks matched ${options.targets.join(", ")}${skippedExisting ? ` (${skippedExisting} already rejected)` : ""}.`,
        );
        return 0;
      }
      const result = applyAnswers(baseStore, queue, {
        today: day,
        replace: options.replace,
      });
      if (result.problems.length) {
        error("The target drop cannot be applied; nothing was written:");
        for (const p of result.problems) error(`  ${p}`);
        return 1;
      }
      write(decisionsFile, result.store);
      log(
        `${code}: rejected ${options.targets.join(", ")} across ${result.applied.length} task(s)${skippedExisting ? ` (${skippedExisting} already rejected)` : ""}. Wrote ${decisionsFile}; run gate and build again.`,
      );
      return 0;
    }

    if (options.command === "audit") {
      const gatedFile = resolve(
        options.gated ??
          (options.runDir
            ? join(options.runDir, "gates", `${code}.gated.json`)
            : join(tmp, "course-gates", `${code}.gated.json`)),
      );
      const gated = readJson(gatedFile, "the gated file");
      if (gated.kind !== "gated" || gated.code !== code) {
        error(`${gatedFile} is not a gated file of ${code}.`);
        return 2;
      }
      const courseCandidate = options.course
        ? resolve(options.course)
        : options.runDir
          ? resolve(join(options.runDir, "build", `${code}.json`))
          : resolve(join(root, "src", "data_files", "courses", `${code}.json`));
      const course = existsSync(courseCandidate)
        ? readJson(courseCandidate, "the course file")
        : null;
      const judgeDir =
        options.judged ??
        (options.runDir
          ? join(options.runDir, "judge")
          : join(tmp, "course-judge"));
      const evidenceByPair = new Map();
      if (existsSync(judgeDir)) {
        for (const fn of readdirSync(judgeDir)
          .filter((f) => f.startsWith(`${code}.`) && f.endsWith(".batch.json"))
          .sort()) {
          const batch = readJson(join(judgeDir, fn), fn);
          for (const t of batch.tasks ?? [])
            for (const c of t.candidates ?? [])
              evidenceByPair.set(`${t.key}|${c.target.path}`, c.evidence ?? []);
        }
      }
      const sheet = formatAuditSheet({ code, gated, course, evidenceByPair });
      if (options.out) {
        const outPath = resolve(options.out);
        mkdirSync(dirname(outPath), { recursive: true });
        writeFileSync(outPath, sheet);
        log(`Wrote audit sheet to ${outPath}`);
      } else {
        log(sheet.trimEnd());
      }
      return 0;
    }

    if (options.command === "resolve") {
      const queue = readJson(queueFile, "the queue file");
      const result = applyAnswers(store ?? emptyDecisions(code), queue, {
        today: day,
        replace: options.replace,
      });
      if (result.problems.length) {
        error(
          "The answers in the queue file cannot be applied; nothing was written:",
        );
        for (const p of result.problems) error(`  ${p}`);
        return 1;
      }
      if (result.applied.length === 0) {
        log(
          `${code}: no answers in the queue file (${result.pending} items pending).`,
        );
        return 0;
      }
      write(decisionsFile, result.store);
      const answered = new Set(
        result.applied.map((d) => `${d.task}|${d.target}`),
      );
      write(queueFile, {
        ...queue,
        items: queue.items.filter(
          (q) => !answered.has(`${q.task}|${q.target.path}`),
        ),
      });
      const accepted = result.applied.filter(
        (d) => d.decision === "accept",
      ).length;
      log(
        `${code}: ${result.applied.length} decisions applied (${accepted} accepted, ${result.applied.length - accepted} rejected), ${result.pending} still pending. Wrote ${decisionsFile}; run gate again.`,
      );
      return 0;
    }

    // gate
    if (existsSync(queueFile) && !options.force) {
      const old = readJson(queueFile, "the queue file");
      const answered = (old.items ?? []).filter(
        (q) =>
          q.decision !== null && q.decision !== undefined && q.decision !== "",
      ).length;
      if (answered > 0) {
        error(
          `${queueFile} has ${answered} answers that were not applied: run resolve ${code} first (or gate with --force to discard them).`,
        );
        return 2;
      }
    }
    const judgedDir =
      options.judged ??
      (options.runDir
        ? join(options.runDir, "judge")
        : join(tmp, "course-judge"));
    if (!existsSync(judgedDir)) {
      error(
        `No judged files: ${judgedDir} does not exist. Run node scripts/course-judge.mjs merge first.`,
      );
      return 2;
    }
    const files = readdirSync(judgedDir)
      .filter((f) => f.startsWith(`${code}.`) && f.endsWith(".judged.json"))
      .sort();
    if (files.length === 0) {
      error(
        `No ${code}.*.judged.json files in ${judgedDir}. Run node scripts/course-judge.mjs merge first.`,
      );
      return 2;
    }
    const judged = files.map((f) => readJson(join(judgedDir, f), f));
    for (const [i, file] of judged.entries())
      if (file.kind !== "judged" || file.exam?.code !== code)
        throw new Error(`${files[i]} is not a judged file of ${code}`);
    const hashes = new Set(judged.map((f) => f.inputs?.guideHash));
    if (hashes.size > 1)
      log(
        "warning: the judged files were built from different study guide texts",
      );

    const dir = learnsyncDir({ root, env });
    const ageOf = loadAges(dir, day);
    if (!ageOf)
      log("warning: no learnsync data, so the age of a page is not checked");
    let isCurrent = null;
    if (options.urls) {
      if (!dir && !verdictsFor) {
        error("--urls needs a learnsync checkout (LEARNSYNC_DIR).");
        return 2;
      }
      const lookup =
        verdictsFor ?? (await learnsyncVerdicts({ dir, live: options.live }));
      // the candidates, and the pages the maintainer accepted (one of those may not be a candidate: it is added anyway)
      // (Learn's validator knows nothing of the pages of other sites)
      const paths = [
        ...new Set([
          ...judged.flatMap((f) =>
            f.tasks.flatMap((t) => t.items.map((i) => i.target.path)),
          ),
          ...(store?.decisions ?? [])
            .filter((d) => d.decision === "accept")
            .map((d) => d.target),
        ]),
      ].filter((path) => isLearnKind(kindOfPath(path)));
      const verdicts = await lookup(paths);
      isCurrent = (path) => currentFromVerdict(verdicts.get(path));
    }

    const gated = gateJudged(judged, {
      decisions: store,
      today: day,
      isCurrent,
      ageOf,
      options: { queueUnsure: options.queueUnsure },
    });
    const queue = buildQueue(code, gated, { builtAt: day });
    write(join(outDir, `${code}.gated.json`), {
      schemaVersion: 1,
      kind: "gated",
      code,
      builtAt: day,
      inputs: judged[0].inputs,
      stats: gated.stats,
      items: gated.items,
      // the maintainer's accepts that no candidate answers: the builder turns them into picks
      manual: gated.manual,
    });
    write(queueFile, queue);
    const s = gated.stats;
    log(
      `${code}: ${s.candidates} candidates: ${s.accepted} accepted (${s.acceptedCore} core, ${s.acceptedSupporting} supporting; ${s.acceptedByMaintainer} by earlier decisions), ${s.rejected} rejected (${s.rejectedByJudge} by the judge, ${s.rejectedRemembered} remembered, ${s.rejectedExcluded} in excluded sub-products, ${s.rejectedNotCurrent} not current), ${s.queued} for the maintainer (${s.queuedJudgeRejects} of them pages the judge rejected without being sure).`,
    );
    if (s.acceptedForReview)
      log(
        `  ${s.acceptedForReview} of the accepted are marked for review on the course page (the judge was not sure of them or flagged them as another role or product area)`,
      );
    if (s.acceptedWithWarnings)
      log(
        `  ${s.acceptedWithWarnings} of the accepted carry a warning the gates accepted anyway (the judge picked them and is sure of them): ${Object.entries(
          s.acceptedWarnings,
        )
          .map(([w, n]) => `${w} (${n})`)
          .join(", ")}`,
      );
    if (s.acceptedWithoutCandidate)
      log(
        `  ${s.acceptedWithoutCandidate} pages the maintainer accepted are not among the candidates: the builder adds them anyway (a decision is remembered)`,
      );
    if (s.acceptedWithoutCandidateNotCurrent)
      log(
        `  ${s.acceptedWithoutCandidateNotCurrent} pages the maintainer accepted are not among the candidates and are no longer current Learn pages: they are left out`,
      );
    for (const [reason, n] of Object.entries(s.queueReasons))
      log(`  queued: ${reason} (${n})`);
    log(`Wrote ${join(outDir, `${code}.gated.json`)} and ${queueFile}`);
    return 0;
  } catch (e) {
    error(e.message);
    return 2;
  }
}

/** The queue as lines of text, grouped by task. */
export function describeQueue(queue) {
  const lines = [];
  const pending = queue.items.filter((q) => !q.decision);
  lines.push(
    `${queue.code}: ${queue.items.length} items in the queue (${pending.length} pending, ${queue.items.length - pending.length} answered, not yet applied)`,
  );
  let task = null;
  for (const q of queue.items) {
    if (q.task !== task) {
      task = q.task;
      lines.push("", `${q.taskText}  (${q.group})`);
    }
    const p = q.proposal;
    lines.push(
      `  [${q.id}] ${q.source} ${q.target.kind}  ${q.title}${q.decision ? `   -> ${q.decision}` : ""}`,
      `      ${q.url}`,
      p.class
        ? `      proposed: ${p.class}${p.relation ? ` (${p.relation})` : ""}; why it waits: ${q.reasons.join("; ")}`
        : `      the judge rejected it and is not sure; accept it with a class (and a note) or reject it: ${q.reasons.join("; ")}`,
      `      judge (${q.judge.confidence}): ${q.judge.why}${q.judge.quote ? `  quote: "${q.judge.quote}"` : ""}`,
    );
  }
  return lines;
}

function show(queue, log) {
  for (const l of describeQueue(queue)) log(l);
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
