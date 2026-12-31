#!/usr/bin/env node
/**
 * Passed Dates (docs/monitors/passed-dates.md): sentences on the pages that still announce something for a day that
 * has passed.
 *
 *   node scripts/passed-dates.mjs [YYYY-MM-DD]
 *
 * "The course will be available on December 11, 2026", "replaces MB-330, which retires on February 1, 2027", "open
 * until January 12, 2027": true when they were written, wrong from the next day on, and nothing on the page changes by
 * itself. Every day this reads the sentences of the pages (src/content/docs) and keeps ONE issue with the ones whose
 * day is over: created with the first one, rewritten with a comment when the list changes, closed when it is empty.
 *
 * What decides is the word that stands nearest before the date in its sentence: one that looks ahead ("will",
 * "retires", "open until") or one that looks back ("retired", "since", "checked"). Not read: the generated course
 * pages (they follow the day by themselves), drafts, comments, the beta notes (estimates that the Beta Exam Monitor
 * looks after), voucher pages that are paused or have ended, and the last day of an offer (`voucherEnds`, which the
 * Voucher Review Monitor looks after).
 *
 * Nothing is written into the repository and nothing is fetched.
 *
 * Environment: CREATE_ISSUES=1 (without it the list is only printed), DRY_RUN=1 (the same, whatever CREATE_ISSUES
 * says), GH_TOKEN (`issues: write`), DOCS_DIR, ERROR_FILE, GITHUB_OUTPUT (`check_failed`), TODAY (also the argument, to
 * see what a later day will bring), GH_CLI_SCRIPT (tests only).
 */

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { writeOutput } from "./lib/actions.mjs";
import { makeGh } from "./lib/gh.mjs";
import { keepListIssue } from "./lib/list-issue.mjs";

export const ISSUE_TITLE = "Pages: sentences whose date has passed";
export const ISSUE_LABEL = "enhancement";
// fewer pages than this and the folder is not the site's
const MIN_PAGES = 100;
// how the timeline of a beta exam page starts (scripts/lib/beta-note.mjs)
const BETA_NOTE = "The beta period began on ";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
// "February 1, 2027" or "January 2027", and the end of a range: "between January 4, 2027 and January 18, 2027"
const DAY = `(?:${MONTHS.join("|")}) (?:\\d{1,2}, )?\\d{4}`;
const DATES = new RegExp(
  `\\b(${DAY})(?:\\s*(?:and|to|until|through|–|-)\\s*(${DAY}))?`,
  "g",
);

// The words before a date that decide. "will be released on" looks ahead and "was due on" looks back, so an auxiliary
// takes the word after it along.
const AHEAD =
  "(?:will|shall|would|must|can|to) be \\w+|will|shall|going to(?! be)|can|must|expects?|expected|planned|scheduled|due|upcoming|retires?|expires?|closes?|opens?|starts?|begins?|ends?|runs|launches|changes (?:on|in|from)|arrives|takes? effect|goes? live|(?:is|are|stays?|remains?) (?:open|available|valid|active)|(?:open|valid|available) (?:until|through)|eligible|on or before|last day(?: (?!was)\\w+){0,4} is";
const BACK =
  "(?:was|were|been|had) \\w+|was|were|had|been|did|could|ran|began|became|went|took|started|opened|closed|ended|launched|changed|expired|retired|renamed|moved|replaced|released|published|announced|updated|verified|checked|added|removed|approved|introduced|registered|since|as of|as per|counting from";
const NEAREST = new RegExp(`\\b(?:(${AHEAD})|(${BACK}))\\b`, "gi");
// "On February 1, 2027 the exam will retire.", "Until January 31, 2027 you can request a voucher."
const FROM = /^\W*(?:on|in|from|after|starting|effective)\W*$/i;
const UNTIL = /^\W*(?:until|through|before|by)\W*$/i;

/** The last day of "February 1, 2027" or of a month, as YYYY-MM-DD. */
export function lastDayOf(text) {
  const [, name, day, year] = /^(\w+) (?:(\d{1,2}), )?(\d{4})$/.exec(text);
  const month = MONTHS.indexOf(name) + 1;
  const last = day ?? new Date(Date.UTC(Number(year), month, 0)).getUTCDate();
  const pad = (n) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(last)}`;
}

/** Does the sentence look ahead to the date that stands between `before` and `after`? */
function looksAhead(before, after) {
  const nearest = [...before.matchAll(NEAREST)].at(-1);
  if (nearest) return Boolean(nearest[1]);
  return (
    (FROM.test(before) && /\bwill\b/i.test(after)) ||
    (UNTIL.test(before) && /\b(?:will|can|must)\b/i.test(after))
  );
}

/** The text a reader sees, by paragraph: no comments, no markup, a link as its label, no beta note. */
function paragraphs(source) {
  return source
    .replace(/\{\/\*[\s\S]*?\*\/\}|<!--[\s\S]*?-->/g, "")
    .replace(/\[([^\]]*)\]\([^)\s]*(?:\s[^)]*)?\)/g, "$1")
    .replace(/<\/?[a-z][a-z0-9]*(?:\s[^>]*)?>/g, " ")
    .replace(/\*\*|__|[*`]/g, "")
    .replace(/^:::\w*/gm, "\n")
    .replace(/\n[ \t]*(?=[A-Za-z(])/g, " ") // a paragraph that is written over several lines
    .split(/\n|\s\|\s|"(?=\s|$|\/>)|\b[a-zA-Z]+="/)
    .map((text) => text.replace(/\s+/g, " ").replace(/^ ?- /, "").trim())
    .filter((text) => text && !text.startsWith(BETA_NOTE));
}

