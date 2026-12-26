#!/usr/bin/env node
/**
 * Adds what a study guide said before the hub's own record, read from copies of Microsoft's page that the Internet
 * Archive saved. The history of a guide starts on the day the New Exam Monitor first stored its text, and Microsoft's
 * page keeps only the newest version, so a change that Microsoft made before that day is on no change page.
 * Runbook: docs/study-guide-changes.md ("Older versions from the Internet Archive").
 *
 *   node scripts/study-guide-history-archived.mjs <CODE ...> [--all] [--saved <folder>] [--cache <folder>] [--dir <folder>] [--courses <folder>] [--write]
 *
 * For each exam it lists the saved copies of its study guide (the Wayback Machine's index, both the address with
 * /en-us/ and the one without, answers 200 only, one copy a day), keeps those saved before the first day of the
 * hub's own record, and looks for the last one that still shows another version than the hub's first (`lastOlderCopy`:
 * back from the newest copy in growing steps, then by halving, so it reads a few copies and not all of them). That
 * version goes in front of the history (`withArchivedVersions`). --all reads every copy, for every version they have.
 * A copy is read with the monitor's reader (`parseStudyGuide`); one that is not a readable study guide is skipped.
 * The courses of the exam name their guide version by number, so the `inputs.guideVersion.n` of
 * `src/data_files/courses/<CODE>.json`, `<CODE>.next.json` and `<CODE>.previous.json` is moved with it. Without
 * --write nothing is written.
 *
 * The archive refuses visitors that ask too often. The script waits between its requests, keeps every page it got in
 * the --cache folder (.course-runs/archive, ignored by git) and stops as soon as the archive refuses it for good: the
 * same command goes on from there later.
 *
 * --saved <folder> reads copies that a person saved from the archive in a browser instead of asking the archive:
 * files named `<CODE>-<14-digit timestamp>.htm` or `.html`, the timestamp of the copy's address (the names the
 * cache uses too).
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseStudyGuide } from "./new-exam-check.mjs";
import {
  firstOwnVersion,
  readHistory,
  showsVersion,
  withArchivedVersions,
  writeHistory,
} from "./lib/guide-history.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// The Wayback Machine answers 429 to a client that asks more than about one page every few seconds, and keeps
// refusing for a while after: wait between requests, honour Retry-After, and give up rather than hammer it.
const DELAY_MS = 6000;
const RETRIES = 4;
const BACKOFF_MS = 30000;
const TIMEOUT_MS = 90000;
const USER_AGENT =
  "msfthub-study-guide-history (+https://github.com/mscerts/hub; one-off read of archived study guides)";

/** The archive refuses us or cannot be reached: every further request would end the same way. */
export class ArchiveBusy extends Error {}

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
    if (!savedSnapshot(name, code)) continue;
    const copy = savedSnapshot(name, code, readFileSync(file, "utf8"));
    const seen = byDay.get(copy.day);
    if (seen && seen.timestamp <= copy.timestamp) continue;
    byDay.set(copy.day, { ...copy, file });
  }
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

/**
 * The last of the copies (oldest first) that still shows an older version, or null when none does. It assumes what a
 * guide normally does: once the newer version is on the page, it stays. So it starts at the newest copy, goes back in
 * growing steps until a copy is older, and then halves what lies between. `stateOf(copy)` says what a copy shows:
 * "older", "ours", or null for one that cannot be read, which then counts as the readable copy before it.
 */
