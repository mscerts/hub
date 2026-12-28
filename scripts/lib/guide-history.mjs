/**
 * Study guide version history: the store behind the "Study Guide Changes" pages.
 * Pure rules plus a small file layer. Runbook: docs/study-guide-changes.md.
 *
 * One file per exam, `src/data_files/study-guide-history/<CODE>.json`, holds every version of the
 * exam's study guide the New Exam Monitor has seen. The input is the guide text the monitor already
 * stores (`studyGuides[].lines` of src/data_files/learn-exams.json): one string per line, headings as
 * `## Title`, bullets as `- text`.
 *
 * What a version is
 * - The version live on Microsoft's page is the FIRST "## Skills measured ..." section of the guide.
 *   GH-900's page has no such heading: its skills part is a "## Domains" section, which is recorded as
 *   "## Skills measured" (the stored guide keeps "## Domains", so its hash does not change).
 *   A page can carry a second one ("## Skills measured prior to <date>"); that is Microsoft's own
 *   previous version, kept as `priorOnPage` of the version that carried it.
 * - A version is identified by the date the guide shows ("Skills measured as of October 14, 2026"),
 *   because that is what a visitor sees. `asOf` is that date as YYYY-MM-DD, as YYYY-MM when the guide
 *   names only the month ("as of July 2026", some GitHub exams), or null when it states none.
 *   `firstSeen` is the day we first saw the version (UTC).
 * - Only the skills part is kept (audience profile, skills at a glance, domains, groups, tasks).
 *   Notices and "Updates to the exam" are left out: the change pages do not show them.
 *
 * What a change is (`recordVersion`)
 * - the same text again: nothing happens;
 * - a different `asOf` (also when only the date changed): a new version, appended;
 * - the same `asOf` but different text: a correction of that version, made in place, and the lines
 *   it had are kept in `corrections` so History can still show the edit;
 * - two undated versions are never "the same date", so every text change of an undated guide is a
 *   new version.
 * An `asOf` EARLIER than the previous version's is still a new version: the page wins, whatever the
 * dates say (DP-750 and DP-800 went from "October 19, 2026" to "March 11/12, 2026" on 2026-10-29).
 * A guide that the hub only reads differently now, while Microsoft's page is the same, is no change:
 * the newest version takes over the lines in place (`rereadVersion`).
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { hasUnreadDate, statedDate } from "./guide-date.mjs";

export const HISTORY_SCHEMA_VERSION = 1;

const SKILLS_HEADING = /^## Skills measured\b/;
const DOMAINS_HEADING = /^## Domains$/;
const GLANCE_HEADING = /^#{2,4} Skills at a glance\b/i;

/**
 * "Skills measured as of October 14, 2026" -> "2026-10-14" and "... as of July 2026" -> "2026-07" (guide-date.mjs);
 * a heading without a date -> null.
 */
export const asOfOfHeading = (heading) => statedDate(heading)?.iso ?? null;

/**
 * The date a skills section states: in its own heading, else in its "Skills at a glance" heading. GH-900 has it
 * there ("### Skills at a glance as of January 2026"), because its page has no "Skills measured" heading.
 */
export function asOfOfSection(section) {
  return datedHeadings(section).map(asOfOfHeading).find(Boolean) ?? null;
}

