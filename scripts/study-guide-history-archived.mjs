#!/usr/bin/env node
/**
 * Adds the older versions of a study guide, read from copies of Microsoft's page that the Internet Archive saved,
 * in front of the versions the hub recorded itself. The history of a guide starts on the day the New Exam Monitor
 * first stored its text, and Microsoft's page keeps only the newest version (with a change log table that names
 * what changed but not the old text), so for an exam the hub started covering late nothing older is known.
 * Runbook: docs/study-guide-changes.md ("Older versions from the Internet Archive").
 *
 *   node scripts/study-guide-history-archived.mjs <CODE ...> [--newest <N>] [--saved <folder>] [--dir <folder>] [--courses <folder>] [--write]
 *
 * For each exam it lists the saved copies of its study guide (the Wayback Machine's index, both the address with
 * /en-us/ and the one without, answers 200 only, one copy a day), keeps those saved before the first day of the
 * hub's own record, reads each with the monitor's reader (`parseStudyGuide`) and puts the versions they make in
 * front of the history (`withArchivedVersions`). A copy that is not a readable study guide is reported and skipped.
 * The courses of the exam name their guide version by number, so the `inputs.guideVersion.n` of
 * `src/data_files/courses/<CODE>.json`, `<CODE>.next.json` and `<CODE>.previous.json` is moved with it. Without --write nothing is written.
 *
 * --saved <folder> reads copies that a person saved from the archive in a browser instead of asking the archive (for
 * when it keeps answering 429 or 503): files named `<CODE>-<14-digit timestamp>.htm` or `.html`, the timestamp
 * of the copy's address. The rest is the same: copies saved on or after the first day of the hub's record are left out.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseStudyGuide } from "./new-exam-check.mjs";
import {
  readHistory,
  withArchivedVersions,
  writeHistory,
} from "./lib/guide-history.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// The Wayback Machine answers 429 to a client that asks more than about one page every few seconds, and keeps
// refusing for a while after: wait between requests, honour Retry-After, and give up rather than hammer it.
const DELAY_MS = 6000;
const RETRIES = 4;
const BACKOFF_MS = 30000;
const USER_AGENT =
  "msfthub-study-guide-history (+https://github.com/mscerts/hub; one-off read of archived study guides)";

/** The Learn addresses a study guide has been saved under. */
export const guideAddresses = (code) =>
  ["/en-us", ""].map(
    (locale) =>
      `learn.microsoft.com${locale}/credentials/certifications/resources/study-guides/${code.toLowerCase()}`,
  );

/**
 * The saved copies in an answer of the Wayback Machine's index (`output=json`, fields timestamp, original,
 * statuscode): `[{ day, timestamp, original, url, raw }]`, answers 200 only, the first copy of each day, oldest
 * first. `url` is the copy as a visitor opens it, `raw` the page as Learn served it (no archive toolbar).
 */