export async function lastOlderCopy(copies, stateOf) {
  /** The newest readable copy at or before a place: `{ at, older }`, `at` -1 when there is none. */
  const look = async (from) => {
    for (let at = from; at >= 0; at--) {
      const state = await stateOf(copies[at]);
      if (state) return { at, older: state === "older" };
    }
    return { at: -1, older: false };
  };

  let ours = copies.length; // from here on every copy shows our version (behind the last one starts our own record)
  let low = -1; // up to here none does
  let last = null; // the newest copy read that is older
  let step = 1;
  while (ours - low > 1) {
    const from = low < 0 ? Math.max(0, ours - step) : (low + ours) >> 1;
    step *= 2;
    const found = await look(from);
    if (found.at >= 0 && !found.older) {
      ours = found.at;
      continue;
    }
    low = from;
    if (found.older) last = copies[found.at];
  }
  return last;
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

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let lastRequest = 0;

/** The 14-digit day and time of a copy in an address of the archive. */
const copyOf = (url) => /\/web\/(\d{14})/.exec(url)?.[1];

/**
 * The text of an address of the archive, never sooner than DELAY_MS after the request before; null when the archive
 * has no page there (404, or it leads to a copy of another day). Every other refusal ends the run (ArchiveBusy).
 */
async function fetchText(url) {
  let problem = "";
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    await wait(Math.max(0, lastRequest + DELAY_MS - Date.now()));
    let after = 0;
    let again = true;
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 404) return null;
      if (response.ok)
        return copyOf(response.url) === copyOf(url)
          ? await response.text()
          : null;
      problem = `answered ${response.status}`;
      again = response.status === 429 || response.status >= 500;
      after = Number(response.headers.get("retry-after")) * 1000;
    } catch (error) {
      problem = `did not answer (${error.cause?.code ?? error.message})`;
    } finally {
      lastRequest = Date.now();
    }
    if (!again || attempt === RETRIES) break;
    const pause = after > 0 ? after : BACKOFF_MS * 2 ** (attempt - 1);
    console.log(`  (the archive ${problem}, waiting ${pause / 1000} s)`);
    await wait(pause);
  }
  throw new ArchiveBusy(`the archive ${problem}`);
}

/** The copies the archive has of an exam's study guide; the list is kept in the cache folder for the next run. */
async function listSnapshots(code, { start, cache, get }) {
  const file = join(cache, `${code}-copies.json`);
  if (existsSync(file)) {
    const kept = JSON.parse(readFileSync(file, "utf8"));
    if (kept.listed > start) return kept.copies;
  }
  const rows = [];
  for (const address of guideAddresses(code)) {
    const text = await get(
      `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(address)}&output=json&fl=timestamp,original,statuscode`,
    );
    rows.push(...(text?.trim() ? JSON.parse(text).slice(1) : []));
  }
  const copies = snapshotsOfIndex([
    ["timestamp", "original", "statuscode"],
    ...rows,
  ]);
  if (copies.length) {
    const listed = new Date().toISOString().slice(0, 10);
    writeFileSync(file, JSON.stringify({ listed, copies }, null, 1), "utf8");
  }
  return copies;
}

/** The page of a copy: its saved file, the cache, or the archive (null when the archive has none after all). */
async function pageOf(copy, code, { cache, get }) {
  if (copy.file) return readFileSync(copy.file, "utf8");
  const file = join(cache, `${code}-${copy.timestamp}.htm`);
  if (existsSync(file)) return readFileSync(file, "utf8");
  const page = await get(copy.raw);
  if (page !== null) writeFileSync(file, page, "utf8");
  return page;
}

/** The guide lines on a page, or why it is no readable study guide: `{ lines }` or `{ problem }`. */
function guideOf(page, code) {
  if (page === null)
    return { problem: "the archive has no page for this copy" };
  const guide = parseStudyGuide(page, code);
  const isHeading = (line) => /^## Skills measured/.test(line);
  const at = guide.lines?.findIndex(isHeading) ?? -1;
  if (at < 0) return { problem: guide.reason || "no skills section found" };
  // A skills section with nothing under its heading is a page the reader could not follow, not a version.
  if (guide.lines.slice(at + 1).every(isHeading))
    return { problem: guide.reason || "the skills section is empty" };
  return guide.ok ? { lines: guide.lines } : { problem: guide.reason };
}

/**
 * Import one exam. Returns "added" when a version went in front of the history, "nothing" when the copies show no
 * other version than the hub's first (the history is then left as it is). `get` fetches an address of the archive.
 */
