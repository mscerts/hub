#!/usr/bin/env node
/**
 * Reads the date of every recorded study guide version again (src/data_files/study-guide-history/) and corrects the
 * ones that scripts/lib/guide-date.mjs reads differently now. Run it once after teaching the reader a new way in
 * which Microsoft writes the date; the New Exam Monitor's issue about a date that cannot be read asks for it.
 * Runbook: docs/study-guide-changes.md ("The date of a version").
 *
 *   node scripts/study-guide-history-redate.mjs [--dir <folder>] [--courses <folder>] [--write]
 *
 * The version that a course follows is named with its date, so `src/data_files/courses/<CODE>.json`,
 * `<CODE>.next.json` and `<CODE>.previous.json` are corrected with it. Without --write nothing is written: the
 * summary shows what would be.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  asOfOfSection,
  readAllHistories,
  skillsSections,
  writeHistory,
} from "./lib/guide-history.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The date the text of a recorded version states: "YYYY-MM-DD", "YYYY-MM" or null. */
export function statedIn(version) {
  const [section] = skillsSections(version.lines);
  return section ? asOfOfSection(section) : null;
}

/** A history with the date of every version read again: `{ history, changes: [{ n, from, to }] }`. */
export function redated(history) {
  const changes = [];
  const versions = history.versions.map((version) => {
    const asOf = statedIn(version);
    if (asOf === version.asOf) return version;
    changes.push({ n: version.n, from: version.asOf, to: asOf });
    return { ...version, asOf };
  });
  return { history: { ...history, versions }, changes };
}

/** The course files of an exam that name one of the changed versions, with the new text: `[{ file, text }]`. */
export function redatedCourses(coursesDir, code, changes) {
  const changed = [];
  for (const name of [
    `${code}.json`,
    `${code}.next.json`,
    `${code}.previous.json`,
  ]) {
    const file = join(coursesDir, name);
    if (!existsSync(file)) continue;
    const before = readFileSync(file, "utf8");
    const text = before.replace(
      /("guideVersion":\s*\{\s*"n":\s*(\d+),\s*"asOf":\s*)(?:null|"[^"]*")/,
      (whole, head, n) => {
        const change = changes.find((c) => c.n === Number(n));
        return change ? `${head}${JSON.stringify(change.to)}` : whole;
      },
    );
    if (text !== before) changed.push({ file, text });
  }
  return changed;
}

function main(argv) {
  const option = (name, fallback) => {
    const index = argv.indexOf(name);
    return index === -1 ? fallback : argv[index + 1];
  };
  const dir = option("--dir", join(root, "src/data_files/study-guide-history"));
  const coursesDir = option("--courses", join(root, "src/data_files/courses"));
  const write = argv.includes("--write");
  let files = 0;
  for (const before of readAllHistories(dir)) {
    const { history, changes } = redated(before);
    if (!changes.length) continue;
    const courses = redatedCourses(coursesDir, history.code, changes);
    files += 1 + courses.length;
    const list = changes
      .map(
        (c) => `version ${c.n}: ${c.from ?? "no date"} -> ${c.to ?? "no date"}`,
      )
      .join(", ");
    console.log(
      `${history.code}: ${list}${courses.length ? `; ${courses.length} course file${courses.length === 1 ? "" : "s"}` : ""}.`,
    );
    if (!write) continue;
    writeHistory(dir, history);
    for (const { file, text } of courses) writeFileSync(file, text, "utf8");
  }
  console.log(
    files === 0
      ? "Every recorded date is what the study guide says."
      : write
        ? `${files} files written. Render the pages of the courses among them again (docs/course-next.md).`
        : `${files} files would change. Run it again with --write.`,
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2));
}