export function snapshotsOfIndex(rows) {
  const byDay = new Map();
  for (const row of rows.slice(1)) {
    const [timestamp, original, status] = row;
    if (status !== "200" || !/^\d{14}$/.test(timestamp ?? "")) continue;
    const day = `${timestamp.slice(0, 4)}-${timestamp.slice(4, 6)}-${timestamp.slice(6, 8)}`;
    const https = String(original).replace(/^http:\/\//, "https://");
    if (!/^https:\/\/learn\.microsoft\.com\//.test(https)) continue;
    const seen = byDay.get(day);
    if (seen && seen.timestamp <= timestamp) continue;
    byDay.set(day, {
      day,
      timestamp,
      original: https,
      url: `https://web.archive.org/web/${timestamp}/${https}`,
      raw: `https://web.archive.org/web/${timestamp}id_/${https}`,
    });
  }
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

/**
 * The copy that a saved file holds, from its name `<CODE>-<timestamp>.htm(l)`, or null for another exam's file or
 * another name. `text` is the page: the Learn address it was saved from is read from the archive's own links in
 * it, the address with /en-us/ when it has none. Same shape as snapshotsOfIndex, plus `file`.
 */
export function savedSnapshot(name, code, text = "") {
  const match = new RegExp(`^${code}-(\\d{14})\\.html?$`, "i").exec(name);
  if (!match) return null;
  const timestamp = match[1];
  const day = `${timestamp.slice(0, 4)}-${timestamp.slice(4, 6)}-${timestamp.slice(6, 8)}`;
  const link = new RegExp(
    `web\\.archive\\.org/web/${timestamp}/(https?://learn\\.microsoft\\.com/(?:en-us/)?credentials/certifications/resources/study-guides/${code.toLowerCase()})\\b`,
  ).exec(text);
  const original = (link?.[1] ?? `https://${guideAddresses(code)[0]}`).replace(
    /^http:\/\//,
    "https://",
  );
  return {
    day,
    timestamp,
    original,
    url: `https://web.archive.org/web/${timestamp}/${original}`,
    raw: `https://web.archive.org/web/${timestamp}id_/${original}`,
    file: name,
  };
}

/** The saved copies of an exam in a folder, the first of each day, oldest first (see savedSnapshot). */
function savedSnapshots(folder, code) {
  const byDay = new Map();
  for (const name of readdirSync(folder).sort()) {
    const file = join(folder, name);
    const copy = savedSnapshot(name, code, readFileSync(file, "utf8"));
    if (!copy) continue;
    const seen = byDay.get(copy.day);
    if (seen && seen.timestamp <= copy.timestamp) continue;
    byDay.set(copy.day, { ...copy, file });
  }
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

/** The course files of an exam whose `inputs.guideVersion.n` moves, with the new text: `[{ file, text }]`. */
export function renumberedCourses(coursesDir, code, renumber) {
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
      /("guideVersion":\s*\{\s*"n":\s*)(\d+)/,
      (whole, head, n) =>
        renumber.has(Number(n)) ? `${head}${renumber.get(Number(n))}` : whole,
    );
    if (text !== before) changed.push({ file, text });
  }
  return changed;
}

const pause = () => new Promise((done) => setTimeout(done, DELAY_MS));

async function fetchText(url) {
  let last;
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": USER_AGENT },
      });
      if (response.ok) return response.text();
      last = new Error(`${url} answered ${response.status}`);
      if (response.status < 500 && response.status !== 429) break;
      const after = Number(response.headers.get("retry-after"));
      if (attempt < RETRIES) {
        const wait = after > 0 ? after * 1000 : BACKOFF_MS * 2 ** (attempt - 1);
        console.log(
          `  (answered ${response.status}, waiting ${wait / 1000} s)`,
        );
        await new Promise((done) => setTimeout(done, wait));
      }
      continue;
    } catch (error) {
      last = error;
    }
    if (attempt < RETRIES)
      await new Promise((done) => setTimeout(done, BACKOFF_MS));
  }
  throw last;
}

