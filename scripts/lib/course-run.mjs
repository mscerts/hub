/**
 * Where the scripts of a course run find each other's files: in the folder given with `--run-dir`, else in the
 * system's temp folder (docs/course-playbook.md). `where` is { runDir, tmp }.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export function readJson(file, what) {
  if (!existsSync(file)) throw new Error(`${what} not found: ${file}`);
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`${what} is not valid JSON (${file}): ${e.message}`);
  }
}

export const candidatesDir = ({ runDir, tmp }) =>
  runDir ? join(runDir, "candidates") : join(tmp, "course-candidates");
export const proposeDir = ({ runDir, tmp }) =>
  runDir ? join(runDir, "propose") : join(tmp, "course-propose");
export const judgeDir = ({ runDir, tmp }) =>
  runDir ? join(runDir, "judge") : join(tmp, "course-judge");
export const gatesDir = ({ runDir, tmp }) =>
  runDir ? join(runDir, "gates") : join(tmp, "course-gates");

/** The run a built course file comes from: `build/` is a folder of a run, `course-build/` one of the temp folder. */
export function runOf(builtFile) {
  const folder = dirname(resolve(builtFile));
  return basename(folder) === "course-build"
    ? { tmp: dirname(folder) }
    : { runDir: dirname(folder) };
}

/** The shortlist with what a model named and the searches found (course-propose.mjs merge, course-search.mjs). */
export const mergedFile = (where, code) =>
  join(candidatesDir(where), `${code}.merged.json`);

/** The shortlist of a gap round: the skills that ended up without a page. */
export const gapsFile = (where, code) =>
  join(candidatesDir(where), `${code}.gaps.json`);

/**
 * The shortlist a step starts from: the one the steps after the generator added to, unless the generator ran again
 * since (then what was added belongs to an older shortlist).
 */
export function shortlistFile(where, code) {
  const own = join(candidatesDir(where), `${code}.candidates.json`);
  const merged = mergedFile(where, code);
  if (!existsSync(merged)) return own;
  if (!existsSync(own)) return merged;
  return statSync(merged).mtimeMs >= statSync(own).mtimeMs ? merged : own;
}

/**
 * How the files of a gap round are named in a folder of answers (`<CODE>.gaps-01-<group>...`): "gaps", or "gaps2",
 * "gaps3", ... when an earlier gap round has answers there (files that end in `ending`), which the new round must not
 * overwrite: the gates read all of them.
 */
export function gapRoundName(dir, code, ending) {
  const names = existsSync(dir) ? readdirSync(dir) : [];
  for (let n = 1; ; n++) {
    const round = n === 1 ? "gaps" : `gaps${n}`;
    if (
      !names.some(
        (f) => f.startsWith(`${code}.${round}-`) && f.endsWith(ending),
      )
    )
      return round;
  }
}

/** The course a gap round looks at: the one given, the one the run has built, or the one on the site. */
export const courseFile = ({ runDir }, code, { root, given = null }) =>
  given ??
  (runDir
    ? join(runDir, "build", `${code}.json`)
    : join(root, "src", "data_files", "courses", `${code}.json`));

/** The number and the skill group in the name of a batch file: `01-monitor-and-optimize`. */
export const batchName = (index, count, title) =>
  `${String(index + 1).padStart(count > 99 ? 3 : 2, "0")}-${String(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)}`;

/** The judged files of an exam (course-judge.mjs merge) in a folder; none when the folder does not exist. */
export const judgedFiles = (dir, code) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.startsWith(`${code}.`) && f.endsWith(".judged.json"))
        .sort()
        .map((f) => readJson(join(dir, f), f))
    : [];

/** What the sites have answered in a run (course-search.mjs, course-propose.mjs). */
export const answersFile = ({ runDir, tmp }, code) =>
  join(
    runDir ? join(runDir, "search") : join(tmp, "course-search"),
    `${code}.answers.json`,
  );

const ANSWERS_ARE_GOOD_FOR_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * The answers of the sites, kept so that nothing is asked twice in a run, also not by the gap round after the first
 * one: Microsoft Learn limits how much a program may ask. Returns
 *   { learn, github: Map(query -> [hit]), pages: Map(path -> page | null), save() }
 * What failed (an Error among the pages) is not kept: the next run asks again. A file that nobody has added to for two
 * weeks is started afresh, because pages change.
 */
export function savedAnswers(file, { now = Date.now() } = {}) {
  const kept =
    existsSync(file) && now - statSync(file).mtimeMs < ANSWERS_ARE_GOOD_FOR_MS
      ? readJson(file, "the saved answers")
      : {};
  const answers = Object.fromEntries(
    ["learn", "github", "pages"].map((what) => [
      what,
      new Map(Object.entries(kept[what] ?? {})),
    ]),
  );
  return {
    ...answers,
    save() {
      const good = Object.entries(answers).map(([what, map]) => [
        what,
        Object.fromEntries(
          [...map].filter(([, answer]) => !(answer instanceof Error)),
        ),
      ]);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify(Object.fromEntries(good))}\n`);
    },
  };
}
