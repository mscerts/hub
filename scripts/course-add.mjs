#!/usr/bin/env node
/**
 * Put pages into a course by hand, so that they stay (docs/course-gates.md > "Pages added by hand, and pages placed
 * by hand").
 *
 *   node scripts/course-add.mjs <CODE> --task KEY --page PATH --quote TEXT
 *                               [--class supporting --relation NAME --why TEXT] [--write]
 *   node scripts/course-add.mjs <CODE> --task GROUP/@foundations --page PATH --quote TEXT --why TEXT [--write]
 *   node scripts/course-add.mjs <CODE> --drop PATH --reason TEXT [--write]
 *   node scripts/course-add.mjs <CODE> --move PATH --to GROUP --why TEXT [--write]
 *   node scripts/course-add.mjs <CODE> --leave-out PATH --reason TEXT [--write]
 *   node scripts/course-add.mjs <CODE> --from FILE [--write]
 *   node scripts/course-add.mjs <CODE> --fundamentals
 *
 * FILE is a JSON list of { task, page, quote, class?, relation?, why? }, { drop, reason }, { move, to, why } and
 * { leaveOut, reason }. The class is core unless it says otherwise; the task `<domain>/<group>/@foundations` puts a
 * page among the fundamentals of that skill group, and `why` says what it teaches. A dropped page leaves every course
 * file of the exam and is rejected for the tasks that had it, so a rebuild does not bring it back; pages are dropped
 * before others are moved, and moved before others are added. A page that is moved stands among the fundamentals of a
 * skill group and belongs to those of another (`to`, its key: `<domain>/<group>`); `why` says what it gives that group.
 * A module that is left out belongs to Microsoft's own course for the exam but fits none of its skills: the decision
 * list says why.
 * --fundamentals lists the skill groups of the course in force with their keys, tasks and introductions.
 * Every page that is added is read on its site first: it must exist at that address, and the quote, the sentence that
 * says why the page covers the task, must be on it word for word. Without --write this says what it would do. With
 * --write it:
 *   1. adds the page to every course file of the exam that has the task (the course in force, the upcoming and the
 *      previous one): a card, or a pointer when the course shows the page under another task already and no page of the
 *      task's own covers it; a core page that stood there as a supporting one becomes a core card,
 *   2. remembers it in the decision list (src/data_files/course-decisions/<CODE>.json), so a rebuild keeps it,
 *   3. counts again what the course gained and lost at its last change (src/data_files/course-changes.json),
 *   4. renders the page of the course again.
 * Nothing is written when one page or one file is not right. Titles and what a module lists come from a learnsync
 * checkout (LEARNSYNC_DIR, else .course-runs/learnsync, else ../learnsync).
 * Exit code: 0 done (or only said), 1 a page or a file is not right, 2 usage or input problem.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { courseContentChanges } from "../src/utils/guide-changes/course-content.mjs";
import { main as renderMain } from "./course-file.mjs";
import { learnsyncDir } from "./course-source.mjs";
import {
  addPages,
  dropPages,
  foundationsSheet,
  leaveOut,
  movePages,
} from "./lib/course-add.mjs";
import {
  CLASSES,
  NEXT_SUFFIX,
  PREVIOUS_SUFFIX,
  RELATIONS,
  kindOfPath,
  validateCourse,
} from "./lib/course-format.mjs";
import { isFoundationKey } from "./lib/course-foundations.mjs";
import { emptyDecisions, validateDecisions } from "./lib/course-gates.mjs";
import { findQuote } from "./lib/course-judge.mjs";
import { readPages } from "./lib/course-page.mjs";
import { learnPath } from "./lib/course-scope.mjs";
import { findVersion, guideOfVersion } from "./lib/course-version.mjs";
import { readHistory } from "./lib/guide-history.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = `Usage: node scripts/course-add.mjs <CODE> --task KEY --page PATH --quote TEXT [--class supporting --relation NAME --why TEXT] [--write]
       node scripts/course-add.mjs <CODE> --task GROUP/@foundations --page PATH --quote TEXT --why TEXT [--write]
       node scripts/course-add.mjs <CODE> --drop PATH --reason TEXT [--write]
       node scripts/course-add.mjs <CODE> --move PATH --to GROUP --why TEXT [--write]
       node scripts/course-add.mjs <CODE> --leave-out PATH --reason TEXT [--write]
       node scripts/course-add.mjs <CODE> --from FILE [--write]
       node scripts/course-add.mjs <CODE> --fundamentals`;

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const writeJson = (file, value) =>
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
const present = (value) => typeof value === "string" && value.trim() !== "";

function parseArgs(argv) {
  const [codeArg, ...rest] = argv;
  const options = { code: codeArg?.toUpperCase(), write: false, from: null };
  const one = {};
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === "--write") {
      options.write = true;
      continue;
    }
    if (arg === "--fundamentals") {
      options.fundamentals = true;
      continue;
    }
    const name =
      /^--(from|task|page|quote|class|relation|why|drop|move|to|leave-out|reason)$/.exec(
        arg,
      )?.[1];
    if (!name) throw new Error(`Unknown option ${arg}`);
    if (rest[i + 1] === undefined) throw new Error(`${arg} needs a value`);
    if (name === "from") options.from = rest[++i];
    else one[name === "leave-out" ? "leaveOut" : name] = rest[++i];
  }
  if (!/^[A-Z]{2,3}-\d{3,4}$/.test(options.code ?? ""))
    throw new Error("An exam code is required");
  const work = [options.from, Object.keys(one).length].filter(Boolean).length;
  if (options.fundamentals) {
    if (work || options.write)
      throw new Error("--fundamentals only lists: it takes nothing else");
  } else if (work !== 1)
    throw new Error(
      "Give either --from FILE or one page (--task, --page, --quote, or --move, --to, --why, or --drop or --leave-out with --reason)",
    );
  options.one = one;
  return options;
}

/** What is wrong with one line of the list, before anything is read; an empty list when nothing is. */
export function entryProblems(entry) {
  if (entry?.drop !== undefined)
    return present(entry.drop) && present(entry.reason)
      ? []
      : ["a page to drop needs drop (its address) and reason"];
  if (entry?.move !== undefined)
    return present(entry.move) && present(entry.to) && present(entry.why)
      ? []
      : [
          "a page to move needs move (its address), to (the key of a skill group) and why (what it gives that group)",
        ];
  if (entry?.leaveOut !== undefined)
    return present(entry.leaveOut) && present(entry.reason)
      ? []
      : ["a module to leave out needs leaveOut (its address) and reason"];
  const problems = [];
  for (const field of ["task", "page", "quote"])
    if (!present(entry?.[field])) problems.push(`${field} is missing`);
  if (present(entry?.task) && isFoundationKey(entry.task)) {
    if (!present(entry.why))
      problems.push("an introduction needs a why: what it teaches the group");
    if (entry.class !== undefined || entry.relation !== undefined)
      problems.push("an introduction has no class and no relation");
    return problems;
  }
  const cls = entry?.class ?? "core";
  if (!CLASSES.includes(cls))
    problems.push(`class must be ${CLASSES.join(" or ")}`);
  if (cls === "supporting") {
    if (!Object.hasOwn(RELATIONS, entry.relation ?? ""))
      problems.push(
        `a supporting page needs a relation: ${Object.keys(RELATIONS).join(", ")}`,
      );
    if (!present(entry.why))
      problems.push(
        "a supporting page needs a why: when a professional meets it",
      );
  } else if (entry?.relation !== undefined || entry?.why !== undefined)
    problems.push("only a supporting page has a relation and a why");
  return problems;
}