/** The headings of a skills section that can state its date, as text. */
const datedHeadings = ({ heading, lines }) => [
  heading,
  ...lines
    .filter((line) => GLANCE_HEADING.test(line))
    .slice(0, 1)
    .map((line) => line.replace(/^#+ /, "")),
];

/**
 * The heading of a recorded version that names a year although no date can be read from it, else null: Microsoft
 * wrote the date in a way that guide-date.mjs does not know, and the site would take the version for one in force.
 */
export function unreadDateOf(version) {
  if (version.asOf !== null) return null;
  const [section] = skillsSections(version.lines);
  return section ? (datedHeadings(section).find(hasUnreadDate) ?? null) : null;
}

/**
 * The sections of a stored guide: `[{ heading, lines }]`, one per "## Skills measured ..." heading,
 * `lines` starting with the heading. The first is the live version. A guide with no such heading but a
 * "## Domains" section (GH-900) has one section, relabelled "## Skills measured" and running to the end of
 * the stored text (the "Updates to the exam" part comes before it).
 */
export function skillsSections(lines) {
  if (!Array.isArray(lines)) return [];
  const starts = [];
  lines.forEach((line, index) => {
    if (SKILLS_HEADING.test(line)) starts.push(index);
  });
  if (starts.length === 0) {
    const domains = lines.findIndex((line) => DOMAINS_HEADING.test(line));
    if (domains === -1) return [];
    const slice = ["## Skills measured", ...lines.slice(domains + 1)];
    return slice.length > 1
      ? [{ heading: "Skills measured", lines: slice }]
      : [];
  }
  return starts.map((start, i) => {
    const slice = lines.slice(start, starts[i + 1] ?? lines.length);
    return { heading: slice[0].replace(/^## /, ""), lines: slice };
  });
}

const sameLines = (a, b) =>
  a.length === b.length && a.every((line, index) => line === b[index]);

/** An empty history for an exam. */
export function emptyHistory(code) {
  return { schemaVersion: HISTORY_SCHEMA_VERSION, code, versions: [] };
}

function newVersion(n, section, prior, today) {
  const version = {
    n,
    asOf: asOfOfSection(section),
    firstSeen: today,
    lines: section.lines,
  };
  if (prior)
    version.priorOnPage = {
      asOf: asOfOfHeading(prior.heading),
      lines: prior.lines,
    };
  return version;
}

/**
 * Record the guide as it is today. Returns `{ history, event }`: `event` is null when nothing
 * changed, else `{ kind: "first" | "new" | "corrected", n }`. The input is not modified.
 */
export function recordVersion(history, lines, today) {
  const [live, prior] = skillsSections(lines);
  if (!live) return { history, event: null };
  const next = structuredClone(history);
  const latest = next.versions.at(-1);

  if (!latest) {
    next.versions.push(newVersion(1, live, prior, today));
    return { history: next, event: { kind: "first", n: 1 } };
  }
  if (sameLines(latest.lines, live.lines)) return { history, event: null };

  const asOf = asOfOfSection(live);
  if (latest.asOf !== null && asOf === latest.asOf) {
    (latest.corrections ??= []).push({ day: today, before: latest.lines });
    latest.lines = live.lines;
    if (prior)
      latest.priorOnPage = {
        asOf: asOfOfHeading(prior.heading),
        lines: prior.lines,
      };
    return { history: next, event: { kind: "corrected", n: latest.n } };
  }

  const version = newVersion(latest.n + 1, live, prior, today);
  next.versions.push(version);
  return { history: next, event: { kind: "new", n: version.n } };
}

/**
 * Take over the lines of a guide that the hub reads differently now although Microsoft did not republish its page:
 * the newest version was read wrongly before, so it gets the new lines and keeps its number and its day, and History
 * gets no entry for a change that Microsoft never made. Returns `{ history, event }` like `recordVersion`, with
 * `kind: "reread"`.
 */
export function rereadVersion(history, lines) {
  const [live, prior] = skillsSections(lines);
  const latest = history.versions.at(-1);
  if (!live || !latest || sameLines(latest.lines, live.lines))
    return { history, event: null };
  const next = structuredClone(history);
  const { asOf, lines: fresh, priorOnPage } = newVersion(0, live, prior, "");
  Object.assign(next.versions.at(-1), {
    asOf,
    lines: fresh,
    ...(priorOnPage ? { priorOnPage } : {}),
  });
  return { history: next, event: { kind: "reread", n: latest.n } };
}

// ---------------------------------------------------------------------------
// Older versions from the Internet Archive
// ---------------------------------------------------------------------------

/** Two readings of one version of the guide: the same stated date, or the same lines. */
const sameVersion = (a, b) =>
  (a.asOf !== null && a.asOf === b.asOf) || sameLines(a.lines, b.lines);

/** The first version the hub recorded itself, or null: the versions from saved copies stand before it. */
export const firstOwnVersion = (history) =>
  history.versions.find((version) => !version.archived) ?? null;

/** Whether a page with these guide lines shows this version (a correction made under the same date included). */
export function showsVersion(lines, version) {
  const [live, prior] = skillsSections(lines);
  return Boolean(live) && sameVersion(newVersion(1, live, prior, ""), version);
}

/** The address of a saved copy as a visitor opens it: https://web.archive.org/web/<14 digits>/<Learn address>. */
export const ARCHIVED_COPY =
  /^https:\/\/web\.archive\.org\/web\/\d{14}\/https:\/\/learn\.microsoft\.com\/\S+$/;

/**
 * Put the versions read from saved copies of Microsoft's page in front of the versions the hub recorded itself.
 * `snapshots` is `[{ day, url, lines }]`: the day the Internet Archive saved the copy, the copy's address
 * (`ARCHIVED_COPY`) and the guide lines read from it, as the monitor stores them. They go through `recordVersion`
 * oldest first, with the day of the copy as `firstSeen`, and every version they make carries `archived`, the
 * copy it was first read from. Copies saved on or after the first day of the hub's own record are left out. The
 * newest archived version is dropped when it is the hub's first own version again (the same lines, or the same
 * date): the hub's own record wins. Versions an earlier import added are replaced, so running it again is safe.
 *
 * Returns `{ history, renumber }`: `renumber` maps the `n` of each own version before the import to its `n`
 * after it (courses name a version by `n`, see scripts/lib/course-version.mjs).
 */
export function withArchivedVersions(history, snapshots) {
  const own = history.versions.filter((v) => !v.archived);
  if (!own.length)
    throw new Error(
      `${history.code} has no version of its own to put archived versions in front of`,
    );
  const start = own[0].firstSeen;
  let archived = emptyHistory(history.code);
  const ordered = [...snapshots]
    .filter((s) => s.day < start)
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  for (const snapshot of ordered) {
    if (!ARCHIVED_COPY.test(snapshot.url))
      throw new Error(`not a saved copy address: ${snapshot.url}`);
    const { history: next, event } = recordVersion(
      archived,
      snapshot.lines,
      snapshot.day,
    );
    archived = next;
    if (event && event.kind !== "corrected")
      archived.versions.at(-1).archived = snapshot.url;
  }
  const versions = archived.versions;
  const last = versions.at(-1);
  if (last && sameVersion(last, own[0])) versions.pop();
  const renumber = new Map();
  own.forEach((version) => {
    const n = versions.length + 1;
    renumber.set(version.n, n);
    versions.push({ ...structuredClone(version), n });
  });
  return {
    history: {
      schemaVersion: history.schemaVersion,
      code: history.code,
      versions,
    },
    renumber,
  };
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

export const historyFileName = (code) => `${code}.json`;

/** JSON with every `lines` array on one row per line, so a git diff of a version change is readable. */
export function serializeHistory(history) {
  const lineArray = (lines, indent) =>
    `[\n${lines.map((line) => `${indent}  ${JSON.stringify(line)}`).join(",\n")}\n${indent}]`;
  const version = (v) => {
    const parts = [
      `      "n": ${v.n}`,
      `      "asOf": ${JSON.stringify(v.asOf)}`,
      `      "firstSeen": ${JSON.stringify(v.firstSeen)}`,
      ...(v.archived
        ? [`      "archived": ${JSON.stringify(v.archived)}`]
        : []),
      `      "lines": ${lineArray(v.lines, "      ")}`,
    ];
    if (v.priorOnPage)
      parts.push(
        `      "priorOnPage": {\n        "asOf": ${JSON.stringify(v.priorOnPage.asOf)},\n        "lines": ${lineArray(v.priorOnPage.lines, "        ")}\n      }`,
      );
    if (v.corrections?.length)
      parts.push(
        `      "corrections": [\n${v.corrections
          .map(
            (c) =>
              `        {\n          "day": ${JSON.stringify(c.day)},\n          "before": ${lineArray(c.before, "          ")}\n        }`,
          )
          .join(",\n")}\n      ]`,
      );
    return `    {\n${parts.join(",\n")}\n    }`;
  };
  return (
    `{\n  "schemaVersion": ${history.schemaVersion},\n  "code": ${JSON.stringify(history.code)},\n` +
    `  "versions": [\n${history.versions.map(version).join(",\n")}\n  ]\n}\n`
  );
}

/** Check a parsed file; throws with the reason. Returns the history. */
export function validateHistory(history, where = "history") {
  const fail = (reason) => {
    throw new Error(`Corrupt study guide history ${where}: ${reason}.`);
  };
  if (!history || typeof history !== "object") fail("not an object");
  if (history.schemaVersion !== HISTORY_SCHEMA_VERSION)
    fail(
      `schemaVersion is ${history.schemaVersion}, expected ${HISTORY_SCHEMA_VERSION}`,
    );
  if (!/^[A-Z]{2,3}-\d{2,4}$/.test(history.code ?? ""))
    fail("code is not an exam code");
  if (!Array.isArray(history.versions)) fail("versions is not an array");
  history.versions.forEach((v, index) => {
    if (v.n !== index + 1) fail(`version ${index + 1} has n ${v.n}`);
    if (v.asOf !== null && !/^\d{4}-\d{2}(-\d{2})?$/.test(v.asOf ?? ""))
      fail(`version ${v.n} asOf`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.firstSeen ?? ""))
      fail(`version ${v.n} firstSeen`);
    if (v.archived !== undefined) {
      if (!ARCHIVED_COPY.test(String(v.archived)))
        fail(`version ${v.n} archived is not a saved copy address`);
      if (index > 0 && !history.versions[index - 1].archived)
        fail(`version ${v.n} is archived but comes after a version of our own`);
    }
    if (
      !Array.isArray(v.lines) ||
      !v.lines.length ||
      !SKILLS_HEADING.test(v.lines[0])
    )
      fail(`version ${v.n} lines do not start with a Skills measured heading`);
  });
  if (history.versions.at(-1)?.archived)
    fail("the newest version is archived, not one of our own");
  return history;
}

export function readHistory(dir, code) {
  const file = join(dir, historyFileName(code));
  if (!existsSync(file)) return emptyHistory(code);
  return validateHistory(JSON.parse(readFileSync(file, "utf8")), file);
}

export function writeHistory(dir, history) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, historyFileName(history.code));
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, serializeHistory(history), "utf8");
  renameSync(tmp, file);
  return file;
}

/** Every history in a folder, sorted by exam code. */
export function readAllHistories(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => /^[A-Z]{2,3}-\d{2,4}\.json$/.test(name))
    .sort()
    .map((name) =>
      validateHistory(JSON.parse(readFileSync(join(dir, name), "utf8")), name),
    );
}

/**
 * Record the live version of every stored guide (`guides` is `studyGuides` of the tracker) and write
 * the files that changed. `reread` are the codes of the guides that the hub only reads differently
 * (`rereadVersion`). Returns `[{ code, kind, n }]` for the exams that changed.
 */
export function recordGuides({ dir, guides, today, reread = [] }) {
  const events = [];
  for (const guide of guides) {
    if (!guide?.code || !Array.isArray(guide.lines) || !guide.hash) continue;
    const before = readHistory(dir, guide.code);
    const { history, event } =
      reread.includes(guide.code) && before.versions.length
        ? rereadVersion(before, guide.lines)
        : recordVersion(before, guide.lines, today);
    if (!event) continue;
    writeHistory(dir, history);
    events.push({ code: guide.code, ...event });
  }
  return events;
}