export async function importExam(
  code,
  { dir, coursesDir, cache, saved = null, all = false, write = false, get },
) {
  const history = readHistory(dir, code);
  const own = history && firstOwnVersion(history);
  if (!own) throw new Error("no recorded version yet");
  const start = own.firstSeen;
  if (!saved) mkdirSync(cache, { recursive: true });
  const copies = (
    saved
      ? savedSnapshots(saved, code)
      : await listSnapshots(code, { start, cache, get })
  ).filter((copy) => copy.day < start);
  console.log(
    `${code}: ${copies.length} saved cop${copies.length === 1 ? "y" : "ies"} before ${start}`,
  );

  /** What a copy says, read once: its guide lines, or null (and why, in the output). */
  const read = new Map();
  const linesOf = async (copy) => {
    if (!read.has(copy)) {
      const page = await pageOf(copy, code, { cache, get });
      const { lines = null, problem } = guideOf(page, code);
      const heading = lines?.find((line) => /^## Skills measured/.test(line));
      console.log(`  ${copy.day}: ${heading ?? `skipped, ${problem}`}`);
      read.set(copy, lines);
    }
    return read.get(copy);
  };

  let used = copies;
  if (all) for (const copy of copies) await linesOf(copy);
  else {
    const last = await lastOlderCopy(copies, async (copy) => {
      const lines = await linesOf(copy);
      if (!lines) return null;
      return showsVersion(lines, own) ? "ours" : "older";
    });
    used = last ? [last] : [];
  }
  const { history: next, renumber } = withArchivedVersions(
    history,
    used
      .filter((copy) => read.get(copy))
      .map((copy) => ({
        day: copy.day,
        url: copy.url,
        lines: read.get(copy),
      })),
  );
  const added = next.versions.filter((version) => version.archived);
  if (!added.length) {
    console.log("  no older version in these copies, nothing to add");
    return "nothing";
  }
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
  if (write) {
    writeHistory(dir, next);
    for (const course of courses)
      writeFileSync(course.file, course.text, "utf8");
  }
  return "added";
}

/** The command line; returns the exit code. */
export async function run(argv, get = fetchText) {
  const write = argv.includes("--write");
  const all = argv.includes("--all");
  const option = (name, fallback) => {
    const i = argv.indexOf(name);
    return i === -1 ? fallback : resolve(argv[i + 1]);
  };
  const options = {
    dir: option("--dir", join(root, "src/data_files/study-guide-history")),
    coursesDir: option("--courses", join(root, "src/data_files/courses")),
    cache: option("--cache", join(root, ".course-runs/archive")),
    saved: option("--saved", null),
    all,
    write,
    get,
  };
  const codes = argv.filter(
    (arg, i) =>
      /^[A-Z]{2,3}-\d{2,4}$/.test(arg) &&
      !["--dir", "--courses", "--saved", "--cache"].includes(argv[i - 1]),
  );
  if (!codes.length) {
    console.error(
      "Usage: node scripts/study-guide-history-archived.mjs <CODE ...> [--all] [--saved <folder>] [--cache <folder>] [--dir <folder>] [--courses <folder>] [--write]",
    );
    return 2;
  }
  const done = { added: [], nothing: [] };
  const failed = [];
  let busy = null;
  for (const code of codes) {
    try {
      done[await importExam(code, options)].push(code);
    } catch (error) {
      failed.push(code);
      console.error(`${code}: ${error.message}`);
      if (error instanceof ArchiveBusy) {
        busy = codes.slice(codes.indexOf(code));
        break;
      }
    }
  }
  console.log(
    `\n${write ? "Added a version to" : "Would add a version to (dry run: --write writes it)"}: ${done.added.join(", ") || "none"}`,
  );
  if (done.nothing.length)
    console.log(`No older version found: ${done.nothing.join(", ")}`);
  if (busy)
    console.log(
      `Not done, because the archive refuses more requests now: ${busy.join(", ")}. Run the same command again later: the pages read so far are kept in ${options.cache}.`,
    );
  else if (failed.length) console.log(`Failed: ${failed.join(", ")}`);
  return failed.length ? 1 : 0;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = await run(process.argv.slice(2));
}