/** The sentences of a page that look ahead to a day before `today`: [{ sentence, date }], in the page's order. */
export function passedSentences(source, today) {
  const found = [];
  for (const paragraph of paragraphs(source)) {
    for (const sentence of paragraph.split(/(?<=[.!?])\s+/)) {
      for (const match of sentence.matchAll(DATES)) {
        const date = lastDayOf(match[2] ?? match[1]);
        const after = sentence.slice(match.index + match[0].length);
        if (date >= today || !looksAhead(sentence.slice(0, match.index), after))
          continue;
        found.push({ sentence, date });
        break;
      }
    }
  }
  return found;
}

/** The sentences of one page that count: none of a draft, a generated course or an offer that is only a record. */
function sentencesOf(path, source, today) {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1] ?? "";
  if (/^draft:\s*true\s*$/m.test(front) || path.startsWith("courses/"))
    return [];
  if (path.startsWith("vouchers/") && !/^voucherCategory:/m.test(front))
    return [];
  const lastDay = /^voucherEnds:\s*"?(\d{4}-\d{2}-\d{2})/m.exec(front)?.[1];
  return passedSentences(source, today).filter(({ date }) => date !== lastDay);
}

/** All pages: { pages, passed: [{ page, sentence, date }] }, by page. */
export function readPages(dir, today) {
  const files = readdirSync(dir, { recursive: true })
    .map((name) => String(name).replaceAll("\\", "/"))
    .filter((name) => name.endsWith(".mdx"))
    .sort();
  const passed = files.flatMap((page) =>
    sentencesOf(page, readFileSync(join(dir, page), "utf8"), today).map(
      (found) => ({ page, ...found }),
    ),
  );
  return { pages: files.length, passed };
}

/** Text of a page in a table cell: no markup, no mention, no new cell. */
const cell = (text) =>
  text.replace(/[\\|[\]<>`*_@#]/g, (c) => `&#${c.charCodeAt(0)};`);
const shown = (text) => (text.length > 300 ? `${text.slice(0, 299)}…` : text);

export const reportOf = (passed) =>
  passed.length
    ? [
        `${passed.length === 1 ? "A sentence" : `${passed.length} sentences`} on the site still ${passed.length === 1 ? "announces" : "announce"} something for a day that has passed.`,
        "",
        "| Page | Day | Sentence |",
        "| --- | --- | --- |",
        ...passed.map(
          ({ page, date, sentence }) =>
            `| [${cell(page)}](https://github.com/mscerts/hub/blob/main/src/content/docs/${page}) | ${date} | ${cell(shown(sentence))} |`,
        ),
        "",
        "Open what the sentence is about and see what became of it: a course that was announced is there now or late, a retirement date can have moved. Then say it as it is today (`which retired on February 1, 2027`), or take the sentence out when nobody needs it any more.",
        "",
        "The check runs every day and closes this issue when no such sentence is left ([runbook](https://github.com/mscerts/hub/blob/main/docs/monitors/passed-dates.md)).",
        "",
      ].join("\n")
    : "";

export async function main(env = process.env, deps = {}) {
  const { log = console.log, args = [] } = deps;
  const output = (failed) =>
    env.GITHUB_OUTPUT &&
    writeOutput(env.GITHUB_OUTPUT, { check_failed: String(failed) });
  try {
    const today = args[0] || env.TODAY || new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today))
      throw new Error(`"${today}" is not a day (YYYY-MM-DD)`);
    const { pages, passed } = readPages(
      env.DOCS_DIR || join("src", "content", "docs"),
      today,
    );
    const least = Number(env.MIN_PAGES ?? MIN_PAGES);
    if (pages < least)
      throw new Error(`found ${pages} pages, expected at least ${least}`);
    log(
      `${pages} pages, ${passed.length} ${passed.length === 1 ? "sentence" : "sentences"} whose day was before ${today}.`,
    );
    for (const { page, date, sentence } of passed)
      log(`  ${page} | ${date} | ${sentence}`);
    if (env.CREATE_ISSUES === "1" && env.DRY_RUN !== "1") {
      const gh = deps.gh ?? makeGh({ ghCliScript: env.GH_CLI_SCRIPT });
      const done = keepListIssue({
        gh,
        title: ISSUE_TITLE,
        label: ISSUE_LABEL,
        body: reportOf(passed),
        changed: `The list changed on ${today}: it has ${passed.length} ${passed.length === 1 ? "sentence" : "sentences"} now.`,
        empty: `No page announces something for a day that has passed (checked on ${today}).`,
        today,
      });
      log(`Issue: ${done}.`);
    }
    output(false);
    return 0;
  } catch (error) {
    const message = `The daily check for sentences whose date has passed stopped: ${error.message}`;
    log(message);
    if (env.ERROR_FILE) writeFileSync(env.ERROR_FILE, `${message}\n`);
    output(true);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main(process.env, { args: process.argv.slice(2) });