async function listSnapshots(code) {
  const all = [];
  for (const address of guideAddresses(code)) {
    const index = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(address)}&output=json&fl=timestamp,original,statuscode`;
    const text = await fetchText(index);
    all.push(...(text.trim() ? JSON.parse(text).slice(1) : []));
    await pause();
  }
  return snapshotsOfIndex([["timestamp", "original", "statuscode"], ...all]);
}

async function importExam(code, { dir, coursesDir, write, newest, saved }) {
  const history = readHistory(dir, code);
  const own = history.versions.filter((v) => !v.archived);
  if (!own.length) throw new Error("no recorded version yet");
  const start = own[0].firstSeen;
  const listed = saved
    ? savedSnapshots(saved, code)
    : await listSnapshots(code);
  const before = listed.filter((s) => s.day < start);
  // --newest N reads only the N copies saved last before our own record: fewer requests to an archive that
  // rate-limits, and still the version that the hub's first own version replaced.
  const copies = newest ? before.slice(-newest) : before;
  console.log(
    `${code}: ${before.length} saved cop${before.length === 1 ? "y" : "ies"} before ${start}${copies.length < before.length ? `, reading the newest ${copies.length}` : ""}`,
  );
  const snapshots = [];
  for (const copy of copies) {
    if (!saved) await pause();
    // A copy that could not be fetched stops the exam: leaving it out could hide a version between two others.
    // A copy that is not a readable study guide (an error page the archive saved) is only skipped.
    const page = copy.file
      ? readFileSync(copy.file, "utf8")
      : await fetchText(copy.raw);
    const guide = parseStudyGuide(page, code);
    // A skills section with nothing under its heading is a page the reader could not follow, not a version.
    const skillsAt = guide.lines?.findIndex((l) =>
      /^## Skills measured/.test(l),
    );
    const skills =
      skillsAt >= 0
        ? guide.lines
            .slice(skillsAt + 1)
            .filter((l) => !/^## Skills measured/.test(l))
        : [];
    if (!guide.ok || !skills.length) {
      console.log(
        `  ${copy.day}: skipped, ${guide.reason || (skillsAt >= 0 ? "the skills section is empty" : "no skills section found")}`,
      );
      continue;
    }
    snapshots.push({ day: copy.day, url: copy.url, lines: guide.lines });
    const heading = guide.lines.find((l) => /^## Skills measured/.test(l));
    console.log(`  ${copy.day}: ${heading ?? "no skills heading"}`);
  }
  const { history: next, renumber } = withArchivedVersions(history, snapshots);
  const added = next.versions.filter((v) => v.archived);
  for (const v of added)
    console.log(
      `  version ${v.n}: ${v.asOf ? `as of ${v.asOf}` : "no date stated"}, saved ${v.firstSeen}${v.corrections ? `, ${v.corrections.length} correction(s)` : ""}`,
    );
  const moved = [...renumber].filter(([from, to]) => from !== to);
  if (moved.length)
    console.log(
      `  own versions renumbered: ${moved.map(([from, to]) => `${from} -> ${to}`).join(", ")}`,
    );
  const courses = renumberedCourses(coursesDir, code, renumber);
  for (const course of courses)
    console.log(`  course version reference moved: ${course.file}`);
  if (!write) {
    console.log("  (dry run: add --write to write)");
    return;
  }
  writeHistory(dir, next);
  for (const course of courses) writeFileSync(course.file, course.text, "utf8");
}

async function main(argv) {
  const write = argv.includes("--write");
  const option = (name, fallback) => {
    const i = argv.indexOf(name);
    return i === -1 ? fallback : resolve(argv[i + 1]);
  };
  const dir = option("--dir", join(root, "src/data_files/study-guide-history"));
  const coursesDir = option("--courses", join(root, "src/data_files/courses"));
  const saved = option("--saved", null);
  const newestIndex = argv.indexOf("--newest");
  const newest = newestIndex === -1 ? null : Number(argv[newestIndex + 1]);
  const codes = argv.filter(
    (arg, i) =>
      /^[A-Z]{2,3}-\d{2,4}$/.test(arg) &&
      !["--dir", "--courses", "--saved"].includes(argv[i - 1]),
  );
  if (
    !codes.length ||
    (newest !== null && !(Number.isInteger(newest) && newest > 0))
  ) {
    console.error(
      "Usage: node scripts/study-guide-history-archived.mjs <CODE ...> [--newest <N>] [--saved <folder>] [--dir <folder>] [--courses <folder>] [--write]",
    );
    return 2;
  }
  let failed = 0;
  for (const code of codes) {
    try {
      await importExam(code, { dir, coursesDir, write, newest, saved });
    } catch (error) {
      failed++;
      console.error(`${code}: ${error.message}`);
    }
  }
  return failed ? 1 : 0;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = await main(process.argv.slice(2));
}