/** What learnsync knows of the pages: titles, the signature of a module, and which pages a module lists. */
function learnsyncFacts(dir) {
  const read = (name) => {
    const file = dir && join(dir, "data", name);
    return file && existsSync(file) ? readJson(file) : null;
  };
  return {
    // the catalog also lists GitHub Docs, whose pages are named after the page itself
    docs: new Map(
      (read("docs-catalog.json") ?? [])
        .filter((d) => d.url.startsWith("https://learn.microsoft.com/"))
        .map((d) => [learnPath(d.url), d.title]),
    ),
    modules: new Map(
      (read("learn-catalog.json")?.modules ?? []).map((m) => [m.path, m]),
    ),
    links: new Map(
      (read("module-links.json")?.modules ?? []).map((m) => [
        m.path,
        (m.links ?? []).map((l) => l.path).filter(Boolean),
      ]),
    ),
  };
}

const WHAT = {
  card: "a card",
  raised: "covers the task now, was a supporting page of it",
  pointer: "a pointer",
  there: "has it already",
  own: "not needed: shown under another task, and this one has a page of its own",
};

export async function main(argv, deps = {}) {
  const {
    env = process.env,
    log = console.log,
    error = console.error,
    root = repoRoot,
    fetchImpl = globalThis.fetch,
    wait,
    now = env.TODAY ? new Date(`${env.TODAY}T12:00:00Z`) : new Date(),
  } = deps;
  let options;
  let entries;
  try {
    options = parseArgs(argv);
    if (options.fundamentals) {
      const file = join(root, "src/data_files/courses", `${options.code}.json`);
      foundationsSheet(readJson(file)).forEach((line) => log(line));
      return 0;
    }
    entries = options.from ? readJson(resolve(options.from)) : [options.one];
    if (!Array.isArray(entries) || !entries.length)
      throw new Error(`${options.from} is not a list of pages`);
  } catch (e) {
    error(`${e.message}\n${USAGE}`);
    return 2;
  }
  const { code } = options;
  const today = now.toISOString().slice(0, 10);
  const data = (...parts) => join(root, "src", "data_files", ...parts);
  const problems = entries.flatMap((entry) =>
    entryProblems(entry).map(
      (p) =>
        `${entry?.task ?? "?"} | ${entry?.page ?? entry?.drop ?? entry?.move ?? entry?.leaveOut ?? "?"}: ${p}`,
    ),
  );
  const complain = (what) => {
    error(`${code}: ${what}; nothing was written:`);
    for (const p of problems) error(`  ${p}`);
    return 1;
  };
  if (problems.length) return complain("the list is not right");

  const files = {
    current: data("courses", `${code}.json`),
    next: data("courses", `${code}${NEXT_SUFFIX}.json`),
    previous: data("courses", `${code}${PREVIOUS_SUFFIX}.json`),
  };
  const decisionsFile = data("course-decisions", `${code}.json`);
  const changesFile = data("course-changes.json");
  let courses;
  let store;
  let history;
  let known;
  try {
    if (!existsSync(files.current))
      throw new Error(`there is no course: ${files.current}`);
    courses = Object.fromEntries(
      Object.entries(files)
        .filter(([, file]) => existsSync(file))
        .map(([name, file]) => [name, readJson(file)]),
    );
    store = existsSync(decisionsFile)
      ? readJson(decisionsFile)
      : emptyDecisions(code);
    history = readHistory(env.HISTORY_DIR || data("study-guide-history"), code);
    known = learnsyncFacts(learnsyncDir({ root, env }));
  } catch (e) {
    error(`Cannot read the files of ${code}: ${e.message}`);
    return 2;
  }

  const dropped = dropPages({
    courses,
    store,
    entries: entries
      .filter((e) => e.drop !== undefined)
      .map((e) => ({ path: e.drop.trim(), reason: e.reason.trim() })),
    today,
  });
  const moved = movePages({
    courses: dropped.courses,
    store: dropped.store,
    entries: entries
      .filter((e) => e.move !== undefined)
      .map((e) => ({
        path: e.move.trim(),
        to: e.to.trim(),
        why: e.why.trim(),
      })),
    today,
  });
  problems.push(...dropped.problems, ...moved.problems);
  // every page to add is read on its site: is it there, and does it say what the quote says?
  const wanted = entries.filter((e) =>
    ["drop", "move", "leaveOut"].every((field) => e[field] === undefined),
  );
  const pages = await readPages(
    wanted.map((e) => e.page),
    { fetchImpl, text: true, ...(wait ? { wait } : {}) },
  );
  const checked = [];
  for (const entry of wanted) {
    const { page } = entry;
    const label = `${entry.task} | ${page}`;
    const live = pages.get(page);
    if (live instanceof Error)
      problems.push(`${label}: the page could not be read (${live.message})`);
    else if (!live) problems.push(`${label}: there is no such page`);
    else if (live.path !== page)
      problems.push(`${label}: the page has moved to ${live.path}`);
    else if (
      !findQuote(entry.quote, [{ where: "page", text: live.text }]).verified
    )
      problems.push(`${label}: the quote is not on the page: "${entry.quote}"`);
    else {
      const kind = kindOfPath(page);
      const module = known.modules.get(page);
      checked.push({
        ...entry,
        path: page,
        quote: entry.quote.trim(),
        title:
          (kind === "module" ? module?.title : known.docs.get(page)) ??
          live.title,
        ...(module?.unitSig ? { unitSig: module.unitSig } : {}),
      });
    }
  }
  if (problems.length) return complain("some pages are not right");

  const added = addPages({
    courses: moved.courses,
    store: moved.store,
    entries: checked,
    today,
    links: known.links,
  });
  const left = leaveOut({
    courses: added.courses,
    store: added.store,
    entries: entries
      .filter((e) => e.leaveOut !== undefined)
      .map((e) => ({ path: e.leaveOut.trim(), reason: e.reason.trim() })),
    today,
  });
  problems.push(
    ...added.problems,
    ...left.problems,
    ...validateDecisions(left.store, code),
  );
  for (const [name, course] of Object.entries(added.courses)) {
    const version = findVersion(history, course.inputs?.guideVersion);
    const { errors } = validateCourse(course, {
      guide: version ? guideOfVersion(version) : undefined,
      history,
      next: name === "next",
    });
    problems.push(...errors.map((e) => `${name}: ${e}`));
  }
  if (problems.length) return complain("the course would not be right");

  for (const { entry, files: tasks } of dropped.results)
    log(
      `dropped ${entry.path}\n  ${Object.entries(tasks)
        .map(([name, keys]) => `${name}: ${keys.join(", ")}`)
        .join("; ")}`,
    );
  for (const { entry, files: answers } of moved.results)
    log(
      `moved ${entry.path}\n  ${Object.entries(answers)
        .map(([name, { how, from, to }]) =>
          how === "moved"
            ? `${name}: ${from} -> ${to}`
            : how === "there"
              ? `${name}: stands there already`
              : `${name}: stays with ${from}`,
        )
        .join("; ")}`,
    );
  for (const { entry, files: answers } of added.results)
    log(
      `${entry.task}\n  ${entry.title} (${entry.path})\n  ${Object.entries(
        answers,
      )
        .filter(([, a]) => a.how !== "absent")
        .map(
          ([name, a]) =>
            `${name}: ${WHAT[a.how]}${a.how === "pointer" ? ` to ${a.under}` : ""}`,
        )
        .join("; ")}`,
    );
  for (const { entry } of left.results)
    log(`left out ${entry.path}\n  ${entry.reason}`);
  // what the banner of the course page says about the last change counts the pages of both courses
  const changes = existsSync(changesFile) ? readJson(changesFile) : {};
  const { current, previous } = added.courses;
  const record = changes[code]?.[String(current.inputs?.guideVersion?.n)];
  const counts = previous && record && courseContentChanges(previous, current);
  const recount =
    counts &&
    Object.entries(counts).some(
      ([name, count]) =>
        count.added !== record[name]?.added ||
        count.removed !== record[name]?.removed,
    );
  if (recount) Object.assign(record, counts);
  if (!options.write) {
    log("Not written (add --write).");
    return 0;
  }
  for (const [name, course] of Object.entries(added.courses))
    if (JSON.stringify(course) !== JSON.stringify(courses[name])) {
      writeJson(files[name], course);
      log(`Wrote ${files[name]}`);
    }
  if (JSON.stringify(left.store) !== JSON.stringify(store)) {
    writeJson(decisionsFile, left.store);
    log(`Wrote ${decisionsFile}`);
  }
  if (recount) {
    writeJson(changesFile, changes);
    log(`Wrote ${changesFile}`);
  }
  const page = join(
    root,
    "src",
    "content",
    "docs",
    "courses",
    `${code.toLowerCase()}.mdx`,
  );
  if (!existsSync(page)) return 0;
  const rendered = await renderMain(["render", code, "--out", page], {
    env,
    root,
    log,
    error,
    write() {},
  });
  return rendered === 0 ? 0 : 1;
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
