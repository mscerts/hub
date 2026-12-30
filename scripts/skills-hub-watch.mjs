#!/usr/bin/env node
/**
 * Watches the Microsoft Skills Hub blog, the channel where Microsoft announces
 * new, renamed and retiring exams and certifications, beta windows and vouchers
 * weeks before the Microsoft Learn pages change. The hub's beta rule ("Beta Exam
 * Pages" in AGENTS.md) takes the beta start date, and the go-live month when
 * Microsoft names one, from exactly such an official announcement, and nothing
 * else watched it.
 *
 * Usage:
 *   node scripts/skills-hub-watch.mjs                      the blog
 *   SOURCE=discussions node scripts/skills-hub-watch.mjs   the blueprint surveys
 *
 * Source: the RSS feed of the blog board, the one the blog page itself links
 * (https://aka.ms/MTC/RSS-Board-Footer?board.id=skills-hub-blog redirects to it):
 *   https://techcommunity.microsoft.com/t5/s/gxcuf89792/rss/board?board.id=skills-hub-blog
 * It holds the 20 newest posts, each with its full text, no categories today.
 * Tech Community gives robots a stored copy of its feeds that can be hours old, up to
 * a day: posts about new beta exams were seen 17 to 19 hours late although the check
 * ran every 6 hours. The store goes by the whole address, so the script adds a
 * parameter that is new every hour (freshFeedUrl) and gets a copy made at that moment.
 *
 * Second source (SOURCE=discussions): the Skills Hub Discussions board, where
 * Microsoft posts its blueprint surveys ("Microsoft is considering a certification
 * for ...", "Microsoft is updating the credential for ..."), often the first public
 * sign of an exam. The board's own page links the feed
 * (https://aka.ms/MTC/RSS-Board-Footer?board.id=skills-hub-discussions redirects to it):
 *   https://techcommunity.microsoft.com/t5/s/gxcuf89792/rss/board?board.id=skills-hub-discussions
 * Most of the board is questions of its users. Only a post with both SURVEY_WORDS
 * is looked at; every other one is neither recorded nor reported. The rest works as
 * described below for the blog, with a tracker (skills-hub-surveys.json), an issue
 * and texts of its own (SOURCES). The workflow runs the script once per source, each
 * in its own job.
 *
 * What it does, once per run (the workflow runs every hour):
 *  1. Reads the feed (RSS 2.0, RSS 1.0 and Atom are understood) and compares the
 *     posts with the tracker src/data_files/skills-hub-posts.json. A post is
 *     identified by its numeric Tech Community id when the guid/link has one
 *     (`/ba-p/<id>`, `/blog/<board>/<slug>/<id>`; on the Discussions board
 *     `/m-p/<id>`, `/discussions/<board>/<slug>/<id>`), else by the guid or link, so
 *     an edited title or slug is never a new post. The feed's date is that of the
 *     last edit, so the page of a new relevant post is read once for the day it was
 *     published; an earlier day is kept as `published` and shown on the News page.
 *  2. A NEW post is relevant when RELEVANCE_RE matches its title, its summary
 *     (the first SUMMARY_CHARS characters of the text, which is the teaser: the
 *     feed's description is the whole article, and matching the whole article
 *     matched 19 of the 20 posts) or its categories. A second, much stricter
 *     pass reads the whole article for the few words that cannot be incidental
 *     (voucher, retire/retirement, "beta exam", an exam code like AB-650): two
 *     real AI Skills Fest posts announced free exam vouchers deep in the text
 *     under a title and a teaser about something else. Every new post is
 *     recorded with a `matched` flag; only the relevant ones are reported.
 *  3. ONE issue per run lists the new relevant posts (title, date, link, the
 *     exam codes in the post with the hub page and hub status of each, a short
 *     escaped excerpt, the dates the post states) and a checklist that points at
 *     AGENTS.md and docs/monitors/ (beta announcement, voucher, retirement, new exam).
 *     A post that names the code of a tracked beta exam (src/data_files/beta-exams.json,
 *     not flaggedGA) whose `announcement` is still "pending" or "unannounced" is the
 *     announcement that exam's beta note is waiting for: its entry in the issue starts
 *     with an ACTION line and the exact steps (record the post's URL as `announcement`,
 *     regenerate the note with scripts/beta-note.mjs, add the beta voucher page, re-run
 *     the tests). An exam whose announcement already is a URL, and a post that names no
 *     such exam, change nothing. A beta-exams.json that cannot be read is said so in the
 *     issue and never fails the run.
 *
 * Rules:
 *  - First run (no tracker or no posts in it, or FORCE_BASELINE=1): silent
 *    baseline. The newest BASELINE_SHOWN (5) relevant posts go into the job
 *    summary so the maintainers can see what was swallowed.
 *  - A fetch failure is never evidence: the tracker keeps its posts, the run
 *    warns, and a counter in the tracker (`problem`) counts the runs in a row
 *    without a usable feed, but at most one every FAILURE_COUNT_HOURS (6): the
 *    check runs every hour, and an outage of an hour or two must not look like
 *    one that lasts. An empty or malformed feed (HTTP 200 but not RSS/Atom
 *    or fewer than MIN_FEED_ITEMS usable items) and a gone feed (404/410) raise
 *    an `extraction failed` issue when the DEFINITE_FAILURE_RUNS-th (2) definite
 *    one in a row is counted; a feed that merely cannot be fetched (5xx, 429,
 *    timeouts, network errors) after FETCH_FAILURE_RUNS (8), about two days. The
 *    issue repeats every REMINDER_DAYS (7) while the problem lasts, and the
 *    workflow run is red meanwhile. A run that is not counted writes nothing, and
 *    the counter stops growing at its threshold, so an outage does not commit the
 *    tracker every hour. What the run tells the
 *    workflow: extraction_failed (raise the failure issue), feed_problem (end the
 *    run red) and feed_read (a usable feed was read and nothing failed: ONLY then
 *    does the workflow close the failure issue). A first or second bad read sets
 *    none of the three: it is no evidence of a problem and none of health, so it
 *    must not close an issue that the failsafe below or a corrupt tracker raised.
 *  - Failsafe: more than MAX_NEW_POSTS (10) new posts at once is the feed changing
 *    shape (another board, another id scheme), not news: nothing is written and
 *    a `bug` issue is raised. FORCE_BASELINE=1 (the workflow's force_baseline
 *    input) records them silently.
 *  - The CDN in front of the feed serves different snapshots within seconds of
 *    each other (verified live 2026-10-14), and a stale snapshot holds posts
 *    that already rolled out of a fresher snapshot's window of 20. Such an
 *    unseen post more than OLD_POST_DAYS (30) older than the newest known post
 *    is ignored (neither reported nor recorded, so the tracker stays byte-stable;
 *    the job summary says how many): a post that is really new is never older
 *    than the newest one.
 *  - The tracker is byte-stable: it is rewritten only when a new post appears or
 *    the `problem` counter changes; `lastSynced` moves only with new posts. It
 *    keeps the newest MAX_TRACKED_POSTS (200) posts.
 *  - Text from the feed is untrusted: it is stripped of HTML, cut to a short
 *    excerpt and escaped (no @mention, #123 or GH-123 reference, link, HTML, code
 *    span or table break), and the post link is only used when it is a
 *    microsoft.com / aka.ms URL.
 *
 * Env overrides (defaults shown):
 *   SOURCE              blog   or discussions, see above
 *   FEED_URL            the verified feed URL of the source
 *   POST_ORIGIN         (unset: the post's own address) where the page of a
 *                       post is read instead, for the tests
 *   TRACKER_FILE        src/data_files/skills-hub-posts.json
 *                       (discussions: src/data_files/skills-hub-surveys.json)
 *   DOCS_DIR            src/content/docs   (hub pages, voucher pages)
 *   EXAM_STATUS_FILE    src/data_files/exam-status.mjs
 *   LEARN_TRACKER_FILE  src/data_files/learn-exams.json
 *   BETA_EXAMS_FILE     src/data_files/beta-exams.json   (tracked beta exams, the state of their announcement)
 *   REPORT_FILE         <tmpdir>/skills-hub-report.md
 *                       (discussions: skills-hub-surveys-report.md)
 *   ERROR_FILE          <tmpdir>/skills-hub-error.md
 *                       (discussions: skills-hub-surveys-error.md)
 *   GITHUB_OUTPUT       <tmpdir>/github-output
 *   GITHUB_STEP_SUMMARY (unset: no job summary)
 *   FETCH_ATTEMPTS      3
 *   RETRY_BASE_MS       5000
 *   MAX_RETRY_AFTER_MS  60000
 *   FETCH_TIMEOUT_MS    30000
 *   MAX_FEED_BYTES      5242880
 *   MIN_FEED_ITEMS      5
 *   MAX_NEW_POSTS       10
 *   MAX_TRACKED_POSTS   200
 *   OLD_POST_DAYS       30     an unseen post this much older than the newest
 *                              known post is a stale-snapshot artefact (0: off)
 *   DEFINITE_FAILURE_RUNS 2
 *   FETCH_FAILURE_RUNS  8
 *   FAILURE_COUNT_HOURS 6      0 counts every run without a usable feed
 *   REMINDER_DAYS       7
 *   FORCE_BASELINE      1 records every new post silently
 *   TODAY               YYYY-MM-DD, for tests
 *   NOW                 an ISO time, for tests
 *
 * Writes GITHUB_OUTPUT keys: changes_found, baseline_updated, extraction_failed,
 * feed_problem, feed_read, issue_title, posts_new, posts_relevant.
 */

import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { isAbsolute, join, dirname, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import {
  appendStepSummary,
  warnLoud as warn,
  writeOutput,
} from "./lib/actions.mjs";
import { AREA_BY_PREFIX, UNCOVERED_CODES } from "./lib/areas.mjs";
import { announcementState } from "./lib/beta-note.mjs";
import { retryDelayMs } from "./lib/retry.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
export const FEED_URL =
  "https://techcommunity.microsoft.com/t5/s/gxcuf89792/rss/board?board.id=skills-hub-blog";
export const BLOG_URL =
  "https://techcommunity.microsoft.com/category/skills-hub/blog/skills-hub-blog";
export const SURVEY_FEED_URL =
  "https://techcommunity.microsoft.com/t5/s/gxcuf89792/rss/board?board.id=skills-hub-discussions";

/** The two feeds the watch reads (SOURCE), and what differs between them in the texts. */
export const SOURCES = {
  blog: {
    heading: "Skills Hub Watch",
    feed: "Skills Hub blog feed",
    place: "blog",
    feedUrl: FEED_URL,
    feedConstant: "FEED_URL",
    rssLink: "https://aka.ms/MTC/RSS-Board-Footer?board.id=skills-hub-blog",
    tracker: "src/data_files/skills-hub-posts.json",
    fileName: "skills-hub",
    forceInput: "force_baseline",
    issueTitle: ["Skills Hub post", "Skills Hub posts"],
  },
  discussions: {
    heading: "Skills Hub Watch (Discussions board)",
    feed: "Skills Hub Discussions board feed",
    place: "board",
    feedUrl: SURVEY_FEED_URL,
    feedConstant: "SURVEY_FEED_URL",
    rssLink:
      "https://aka.ms/MTC/RSS-Board-Footer?board.id=skills-hub-discussions",
    tracker: "src/data_files/skills-hub-surveys.json",
    fileName: "skills-hub-surveys",
    forceInput: "force_baseline_surveys",
    issueTitle: ["Blueprint survey", "Blueprint surveys"],
  },
};
const isSurveySource = (source) => source === SOURCES.discussions;

// THE relevance filter, in one place: a post is relevant when this matches its
// title, its summary or its categories. Plain substrings on purpose ("exam" also
// matches "example"): a post reported for nothing costs a glance, a missed
// announcement costs an outdated page. No `g` flag, so .test() has no state.
export const RELEVANCE_RE =
  /exam|certif|retir|beta|voucher|renew|roundup|credential|applied skill|practice assessment|badge|discount/i;

// The stricter pass over the WHOLE article, for what the title and the teaser
// can miss: a post about a skills festival that announces free exam vouchers in
// its fourth section (2026-06-16, "Free Microsoft Certification exam vouchers")
// or one that says a voucher comes with an eligible playlist (2026-06-02). The
// words are the ones that cannot be incidental in an article of this blog; the
// broad words (exam, certif, credential, badge, discount, renew) are left to the
// title and the teaser because they appear in almost every article (matching
// them anywhere matched 19 of the 20 posts). On the 20 live posts of 2026-10-14
// this pass adds exactly those 2 and no other. "term" is the name the checklist
// of the report uses.
export const BODY_RELEVANCE = [
  { term: "voucher", re: /voucher/i },
  { term: "retir", re: /\bretir(?:e|es|ed|ing|ement)\b/i },
  { term: "beta", re: /\bbeta exams?\b/i },
];
// An exam code in the article ("AB-650", also with a non-breaking hyphen).
const BODY_CODE_RE = /\b[A-Z]{2,3}[‐‑‒–−-]\d{3}\b/;

// A blueprint survey has both words, anywhere in the title or the text: the title
// of one of the five surveys of October to December 2026 has no "survey" ("Cybersecurity
// Architect blueprint opportunity"), and none of the 15 questions of users that were
// in the feed with them has "blueprint" (checked 2026-12-23).
export const SURVEY_WORDS = [/\bblueprint/i, /\bsurvey/i];

/** Whether a post of the Discussions board is one of Microsoft's blueprint surveys. */
export function isSurvey(post) {
  const text = [post.title, ...post.bodyBlocks].join("\n");
  return SURVEY_WORDS.every((word) => word.test(text));
}

/** The terms of the stricter pass that occur in the article text of a post. */
export function bodyTerms(post) {
  const text = (post.bodyBlocks ?? []).join("\n");
  const found = BODY_RELEVANCE.filter(({ re }) => re.test(text)).map(
    ({ term }) => term,
  );
  return { terms: found, code: BODY_CODE_RE.test(text) };
}

export const SUMMARY_CHARS = 600;
export const EXCERPT_CHARS = 300;
const BASELINE_SHOWN = 5;
const MAX_FEED_ITEMS = 500;
const MAX_TITLE_CHARS = 300;
const REPORT_MAX_CHARS = 60000;
const ISSUE_TITLE_MAX_CHARS = 200;
const MAX_DATED_STATEMENTS = 4;
const OLD_COPY_HOURS = 3;
const DATED_STATEMENT_MAX_CHARS = 300;
const PROBLEM_KINDS = ["feed", "gone", "fetch"];
const HUB_SITE = "https://msfthub.com";
const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
// Detail levels of the report, tried in turn until it fits into one issue
// (GitHub rejects bodies above 65,536 characters).
const REPORT_LEVELS = [
  { excerpt: EXCERPT_CHARS, dates: MAX_DATED_STATEMENTS, codes: 40 },
  { excerpt: 150, dates: 2, codes: 20 },
  { excerpt: 0, dates: 0, codes: 10 },
];

export class ExtractionError extends Error {}

function resolveFromRoot(path) {
  return isAbsolute(path) ? path : join(root, path);
}

export function loadConfig(env = process.env) {
  const num = (key, fallback) => {
    const raw = env[key];
    if (raw === undefined || raw === "") return fallback;
    const value = Number(raw);
    return Number.isFinite(value) ? value : fallback;
  };
  const now = Date.parse(env.NOW ?? "") || Date.now();
  const today = /^\d{4}-\d{2}-\d{2}$/.test(env.TODAY ?? "")
    ? env.TODAY
    : new Date(now).toISOString().slice(0, 10);
  const sourceName = env.SOURCE || "blog";
  if (!Object.hasOwn(SOURCES, sourceName)) {
    throw new Error(
      `SOURCE is "${sourceName}", expected one of: ${Object.keys(SOURCES).join(", ")}`,
    );
  }
  const source = SOURCES[sourceName];

  return {
    source,
    feedUrl: env.FEED_URL || source.feedUrl,
    postOrigin: env.POST_ORIGIN || "",
    trackerFile: resolveFromRoot(env.TRACKER_FILE ?? source.tracker),
    docsDir: resolveFromRoot(env.DOCS_DIR ?? "src/content/docs"),
    examStatusFile: resolveFromRoot(
      env.EXAM_STATUS_FILE ?? "src/data_files/exam-status.mjs",
    ),
    learnTrackerFile: resolveFromRoot(
      env.LEARN_TRACKER_FILE ?? "src/data_files/learn-exams.json",
    ),
    betaExamsFile: resolveFromRoot(
      env.BETA_EXAMS_FILE || "src/data_files/beta-exams.json",
    ),
    reportFile:
      env.REPORT_FILE ?? join(tmpdir(), `${source.fileName}-report.md`),
    errorFile: env.ERROR_FILE ?? join(tmpdir(), `${source.fileName}-error.md`),
    githubOutput: env.GITHUB_OUTPUT ?? join(tmpdir(), "github-output"),
    stepSummary: env.GITHUB_STEP_SUMMARY || "",
    fetchAttempts: num("FETCH_ATTEMPTS", 3),
    retryBaseMs: num("RETRY_BASE_MS", 5000),
    maxRetryAfterMs: num("MAX_RETRY_AFTER_MS", 60000),
    timeoutMs: num("FETCH_TIMEOUT_MS", 30000),
    maxFeedBytes: num("MAX_FEED_BYTES", 5 * 1024 * 1024),
    minFeedItems: num("MIN_FEED_ITEMS", 5),
    maxNewPosts: num("MAX_NEW_POSTS", 10),
    maxTrackedPosts: num("MAX_TRACKED_POSTS", 200),
    oldPostDays: num("OLD_POST_DAYS", 30),
    definiteRuns: num("DEFINITE_FAILURE_RUNS", 2),
    fetchRuns: num("FETCH_FAILURE_RUNS", 8),
    countHours: num("FAILURE_COUNT_HOURS", 6),
    reminderDays: num("REMINDER_DAYS", 7),
    forceBaseline: ["1", "true", "yes"].includes(
      String(env.FORCE_BASELINE ?? "").toLowerCase(),
    ),
    today,
    now,
  };
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * A problem that does not fail the run but must not go unnoticed: on stderr and,
 * on a GitHub runner, as a workflow annotation shown on the run summary page.
 */
const warnLoud = (message) => warn(message, { title: "Skills Hub Watch" });

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  bull: "•",
  middot: "·",
  copy: "©",
  reg: "®",
  trade: "™",
  times: "×",
  laquo: "«",
  raquo: "»",
};

function safeCodePoint(code) {
  try {
    return String.fromCodePoint(code);
  } catch {
    return "";
  }
}

/** One pass, so "&amp;lt;" becomes "&lt;" and never "<". */
export function decodeEntities(str) {
  return String(str).replace(
    /&(?:#(\d+)|#x([0-9a-f]+)|([a-z][a-z0-9]*));/gi,
    (whole, dec, hex, name) => {
      if (dec !== undefined) return safeCodePoint(Number(dec));
      if (hex !== undefined) return safeCodePoint(parseInt(hex, 16));
      // hasOwn: "&constructor;" must stay text, not become Object's constructor.
      const key = name.toLowerCase();
      return Object.hasOwn(ENTITIES, key) ? ENTITIES[key] : whole;
    },
  );
}

const collapse = (text) =>
  String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();

// Plain code-point order, independent of the runner's locale.
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const clip = (text, max) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** One line of visible text: no control or invisible characters, one space. */
function cleanLine(text) {
  return collapse(
    String(text ?? "")
      .normalize("NFC")
      .replace(/[   ]/g, " ")
      .replace(/[­​-‏⁠﻿]/g, "")
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " "),
  );
}

function daysBetween(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

// ---------------------------------------------------------------------------
// HTML -> text
// ---------------------------------------------------------------------------
const BLOCK_TAG_RE =
  /<\/?(?:p|div|ul|ol|li|h[1-6]|table|thead|tbody|tfoot|tr|td|th|blockquote|section|article|figure|figcaption|pre|br|hr|dl|dt|dd|header|footer|aside|nav|details|summary|caption)\b[^>]*>/gi;

/** An HTML fragment as text blocks: one string per block, tags and entities gone. */
export function htmlToBlocks(html) {
  const text = decodeEntities(
    String(html ?? "")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(
        /<(script|style|svg|noscript|template)\b[\s\S]*?<\/\1\s*>/gi,
        " ",
      )
      .replace(BLOCK_TAG_RE, "\n")
      .replace(/<[^>]*>/g, ""),
  );
  return text.split("\n").map(cleanLine).filter(Boolean);
}

export const htmlToText = (html) => htmlToBlocks(html).join(" ");

// ---------------------------------------------------------------------------
// Feed parsing (RSS 2.0, RSS 1.0, Atom)
// ---------------------------------------------------------------------------
const tagCache = new Map();
/** Matches <name ...>inner</name> (not a self-closing tag); inner is group 1. */
function tagRe(name) {
  if (!tagCache.has(name)) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    tagCache.set(
      name,
      new RegExp(
        `<${escaped}(?:\\s[^>]*)?(?<!/)>([\\s\\S]*?)</${escaped}\\s*>`,
        "i",
      ),
    );
  }
  return tagCache.get(name);
}

function extractCdata(xml) {
  const sections = [];
  const text = xml.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, data) => {
    sections.push(data);
    return `\u0000${sections.length - 1}\u0000`;
  });
  return { text, sections };
}

/** Element text: entities decoded, CDATA sections kept raw. */
function unwrap(inner, sections) {
  return inner
    .split(/\u0000(\d+)\u0000/)
    .map((part, index) =>
      index % 2 === 1 ? (sections[Number(part)] ?? "") : decodeEntities(part),
    )
    .join("");
}

function parseAttrs(source) {
  const attrs = {};
  for (const m of String(source).matchAll(
    /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
  )) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? "");
  }
  return attrs;
}

export function parseDate(value) {
  const text = collapse(value);
  if (!text) return null;
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) return null;
  const year = new Date(ms).getUTCFullYear();
  if (year < 2000 || year > 2100) return null;
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** The http(s) URL in a string, or "". Anything else is never kept or linked. */
export function httpUrl(value) {
  const text = collapse(value);
  if (!/^https?:\/\/\S+$/i.test(text)) return "";
  try {
    new URL(text);
    return text;
  } catch {
    return "";
  }
}

/**
 * Raw items of a document: { ok: true, items, format } or { ok: false, reason }.
 * Lenient on purpose (regular expressions, no entity expansion beyond the fixed
 * table), strict about what the document is: only an RSS or Atom root counts.
 */
export function parseFeed(xml) {
  const source = String(xml ?? "")
    .replace(/^﻿/, "")
    .replace(/\u0000/g, "");
  if (!source.trim()) return { ok: false, reason: "the response is empty" };

  const { text, sections } = extractCdata(source);
  const prolog = text
    .replace(/<\?[\s\S]*?\?>/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?\s*>/gi, " ");
  const root = prolog.match(/<([A-Za-z_][\w:.-]*)/)?.[1]?.toLowerCase();
  if (!root) return { ok: false, reason: "the response is not XML" };
  const format =
    root === "rss" || root === "rdf:rdf"
      ? "rss"
      : root === "feed"
        ? "atom"
        : null;
  if (!format) {
    return {
      ok: false,
      reason: `the document is <${root.slice(0, 30)}>, not an RSS or Atom feed`,
    };
  }

  const itemRe =
    format === "atom"
      ? /<entry(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/entry\s*>/gi
      : /<item(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/item\s*>/gi;
  const items = [];
  for (const match of prolog.matchAll(itemRe)) {
    if (items.length >= MAX_FEED_ITEMS) break;
    items.push(parseItem(match[1], sections, format));
  }
  // What stands before the first post: the feed's own date is the moment Tech
  // Community made this copy of it.
  const [head] = prolog.split(/<(?:item|entry)[\s>]/i, 1);
  const made = head.match(tagRe(format === "atom" ? "updated" : "pubDate"));
  const madeAt = made ? parseDate(unwrap(made[1], sections)) : null;
  return { ok: true, format, items, madeAt };
}

function parseItem(block, sections, format) {
  const element = (name) => {
    const m = block.match(tagRe(name));
    return m ? unwrap(m[1], sections) : "";
  };
  const all = (name) =>
    [...block.matchAll(new RegExp(tagRe(name).source, "gi"))].map((m) =>
      collapse(unwrap(m[1], sections)),
    );

  if (format === "atom") {
    let link = "";
    for (const m of block.matchAll(/<link\b([^>]*?)\/?>/gi)) {
      const attrs = parseAttrs(m[1]);
      if (!attrs.href) continue;
      if (!attrs.rel || attrs.rel === "alternate") {
        link = attrs.href;
        break;
      }
      link ||= attrs.href;
    }
    return {
      title: element("title"),
      link,
      guid: element("id"),
      date: element("published") || element("updated"),
      summaryHtml: element("summary"),
      bodyHtml: element("content"),
      categories: [
        ...[...block.matchAll(/<category\b([^>]*?)\/?>/gi)].map((m) => {
          const attrs = parseAttrs(m[1]);
          return collapse(attrs.label || attrs.term || "");
        }),
      ].filter(Boolean),
    };
  }

  return {
    title: element("title"),
    link: element("link"),
    guid: element("guid"),
    date: element("pubDate") || element("dc:date"),
    summaryHtml: element("description"),
    bodyHtml: element("content:encoded"),
    categories: [...all("category"), ...all("dc:subject")].filter(Boolean),
  };
}

// ---------------------------------------------------------------------------
// Posts
// ---------------------------------------------------------------------------
const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);

/**
 * A name for an issue title: one line, no HTML, no @mention, #123 or GH-123
 * cross-reference.
 */
export function plain(text) {
  return collapse(
    cleanLine(text)
      .replace(/[<>`]/g, " ")
      .replace(/@(?=\w)/g, "@" + ZERO_WIDTH_SPACE)
      .replace(/#(?=\d)/g, "#" + ZERO_WIDTH_SPACE)
      .replace(/\bGH-(?=\d)/g, "GH-" + ZERO_WIDTH_SPACE),
  );
}

/**
 * Text from a post for Markdown (headings, table cells, a quote): everything
 * plain() does, plus no link (also a bare URL), no code span or table break, and
 * no emphasis or heading syntax.
 */
export function safeText(text) {
  return plain(
    cleanLine(text)
      .replace(/https?:\/\/\S+/gi, "(link)")
      .replace(/[[\]|]/g, " ")
      .replace(/([\\*_~])/g, "\\$1"),
  );
}

const cell = (text) => safeText(text) || "—";

// A configured URL (not feed text) as an inline code span.
const codeSpan = (text) => `\`${String(text).replace(/[`\r\n]+/g, " ")}\``;

/** Cuts at a word boundary, with an ellipsis when it cut. */
function excerptOf(text, max) {
  const flat = collapse(text);
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

/**
 * The identity of a post. Tech Community posts keep their numeric id when the
 * title (and so the slug of the URL) is edited, so that id wins; any other
 * guid or link is compared as a lowercased URL or string without fragment and
 * trailing slash.
 */
export function postKey(...candidates) {
  for (const candidate of candidates) {
    const value = String(candidate ?? "");
    const id =
      value.match(/\/(?:ba|bc|td|m)-p\/(\d{4,})(?:[/?#]|$)/i) ??
      value.match(
        /\/(?:blog|discussions)\/[^/?#]+\/[^/?#]+\/(\d{4,})(?:[/?#]|$)/i,
      );
    if (id) return `tc:${id[1]}`;
  }
  for (const candidate of candidates) {
    const value = collapse(candidate).toLowerCase();
    if (value) return value.replace(/#.*$/, "").replace(/\/+$/, "");
  }
  return "";
}

/** The broad filter on the title, the teaser and the categories of a post. */
export function matchesBroadFilter({ title, summary, categories }) {
  return RELEVANCE_RE.test(
    [title, summary, ...(categories ?? [])].filter(Boolean).join("\n"),
  );
}

/**
 * The relevance filter on a post: the broad words in the title, the teaser or
 * the categories, or (with `bodyBlocks`) one of the stricter words anywhere in
 * the article.
 */
export function isRelevant(post) {
  if (matchesBroadFilter(post)) return true;
  const body = bodyTerms(post);
  return body.terms.length > 0 || body.code;
}

/**
 * The terms that made a post relevant, for the report: `broadTerms` are the
 * alternatives of RELEVANCE_RE that occur in the title, the teaser or the
 * categories, `articleOnly` the stricter words only the article text has,
 * `terms` both (what the checklist reads) and `code` says the article names an
 * exam code.
 */
export function matchedDetails(post) {
  const text = [post.title, post.summary, ...(post.categories ?? [])].join(
    "\n",
  );
  const broadTerms = RELEVANCE_RE.source
    .split("|")
    .filter((term) => new RegExp(term, "i").test(text));
  const body = bodyTerms(post);
  const articleOnly = body.terms.filter((term) => !broadTerms.includes(term));
  return {
    terms: [...broadTerms, ...articleOnly],
    broadTerms,
    articleOnly,
    code: body.code,
  };
}

/** The alternatives of the filter that occur, for the report and its checklist. */
export function matchedTerms(post) {
  return matchedDetails(post).terms;
}

/**
 * A raw feed item as a post, or null when it has no title or no id. Not stored
 * as is: the tracker keeps only { id, link, title, pubDate, published, matched }.
 */
export function toPost(raw) {
  // Stored as text; every place that shows it escapes it first (plain/safeText).
  const title = clip(htmlToText(raw.title), MAX_TITLE_CHARS);
  const link = httpUrl(raw.link);
  const guid = collapse(raw.guid);
  const id = guid || link;
  if (!title || !id) return null;

  const summaryBlocks = htmlToBlocks(raw.summaryHtml || raw.bodyHtml);
  const bodyBlocks = htmlToBlocks(raw.bodyHtml || raw.summaryHtml);
  const post = {
    id,
    link,
    key: postKey(guid, link),
    title,
    pubDate: parseDate(raw.date),
    summary: clip(summaryBlocks.join(" "), SUMMARY_CHARS),
    bodyBlocks,
    categories: raw.categories.map(cleanLine).filter(Boolean),
  };
  post.matched = isRelevant(post);
  return post;
}

/** All usable posts of a parsed feed, de-duplicated by key, in feed order. */
export function feedPosts(parsed) {
  const seen = new Set();
  const posts = [];
  let skipped = 0;
  for (const raw of parsed.items) {
    const post = toPost(raw);
    if (!post) {
      skipped++;
      continue;
    }
    if (seen.has(post.key)) continue;
    seen.add(post.key);
    posts.push(post);
  }
  return { posts, skipped };
}

// Exam codes: two or three capital letters, a hyphen, three digits ("AB-650",
// "GH-600"). "AZ-800T00" (a course) is not a code, "COVID-19" neither. The
// posts often write the hyphen as a non-breaking one (U+2011, "AB‑250"), so
// the other hyphen-like characters between the letters and the digits count as
// a hyphen.
export function extractExamCodes(text) {
  const codes = new Set();
  const normalized = String(text ?? "").replace(
    /\b([A-Z]{2,3})[‐‑‒–−](?=\d{3}\b)/g,
    "$1-",
  );
  for (const m of normalized.matchAll(/\b[A-Z]{2,3}-\d{3}\b/g)) {
    codes.add(m[0]);
  }
  return [...codes].sort(byCodePoint);
}

const MONTH =
  "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
// "October 16, 2026", "October 2026", "October 16", "16 October 2026". Month
// names are matched with their capital: "may" is a verb.
const DATE_RE = new RegExp(
  `\\b${MONTH}\\s+(?:\\d{1,2}(?:st|nd|rd|th)?(?:\\s*[–-]\\s*\\d{1,2})?,?\\s+)?\\d{4}\\b|` +
    `\\b${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b|\\b\\d{1,2}\\s+${MONTH}(?:\\s+\\d{4})?\\b`,
);
const DATE_CONTEXT_RE =
  /\b(?:beta|exam|retire|retires|retirement|voucher|discount|available|availability|schedule|scheduling|register|registration|deadline|expire|expires|until|through|launch|renew|renewal|live|begin|begins|start|starts|ends?)\b/i;
const STRONG_DATE_RE =
  /\b(?:beta|voucher|discount|retire|retires|retirement|register|registration|schedule|scheduling|deadline|goes live|general availability|generally available)\b/i;

const SENTENCE_BREAK_RE = /(?<=[.!?])\s+(?=[A-Z0-9"“(])/;

/**
 * Sentences of a post that state a date and talk about an exam, a beta, a
 * voucher, a retirement or an availability, verbatim and de-duplicated, the
 * ones that mention a beta, voucher, retirement or registration first. They are
 * only a pointer for the maintainer: the post decides, and a date here is not
 * a verified beta start date.
 */
export function datedStatements(
  blocks,
  { max = MAX_DATED_STATEMENTS, maxChars = DATED_STATEMENT_MAX_CHARS } = {},
) {
  const candidates = [];
  const seen = new Set();
  for (const block of blocks) {
    for (const sentence of block.split(SENTENCE_BREAK_RE)) {
      const text = sentence.trim();
      if (text.length < 12 || !DATE_RE.test(text)) continue;
      if (!DATE_CONTEXT_RE.test(text)) continue;
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ text, strong: STRONG_DATE_RE.test(text) });
      if (candidates.length >= 60) break;
    }
  }
  return [
    ...candidates.filter((c) => c.strong),
    ...candidates.filter((c) => !c.strong),
  ]
    .slice(0, max)
    .map((c) => clip(c.text, maxChars));
}

// ---------------------------------------------------------------------------
// Tracker
// ---------------------------------------------------------------------------
const isIsoDate = (value) =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

export const emptyTracker = () => ({
  lastSynced: null,
  problem: null,
  posts: [],
});

/** Newest first; undated posts last; ties by id so the order is deterministic. */
export function sortPosts(posts) {
  return [...posts].sort((a, b) => {
    const left = a.pubDate ?? "";
    const right = b.pubDate ?? "";
    if (left !== right) return left < right ? 1 : -1;
    return byCodePoint(a.id, b.id);
  });
}

export function normalizeTracker(parsed) {
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.posts)) {
    throw new ExtractionError("missing posts array");
  }
  const seen = new Set();
  const posts = parsed.posts.map((post, index) => {
    const where = `post #${index + 1}`;
    if (!post || typeof post !== "object") {
      throw new ExtractionError(`${where} is not an object`);
    }
    if (typeof post.id !== "string" || !post.id) {
      throw new ExtractionError(`${where} has no id`);
    }
    if (typeof post.title !== "string") {
      throw new ExtractionError(`${where} has no title`);
    }
    if (typeof post.matched !== "boolean") {
      throw new ExtractionError(`${where} has no matched flag`);
    }
    if (
      post.pubDate !== null &&
      post.pubDate !== undefined &&
      typeof post.pubDate !== "string"
    ) {
      throw new ExtractionError(`${where} has a malformed pubDate`);
    }
    const key = postKey(post.id, post.link);
    if (seen.has(key)) {
      throw new ExtractionError(`${where} repeats the post ${post.id}`);
    }
    seen.add(key);
    return {
      id: post.id,
      title: post.title,
      ...(typeof post.link === "string" && post.link
        ? { link: post.link }
        : {}),
      pubDate: post.pubDate ?? null,
      ...(isIsoDate(post.published) ? { published: post.published } : {}),
      matched: post.matched,
    };
  });

  let problem = null;
  if (parsed.problem !== null && parsed.problem !== undefined) {
    const p = parsed.problem;
    if (
      typeof p !== "object" ||
      !PROBLEM_KINDS.includes(p.kind) ||
      !Number.isInteger(p.runs) ||
      p.runs < 1 ||
      !Number.isInteger(p.definite) ||
      p.definite < 0 ||
      !isIsoDate(p.since) ||
      (p.countedAt !== undefined &&
        (typeof p.countedAt !== "string" || !parseDate(p.countedAt))) ||
      (p.reportedAt !== undefined && !isIsoDate(p.reportedAt))
    ) {
      throw new ExtractionError("malformed problem record");
    }
    problem = {
      kind: p.kind,
      runs: p.runs,
      definite: p.definite,
      since: p.since,
      ...(p.countedAt ? { countedAt: p.countedAt } : {}),
      ...(p.reportedAt ? { reportedAt: p.reportedAt } : {}),
    };
  }

  return {
    lastSynced: isIsoDate(parsed.lastSynced) ? parsed.lastSynced : null,
    problem,
    posts: sortPosts(posts),
  };
}

/** The tracker file content: fixed key order, one JSON line per post. */
export function trackerContent(tracker) {
  const post = (p) =>
    JSON.stringify({
      id: p.id,
      title: p.title,
      ...(p.link ? { link: p.link } : {}),
      pubDate: p.pubDate ?? null,
      ...(p.published ? { published: p.published } : {}),
      matched: p.matched,
    });
  const problem = tracker.problem
    ? JSON.stringify({
        kind: tracker.problem.kind,
        runs: tracker.problem.runs,
        definite: tracker.problem.definite,
        since: tracker.problem.since,
        ...(tracker.problem.countedAt
          ? { countedAt: tracker.problem.countedAt }
          : {}),
        ...(tracker.problem.reportedAt
          ? { reportedAt: tracker.problem.reportedAt }
          : {}),
      })
    : "null";
  const posts = tracker.posts.length
    ? `[\n${tracker.posts.map((p) => `    ${post(p)}`).join(",\n")}\n  ]`
    : "[]";
  return (
    `{\n  "lastSynced": ${JSON.stringify(tracker.lastSynced ?? null)},\n` +
    `  "problem": ${problem},\n  "posts": ${posts}\n}\n`
  );
}

function loadTracker(cfg) {
  // A tracker that was never written is the first run.
  if (!existsSync(cfg.trackerFile)) return emptyTracker();
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(cfg.trackerFile, "utf8"));
  } catch {
    throw new ExtractionError(
      `Corrupt tracker file at ${relative(root, cfg.trackerFile)} (invalid JSON).`,
    );
  }
  try {
    return normalizeTracker(parsed);
  } catch (error) {
    if (!(error instanceof ExtractionError)) throw error;
    throw new ExtractionError(
      `Corrupt tracker file at ${relative(root, cfg.trackerFile)} (${error.message}).`,
    );
  }
}

// ---------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------
const toRecord = (post) => ({
  id: post.id,
  title: post.title,
  ...(post.link && post.link !== post.id ? { link: post.link } : {}),
  pubDate: post.pubDate,
  matched: post.matched,
});

/**
 * Applies a good read of the feed (posts in feed order) to the tracker. Returns
 * { baseline, fresh, news, older, relevant, changed, tracker }; pure, the tracker
 * passed in is not modified. A good read also ends a `problem`.
 *
 * `fresh` are the posts the tracker does not know. Microsoft's CDN serves
 * different snapshots of the feed within seconds of each other (checked
 * 2026-10-14: three snapshots, channel dates 12 Oct 12:00, 13 Oct 09:03 and
 * 13 Oct 15:06, one request after the other), and the feed holds the 20 posts
 * created last, ordered by creation while pubDate is the last publish time (the
 * 20th item is newer by pubDate than the 17th). A snapshot older than the one a
 * tracker was baselined from therefore contains posts that rolled out of the
 * newer window, and the tracker never saw them: on the first live test a
 * 2 June post turned up as "new" on the third run. A post that is not in the
 * tracker and is more than oldPostDays older than the newest post known (the
 * tracker's or this feed's) is such a post, not news, and is `older`: it is
 * neither reported nor recorded (recording it would commit the tracker for
 * nothing every time a stale snapshot shows up) and not counted by the
 * failsafe. A brand-new post is never older than the newest one. `news` are the
 * fresh posts that are not `older`: the ones that are recorded.
 *
 * Throws ExtractionError for more than maxNewPosts new posts at once, unless the
 * run is a baseline.
 */
export function applyFeed(tracker, posts, cfg) {
  const known = new Set(tracker.posts.map((p) => postKey(p.id, p.link)));
  const baseline = tracker.posts.length === 0 || cfg.forceBaseline;
  const fresh = posts.filter((post) => !known.has(post.key));

  const newest = [...tracker.posts, ...posts]
    .map((post) => post.pubDate)
    .filter(Boolean)
    .sort()
    .at(-1);
  const cutoff =
    newest && cfg.oldPostDays > 0
      ? new Date(Date.parse(newest) - cfg.oldPostDays * 86_400_000)
          .toISOString()
          .replace(/\.\d{3}Z$/, "Z")
      : null;
  const older =
    baseline || cutoff === null
      ? []
      : fresh.filter((post) => post.pubDate && post.pubDate < cutoff);
  const news = fresh.filter((post) => !older.includes(post));

  if (!baseline && news.length > cfg.maxNewPosts) {
    throw new ExtractionError(
      `${news.length} of the ${posts.length} posts in the feed are new at once (limit ${cfg.maxNewPosts}), ` +
        `so the feed probably changed shape (another board, another id scheme) instead of the ${cfg.source.place} publishing ` +
        "that many posts between two runs. Nothing was written. If the posts are real, run the workflow with " +
        `${cfg.source.forceInput} ticked: every post is then recorded silently, so read the latest posts of the ${cfg.source.place} yourself.\n\n` +
        "The new posts:\n\n```text\n" +
        news
          .slice(0, 12)
          .map((post) => `- ${clip(post.title, 140).replace(/`{3,}/g, "'''")}`)
          .join("\n") +
        "\n```",
    );
  }

  const changed = news.length > 0;
  const merged = changed
    ? sortPosts([...tracker.posts, ...news.map(toRecord)]).slice(
        0,
        cfg.maxTrackedPosts,
      )
    : tracker.posts;
  return {
    baseline,
    fresh,
    news,
    older,
    relevant: baseline ? [] : news.filter((post) => post.matched),
    changed,
    tracker: {
      lastSynced: changed ? cfg.today : tracker.lastSynced,
      problem: null,
      posts: merged,
    },
  };
}

/**
 * Applies a run without a usable feed to the tracker's `problem` counter.
 * `definite` is true for an answer that says the feed is wrong (HTTP 200 but not
 * a feed, 404, 410); a transient failure (5xx, 429, timeout, network) is never
 * evidence and only counts toward the longer threshold. Returns { tracker,
 * established, alert }: established when the problem has lasted long enough to
 * be an alert, alert when an issue is due now (the first time, then every
 * reminderDays). Pure.
 *
 * The check runs every hour, so a bad run less than countHours after the one that
 * was counted last (`countedAt`) changes nothing: the thresholds stay a matter of
 * half a day and of two days, and a passing fault does not become an alert.
 *
 * Once a problem is established the record is frozen: a further bad run changes
 * nothing, so an outage that lasts days does not commit the tracker again and
 * again (only `reportedAt` moves, once a week). Frozen means: the feed itself
 * said it is wrong (`definite` reached its threshold), or it could not be read
 * for fetchRuns runs and this run is a transient failure again. A transient
 * failure is no news either way, so it neither ends nor deepens a problem the
 * feed established. A definite answer after a streak of transient failures
 * still counts, because it names the kind of the problem.
 */
export function applyProblem(tracker, { kind, definite }, cfg) {
  const previous = tracker.problem;
  const wasDefinite = (previous?.definite ?? 0) >= cfg.definiteRuns;
  const wasEstablished = wasDefinite || (previous?.runs ?? 0) >= cfg.fetchRuns;
  const frozen = wasDefinite || (wasEstablished && !definite);
  const sinceCounted = cfg.now - Date.parse(previous?.countedAt ?? "");
  if (!frozen && sinceCounted < cfg.countHours * 3_600_000)
    return { established: wasEstablished, alert: false, tracker };

  const runs = frozen
    ? previous.runs
    : Math.min((previous?.runs ?? 0) + 1, cfg.fetchRuns);
  const definiteRuns = frozen
    ? previous.definite
    : definite
      ? Math.min((previous?.definite ?? 0) + 1, cfg.definiteRuns)
      : 0;
  const recordKind = frozen && !definite ? previous.kind : kind;
  const established =
    frozen || definiteRuns >= cfg.definiteRuns || runs >= cfg.fetchRuns;
  const countedAt = frozen
    ? previous.countedAt
    : cfg.countHours > 0
      ? new Date(cfg.now).toISOString().replace(/\.\d{3}Z$/, "Z")
      : undefined;
  const reportedAt = previous?.reportedAt;
  const alert =
    established &&
    (!reportedAt || daysBetween(reportedAt, cfg.today) >= cfg.reminderDays);
  return {
    established,
    alert,
    tracker: {
      ...tracker,
      problem: {
        kind: recordKind,
        runs,
        definite: definiteRuns,
        since: previous?.since ?? cfg.today,
        ...(countedAt ? { countedAt } : {}),
        ...(alert
          ? { reportedAt: cfg.today }
          : reportedAt
            ? { reportedAt }
            : {}),
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------
/**
 * Whether an HTTP status is a definite answer about the feed (it is gone or not
 * allowed to be asked like this) rather than a rate limit or an outage.
 */
export function isDefiniteStatus(status) {
  return (
    status >= 400 &&
    status < 500 &&
    ![401, 403, 405, 406, 407, 408, 429].includes(status)
  );
}

/**
 * The address that gets a copy of the feed made now: a parameter with the hour, which
 * Tech Community ignores but keeps apart in its store of copies (checked 2026-12-30:
 * the plain address answered with a copy 7 hours old, this one with a copy made that
 * second).
 */
export function freshFeedUrl(url, now) {
  const address = new URL(url);
  const hour = new Date(now).toISOString().slice(0, 13).replace(/\D/g, "");
  address.searchParams.set("t", hour);
  return address.href;
}

/**
 * GET with retries for rate limits, server errors and network errors only. The last
 * of several attempts asks for the plain address: an old copy beats none.
 */
async function fetchFeed(cfg) {
  let last = { ok: false, kind: "fetch", definite: false, reason: "not read" };
  for (let attempt = 1; attempt <= cfg.fetchAttempts; attempt++) {
    let retryAfter = null;
    const plain = attempt > 1 && attempt === cfg.fetchAttempts;
    try {
      const address = plain ? cfg.feedUrl : freshFeedUrl(cfg.feedUrl, cfg.now);
      const response = await fetch(address, {
        headers: {
          "User-Agent": USER_AGENT,
          Accept:
            "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
      if (response.ok) {
        return {
          ok: true,
          status: response.status,
          text: await response.text(),
        };
      }
      const gone = response.status === 404 || response.status === 410;
      last = {
        ok: false,
        kind: gone ? "gone" : "fetch",
        definite: isDefiniteStatus(response.status),
        reason: `HTTP ${response.status}`,
      };
      retryAfter = response.headers.get("retry-after");
      console.error(
        `WARNING: ${cfg.feedUrl} attempt ${attempt} failed (${last.reason})`,
      );
      // Only rate limits and server errors are worth another try.
      if (response.status !== 429 && response.status < 500) return last;
    } catch (error) {
      const detail = error?.cause?.code
        ? `${error.message}: ${error.cause.code}`
        : (error?.message ?? String(error));
      last = {
        ok: false,
        kind: "fetch",
        definite: false,
        reason: `network error (${detail})`,
      };
      console.error(
        `WARNING: ${cfg.feedUrl} attempt ${attempt} failed (${detail})`,
      );
    }
    if (attempt < cfg.fetchAttempts) {
      await sleep(
        retryDelayMs({
          attempt,
          retryAfter,
          baseMs: cfg.retryBaseMs,
          maxMs: cfg.maxRetryAfterMs,
        }),
      );
    }
  }
  return last;
}

// ---------------------------------------------------------------------------
// The publication day
// ---------------------------------------------------------------------------
/**
 * The day (UTC, YYYY-MM-DD) a post was first published, or null: what its page
 * tells search engines, `"@type":"BlogPosting","datePublished":"6/25/2026,
 * 4:00:00 PM"` (month first, UTC; checked on 13 posts on 2026-12-30).
 */
export function publicationDay(html) {
  const [, value = ""] =
    /"@type":"BlogPosting"[^]*?"datePublished":"([^"]+)"/.exec(html) ?? [];
  const [, month, day, year] =
    /^(\d{1,2})\/(\d{1,2})\/(\d{4}),/.exec(value) ?? [];
  const iso = year
    ? `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`
    : (parseDate(value) ?? "").slice(0, 10);
  return isIsoDate(iso) && !Number.isNaN(Date.parse(iso)) ? iso : null;
}

/**
 * Sets `published` on the posts that came out before the day in the feed: its
 * pubDate is the time of the last edit, so a post that was edited before the
 * watch first saw it would stand under the wrong day (the roundup of June 25,
 * 2026 stood under August 14). One request for each post, without a second try:
 * the day of the feed is right for nearly all of them and stays when the page
 * cannot be read.
 */
async function readPublicationDays(posts, cfg) {
  for (const post of posts) {
    const link = postLink(post);
    if (!link.startsWith("https://techcommunity.microsoft.com/")) continue;
    let day = null;
    let reason = "no publication day on the page";
    try {
      const response = await fetch(
        cfg.postOrigin
          ? new URL(new URL(link).pathname, cfg.postOrigin)
          : new URL(link),
        {
          headers: { "User-Agent": USER_AGENT },
          redirect: "follow",
          signal: AbortSignal.timeout(cfg.timeoutMs),
        },
      );
      if (response.ok) day = publicationDay(await response.text());
      else reason = `HTTP ${response.status}`;
    } catch (error) {
      reason = error?.message ?? String(error);
    }
    if (!day) {
      console.log(
        `The publication day of ${link} could not be read (${reason}); the day of the feed stays.`,
      );
    } else if (post.pubDate && day < post.pubDate.slice(0, 10)) {
      post.published = day;
    }
  }
}

// ---------------------------------------------------------------------------
// Hub context: which exam codes the hub covers, and in what state
// ---------------------------------------------------------------------------
/** A short reason without file paths for a failed read, for a note in the issue. */
function reasonOf(error) {
  if (error?.code === "ENOENT" || error?.code === "ERR_MODULE_NOT_FOUND") {
    return "file not found";
  }
  if (error instanceof SyntaxError) return "invalid JSON or script";
  return "unreadable";
}

/**
 * The tracked beta exams that wait for their announcement post: the entries of
 * beta-exams.json that are not flaggedGA and whose `announcement` is "pending" or
 * "unannounced", as Map(code -> { code, state, betaStart }) (betaStart "" when the
 * entry has none). An entry without a usable code or announcement waits for nothing:
 * the tests of the beta pages are the ones that complain about it. Throws when the
 * file cannot be read as a tracker.
 */
export function readBetaWaiting(file) {
  const parsed = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(parsed?.exams)) throw new Error("no exams list");
  const waiting = new Map();
  for (const entry of parsed.exams) {
    if (!entry || typeof entry !== "object" || entry.flaggedGA === true) {
      continue;
    }
    const code = String(entry.code ?? "")
      .trim()
      .toUpperCase();
    if (!/^[A-Z]{2,3}-\d{3}$/.test(code)) continue;
    let state;
    try {
      state = announcementState(entry.announcement);
    } catch {
      continue;
    }
    if (state === "announced") continue;
    waiting.set(code, {
      code,
      state,
      betaStart: typeof entry.betaStart === "string" ? entry.betaStart : "",
    });
  }
  return waiting;
}

/** The official exam name in the frontmatter of a page, "" when it has none or cannot be read. */
function examNameOf(file) {
  try {
    return (
      readFileSync(file, "utf8").match(/^examName:\s*"?(.+?)"?\s*$/m)?.[1] ?? ""
    );
  } catch {
    return "";
  }
}

/**
 * { pages: Map(code -> area), examNames: Map(code -> official name),
 *   statuses: Map(code -> "BETA" | ...) | null,
 *   learn: Set(code) | null, vouchers: Map(code -> [slug]),
 *   betaWaiting: Map(code -> { code, state, betaStart }) | null, notes: [string] }.
 * `betaWaiting` holds the tracked beta exams (beta-exams.json, not flaggedGA) whose
 * announcement is still "pending" or "unannounced". Context only: whatever cannot
 * be read is reported as unknown in the issue and never changes whether a post is
 * reported.
 */
export async function loadHubContext(cfg) {
  const notes = [];
  const pages = new Map();
  const examNames = new Map();
  for (const area of new Set(Object.values(AREA_BY_PREFIX))) {
    let names = [];
    try {
      names = readdirSync(join(cfg.docsDir, area));
    } catch {
      continue; // an area folder that does not exist has no exam pages
    }
    for (const name of names) {
      // Four digits: the page of an exam Microsoft is only considering (DP-1000).
      const match = /^([A-Za-z]{2,3}-\d{3,4})\.mdx$/.exec(name);
      if (!match) continue;
      const code = match[1].toUpperCase();
      pages.set(code, area);
      const examName = examNameOf(join(cfg.docsDir, area, name));
      if (examName) examNames.set(code, examName);
    }
  }
  if (pages.size === 0) {
    notes.push(
      `no exam page was found under \`${relative(root, cfg.docsDir) || cfg.docsDir}\`, so the hub pages below are not known`,
    );
  }

  let statuses = null;
  try {
    const { examStatuses } = await import(
      pathToFileURL(cfg.examStatusFile).href
    );
    statuses = new Map();
    for (const exams of Object.values(examStatuses ?? {})) {
      for (const [code, status] of Object.entries(exams ?? {})) {
        statuses.set(code.toUpperCase(), String(status?.text ?? ""));
      }
    }
  } catch (error) {
    notes.push(
      `\`exam-status.mjs\` could not be loaded (${reasonOf(error)}), so the hub statuses are not shown`,
    );
    warnLoud(`could not load the hub exam statuses: ${error.message}`);
  }

  let learn = null;
  try {
    const parsed = JSON.parse(readFileSync(cfg.learnTrackerFile, "utf8"));
    if (!Array.isArray(parsed?.exams)) throw new Error("no exams list");
    learn = new Set(
      parsed.exams
        .map((exam) => String(exam?.code ?? "").toUpperCase())
        .filter(Boolean),
    );
  } catch (error) {
    notes.push(
      error?.code === "ENOENT"
        ? "`learn-exams.json` does not exist yet (the New Exam Monitor has not recorded its baseline), so it is not known which exams Microsoft Learn already lists"
        : `\`learn-exams.json\` could not be read (${reasonOf(error)}), so it is not known which exams Microsoft Learn already lists`,
    );
    warnLoud(`could not read the Learn exam tracker: ${error.message}`);
  }

  let betaWaiting = null;
  try {
    betaWaiting = readBetaWaiting(cfg.betaExamsFile);
  } catch (error) {
    notes.push(
      error?.code === "ENOENT"
        ? "`beta-exams.json` does not exist, so it is not known which beta exam is waiting for its announcement post"
        : `\`beta-exams.json\` could not be read (${reasonOf(error)}), so it is not known which beta exam is waiting for its announcement post`,
    );
    warnLoud(`could not read the beta exam tracker: ${error.message}`);
  }

  const vouchers = new Map();
  try {
    const dir = join(cfg.docsDir, "vouchers");
    for (const name of readdirSync(dir)) {
      if (!name.endsWith(".mdx")) continue;
      const head = readFileSync(join(dir, name), "utf8").split("\n", 80);
      for (const line of head) {
        const match = /^linkedExam:\s*["']?([A-Za-z]{2,3}-\d{3})["']?\s*$/.exec(
          line.trim(),
        );
        if (!match) continue;
        const code = match[1].toUpperCase();
        vouchers.set(code, [
          ...(vouchers.get(code) ?? []),
          `vouchers/${name.replace(/\.mdx$/, "")}`,
        ]);
      }
    }
  } catch {
    // no voucher folder: no voucher page is mentioned
  }
  return { pages, examNames, statuses, learn, vouchers, betaWaiting, notes };
}

/** The exam codes of a post split by what the hub knows about them. */
export function classifyCodes(codes, ctx) {
  const groups = {
    withPage: [],
    learnOnly: [],
    notOnLearn: [],
    unknown: [],
    other: [],
  };
  for (const code of codes) {
    const prefix = code.split("-")[0];
    // Outside the hub areas: an unmapped family or an exam the hub skips on purpose.
    if (!Object.hasOwn(AREA_BY_PREFIX, prefix) || UNCOVERED_CODES.has(code)) {
      groups.other.push({ code });
      continue;
    }
    const area = ctx.pages.get(code);
    if (area) {
      groups.withPage.push({
        code,
        area,
        status: ctx.statuses?.get(code) ?? "",
        vouchers: ctx.vouchers.get(code) ?? [],
      });
    } else if (ctx.learn === null) {
      groups.unknown.push({ code });
    } else if (ctx.learn.has(code)) {
      groups.learnOnly.push({ code });
    } else {
      groups.notOnLearn.push({ code });
    }
  }
  return groups;
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
// A URL goes into a Markdown link: keep it from ending the link early.
function markdownUrl(url) {
  return url.replace(
    /[()\s<>]/g,
    (char) =>
      `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`,
  );
}

/** Only Microsoft's own hosts are linked from the issue. */
export function trustedLink(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return (
      protocol === "https:" &&
      (hostname === "aka.ms" ||
        hostname === "microsoft.com" ||
        hostname.endsWith(".microsoft.com"))
    );
  } catch {
    return false;
  }
}

/** The address of a post: its link, or its id when that is a URL; "" when it has none. */
const postLink = (post) => post.link || (httpUrl(post.id) ? post.id : "");

function postHeading(post, index) {
  const title = safeText(post.title) || "Untitled post";
  const link = postLink(post);
  return trustedLink(link)
    ? `### ${index}. [${title}](${markdownUrl(link)})`
    : `### ${index}. ${title}`;
}

const dateOf = (post) => {
  if (!post.pubDate) return "unknown";
  const time = `${post.pubDate.slice(0, 10)} ${post.pubDate.slice(11, 16)} UTC`;
  return post.published ? `${post.published} (last edited ${time})` : time;
};

const codeLink = (entry) => {
  const text = `\`${entry.code}\``;
  return entry.area
    ? `[${text}](${HUB_SITE}/certs/${entry.area}/${entry.code.toLowerCase()}/)`
    : text;
};

function codeLines(post, ctx, maxCodes) {
  const all = extractExamCodes([post.title, ...post.bodyBlocks].join("\n"));
  if (all.length === 0) return ["- Exam codes in the post: none"];
  const shown = all.slice(0, maxCodes);
  const groups = classifyCodes(shown, ctx);
  const lines = [
    `- Exam codes in the post (${all.length}${all.length > shown.length ? `, first ${shown.length} listed` : ""}):`,
  ];
  const list = (entries, render) => entries.map(render).join(", ");
  if (groups.withPage.length) {
    lines.push(
      `  - Hub page exists (${groups.withPage.length}): ` +
        list(groups.withPage, (e) => {
          const notes = [
            e.status ? e.status : null,
            e.vouchers.length
              ? `voucher page: ${e.vouchers.map((v) => `\`${v}\``).join(", ")}`
              : null,
          ].filter(Boolean);
          return `${codeLink(e)}${notes.length ? ` (${notes.join("; ")})` : ""}`;
        }),
    );
  }
  if (groups.learnOnly.length) {
    lines.push(
      `  - No hub page, already listed on Microsoft Learn (the New Exam Monitor tracks them) (${groups.learnOnly.length}): ` +
        list(groups.learnOnly, codeLink),
    );
  }
  if (groups.notOnLearn.length) {
    lines.push(
      `  - No hub page, not seen on Microsoft Learn yet (this post may be ahead of Learn) (${groups.notOnLearn.length}): ` +
        list(groups.notOnLearn, codeLink),
    );
  }
  if (groups.unknown.length) {
    lines.push(
      `  - No hub page, Learn status unknown (${groups.unknown.length}): ` +
        list(groups.unknown, codeLink),
    );
  }
  if (groups.other.length) {
    lines.push(
      `  - Not a hub exam family, may not be exams (${groups.other.length}): ` +
        list(groups.other, codeLink),
    );
  }
  return lines;
}

/** Sentences of a post as a list in a code fence, which they cannot close. */
const quoteLines = (lines) =>
  "```text\n" +
  lines.map((line) => `- ${line.replace(/`{3,}/g, "'''")}`).join("\n") +
  "\n```";

/** The "Matched the relevance filter on" line of a post (where the match was found when it was only in the article). */
function matchLine(post) {
  const details = matchedDetails(post);
  const list = (terms) => terms.map((t) => `\`${t}\``).join(", ");
  if (details.broadTerms.length > 0) {
    return (
      `- Matched the relevance filter on: ${list(details.broadTerms)}` +
      (details.articleOnly.length
        ? `; also in the article text: ${list(details.articleOnly)}`
        : "")
    );
  }
  const what = [
    ...(details.articleOnly.length ? [list(details.articleOnly)] : []),
    ...(details.code ? ["an exam code"] : []),
  ].join(" and ");
  return `- Matched on ${what} in the article text only: the title and the teaser do not mention it, so read the whole post`;
}

// ---------------------------------------------------------------------------
// The announcement a beta exam waits for
// ---------------------------------------------------------------------------
const BETA_TRACKER_DISPLAY = "src/data_files/beta-exams.json";
// The tracking parameter of every Microsoft link of the hub (AGENTS.md).
const TRACKING_PARAM = "WT.mc_id=studentamb_165290";

/**
 * The tracked beta exams a post names that wait for their announcement
 * (`ctx.betaWaiting`, see readBetaWaiting), in code order: the post is the
 * announcement their beta note is waiting for. Empty when the post names no such
 * exam, and when the tracker could not be read (the report says so).
 */
export function betaAnnouncements(post, ctx) {
  const waiting = ctx.betaWaiting;
  if (!waiting || waiting.size === 0) return [];
  return extractExamCodes([post.title, ...post.bodyBlocks].join("\n"))
    .filter((code) => waiting.has(code))
    .map((code) => waiting.get(code));
}

/**
 * What `announcement` of beta-exams.json becomes for a post: its address on one of
 * Microsoft's hosts with the hub's tracking parameter. "" when the post has no such
 * address or the note generator would refuse it.
 */
export function announcementUrl(post) {
  const link = postLink(post);
  if (!trustedLink(link)) return "";
  const base = link.replace(/#.*$/, "");
  const url = /[?&]WT\.mc_id=/i.test(base)
    ? base
    : `${base}${base.includes("?") ? "&" : "?"}${TRACKING_PARAM}`;
  try {
    return announcementState(url) === "announced" && !url.includes("`")
      ? url
      : "";
  } catch {
    return "";
  }
}

/** The entry of a post that is the announcement a beta exam waits for: what to do, step by step. */
function betaAction(post, exam, ctx) {
  const { code, state, betaStart } = exam;
  const url = announcementUrl(post);
  const area = ctx.pages?.get(code);
  // GitHub turns a bare GH-700 into a link to issue 700, so the code is a code
  // span everywhere but in the one line that is worded as the maintainers know it.
  const span = `\`${code}\``;
  const page = area
    ? `\`src/content/docs/${area}/${code}.mdx\``
    : `the exam page of ${span} (the hub has no page for it yet: create it first with \`node scripts/new-exam.mjs --code ${code} --name "<official name>" --beta --beta-start ${betaStart || "YYYY-MM-DD"}\`)`;
  const start = betaStart
    ? `\`betaStart\` stays ${betaStart} unless the post states another day the beta period began (the day the post was published is not that date unless the post says so).`
    : `\`betaStart\` is not recorded for ${span}: add the day the beta period began only if the post states it, otherwise ask for it instead of guessing (the note generator needs it).`;
  return [
    `**ACTION: this post is the announcement the beta note of ${code} is waiting for.**`,
    `\`${BETA_TRACKER_DISPLAY}\` has ${span} with \`announcement\` set to \`${state}\`. Read the post first: if it only mentions ${span} in passing, it is not the announcement and nothing changes. Otherwise:`,
    [
      `- [ ] Set \`announcement\` of ${span} in \`${BETA_TRACKER_DISPLAY}\` to the URL of this post${url ? `: \`${url}\`` : ` (its address with \`?${TRACKING_PARAM}\` added)`}. ${start}`,
      `- [ ] Regenerate the note with \`node scripts/beta-note.mjs --code ${code} --expects "<Microsoft's go-live wording from the post, if it gives one>"\` (leave \`--expects\` out when the post gives no go-live date or month) and replace the \`:::note\` that follows the beta \`:::tip\` on ${page} with its output.`,
      `- [ ] Add the beta voucher page (\`node scripts/new-beta-voucher.mjs\`, "Beta voucher format" under "Voucher Pages" in \`AGENTS.md\`, with \`voucherEnds\` and \`linkedExam: ${code}\`) and link it from the exam page.`,
      "- [ ] Re-run the tests (`pnpm test:scripts`).",
    ].join("\n"),
  ].join("\n\n");
}

function buildPostSection(post, index, ctx, level) {
  const parts = [postHeading(post, index)];
  parts.push(
    ...betaAnnouncements(post, ctx).map((exam) => betaAction(post, exam, ctx)),
  );
  const facts = [
    `- Published: ${dateOf(post)}`,
    matchLine(post),
    ...codeLines(post, ctx, level.codes),
  ];
  parts.push(facts.join("\n"));

  const excerpt = level.excerpt
    ? excerptOf(post.bodyBlocks.join(" ") || post.summary, level.excerpt)
    : "";
  if (excerpt) parts.push(`> ${safeText(excerpt)}`);

  const dates = level.dates
    ? datedStatements(post.bodyBlocks, { max: level.dates })
    : [];
  if (dates.length) {
    parts.push(
      "Dates the post states (verbatim sentences from the post, not verified; " +
        "a date here is not a beta start date until you have read the post):\n\n" +
        quoteLines(dates),
    );
  }
  return parts.join("\n\n");
}

/** The terms found across the new posts decide which checklist items appear. */
function checklist(posts, ctx) {
  const terms = new Set(posts.flatMap((post) => matchedTerms(post)));
  const hasCodes = posts.some(
    (post) =>
      extractExamCodes([post.title, ...post.bodyBlocks].join("\n")).length > 0,
  );
  const items = [
    'Open each post and read it in full. Nothing in this issue is verified: confirm every exam name, code, date and URL on Microsoft Learn before it goes into the hub (never invent names, dates, URLs or IDs; "Content Rules" in `AGENTS.md`).',
  ];
  if (terms.has("exam") || terms.has("certif") || hasCodes) {
    items.push(
      "New or renamed exam or certification: if the hub has no page for an exam, verify its official name and create the page with " +
        '`node scripts/new-exam.mjs --code <CODE> --name "<official name>"` ("Working the list" under "New Exam Monitor" in `docs/monitors/new-exam-monitor.md`); ' +
        "for a beta exam add `--beta --beta-start YYYY-MM-DD`, with the day the beta period began taken from the official announcement or the maintainers, never from this issue. " +
        "For an exam the hub already covers, check its exam page title, description and resources against the post. " +
        "The New Exam Monitor reports an exam once Microsoft Learn lists it, so this post can be weeks ahead of that issue.",
    );
  }
  if (
    terms.has("beta") ||
    posts.some((post) => betaAnnouncements(post, ctx).length > 0)
  ) {
    items.push(
      'Beta exam: `src/data_files/beta-exams.json` holds, for each beta exam, the day the beta period began (`betaStart`) and the state of its announcement (`announcement`: `pending`, `unannounced` or the URL of the Skills Hub post; "Beta Exam Pages" in `AGENTS.md`). ' +
        "A post that announces the beta of an exam that is still `pending` or `unannounced` is the announcement its `:::note` is waiting for (the post then starts with an ACTION line and the steps); while an exam is `pending` no announcement exists yet, so a post that does not announce it changes nothing. " +
        "The beta start date comes from the post only when the post states it: the date the beta period began or the first day the exam could be scheduled; the day the post was published is not that date unless the post says so. " +
        "If the post gives no start date, keep the `betaStart` of the tracker, and if the tracker has none either, ask for it instead of publishing a date. " +
        'If the post also gives an expected go-live date or month, the note states it exactly as Microsoft wrote it, linked to the post, next to the calculated 10-12 week window and not instead of it (`--expects`, "Beta Exam Pages" in `AGENTS.md`); never make it more precise than the post. ' +
        'For an exam the hub does not track yet, add `{ text: "BETA", variant: "tip" }` to `src/data_files/exam-status.mjs` and an entry with `betaStart` and `announcement` to `src/data_files/beta-exams.json` ("Adding a new exam to either tracker" in `docs/monitors/beta-and-retiring-exams.md`).',
    );
  }
  if (terms.has("voucher") || terms.has("discount")) {
    items.push(
      'Voucher or discount: add or update the voucher page ("Voucher Pages" in `AGENTS.md`; the beta voucher format when it is a beta discount). ' +
        'Verify the percentage, code, candidate limit, deadline and country exclusions on the official source, set `voucherEnds` to the last day the post states and `linkedExam` to the exam code, and link the post from the "Read Official Announcement" button.',
    );
  }
  if (terms.has("retir")) {
    items.push(
      'Retirement or transition: follow the retirement rules in `docs/monitors/beta-and-retiring-exams.md` (a `:::caution` banner with the verified replacement, the `RETIRING` badge in `src/data_files/exam-status.mjs`, an entry in `src/data_files/retiring-exams.json`; "At Risk Exam Treatment" in `AGENTS.md` when nothing is confirmed). Use dates from the official source only.',
    );
  }
  if (terms.has("renew")) {
    items.push(
      "Renewal or credential program change: check the certification program pages under `src/content/docs/guide/` against the post and edit them only after verifying the change on Microsoft Learn.",
    );
  }
  items.push(
    "News page: a post whose title names an exam code or has a certification word is listed there by its title alone. When the title does not say what changes for candidates (a roundup, an update, a new certification without its exam code), " +
      'add one or two sentences in our own words, under the address of the post, to `src/data_files/news-notes.json` ("Our own words about a post" in `docs/monitors/rss-publish.md`).',
  );
  items.push(
    "A post that is not about an exam, certification or voucher the hub covers needs no edit. Nothing needs to be dismissed: every post is recorded in `src/data_files/skills-hub-posts.json` and is not reported again.",
  );
  return whatToDo(items, ctx);
}

function whatToDo(items, ctx) {
  return (
    "### What to do\n\n" +
    items.map((item) => `- [ ] ${item}`).join("\n") +
    '\n\nSee the "Skills Hub Watch" runbook (`docs/monitors/skills-hub-watch.md`) for the full process.' +
    (ctx.notes.length
      ? "\n\nContext that could not be read for this report: " +
        ctx.notes.join("; ") +
        "."
      : "")
  );
}

// ---------------------------------------------------------------------------
// Blueprint surveys (the Discussions board)
// ---------------------------------------------------------------------------
/** The exam a survey is about: its title without "Blueprint Survey Opportunity". */
export function surveyName(post) {
  const tail = /[\s:–—-]*\bblueprint(?: survey)?(?: opportunity)?$/i;
  return post.title.replace(tail, "") || post.title;
}

/**
 * Whether a survey is about an exam Microsoft is "considering" (new, nothing is
 * confirmed) or "updating" (it exists); "" when the text says neither.
 */
export function surveyKind(post) {
  const text = post.bodyBlocks.join(" ");
  if (
    /\bconsidering (?:an? |the )?(?:new )?(?:certification|credential|exam)\b/i.test(
      text,
    )
  ) {
    return "considering";
  }
  return /\bMicrosoft is\b[^.]*\bupdat/i.test(text) ? "updating" : "";
}

/**
 * The two sentences of a survey post that matter, verbatim: what Microsoft is
 * doing, and until when the survey is open. Nothing else of the post is quoted: it
 * names the people at Microsoft to write to, and an issue of a public repository is
 * no place for their addresses.
 */
export function surveyStatements(post) {
  const sentences = post.bodyBlocks.flatMap((block) =>
    block.split(SENTENCE_BREAK_RE).map((sentence) => sentence.trim()),
  );
  const found = [
    sentences.find((sentence) => /\bMicrosoft is\b/i.test(sentence)),
    sentences.find(
      (sentence) => /\bsurvey/i.test(sentence) && DATE_RE.test(sentence),
    ),
  ];
  return [...new Set(found.filter(Boolean))].map((sentence) =>
    clip(sentence, DATED_STATEMENT_MAX_CHARS),
  );
}

/** The hub's exam pages with the name of a survey ("Microsoft", case and punctuation do not count). */
export function hubExamsNamed(name, ctx) {
  const key = (text) =>
    text
      .toLowerCase()
      .replace(/\bmicrosoft\b/g, " ")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  return [...ctx.examNames]
    .filter(([, examName]) => key(examName) === key(name))
    .map(([code]) => ({
      code,
      area: ctx.pages.get(code),
      status: ctx.statuses?.get(code) ?? "",
    }));
}

const SURVEY_VERDICTS = {
  considering:
    "**An exam Microsoft is considering.** Nothing about it is confirmed.",
  updating: "**An exam that exists.** Microsoft says that it is updating it.",
  "": "The text does not say whether the exam is new or exists: read the post.",
};

function buildSurveySection(post, index, ctx) {
  const name = surveyName(post);
  const exams = hubExamsNamed(name, ctx);
  const hasCodes =
    extractExamCodes([post.title, ...post.bodyBlocks].join("\n")).length > 0;
  const facts = [
    `- ${SURVEY_VERDICTS[surveyKind(post)]}`,
    `- Published: ${dateOf(post)}`,
    `- Name in the post: ${safeText(name)}`,
    exams.length
      ? `- Hub page with this name: ${exams.map((exam) => `${codeLink(exam)}${exam.status ? ` (${exam.status})` : ""}`).join(", ")}`
      : "- Hub page with this name: none (the name in a survey can differ from the official one)",
    ...(hasCodes ? codeLines(post, ctx, REPORT_LEVELS[0].codes) : []),
  ];
  const statements = surveyStatements(post);
  return [
    postHeading(post, index),
    facts.join("\n"),
    ...(statements.length
      ? [
          `What the post says (verbatim, not verified):\n\n${quoteLines(statements)}`,
        ]
      : []),
  ].join("\n\n");
}

function surveyChecklist(posts, ctx) {
  const kinds = new Set(posts.map(surveyKind));
  const items = [
    "Open each post and read it in full. Never submit a survey that you only opened to read it: made-up ratings would distort its results.",
  ];
  if (kinds.has("considering") || kinds.has("")) {
    items.push(
      'An exam Microsoft is considering: decide whether the hub gets a page for it now, with a study guide of its own and a course that follow the skills in the survey. If it does, follow "Potential Exam Treatment" in `AGENTS.md` (the `POTENTIAL` badge and never `UPCOMING`, the boxes at the top of the page, no card that passes for Microsoft\'s study guide). ' +
        'If it could replace an exam the hub covers, see "At Risk Exam Treatment" for the page of that exam.',
    );
  }
  if (kinds.has("updating") || kinds.has("")) {
    items.push(
      'An exam Microsoft is updating: it exists, so it gets no potential exam page. "At Risk Exam Treatment" in `AGENTS.md` says when its own page needs a notice. The New Exam Monitor reports its new skills once Microsoft puts them into the study guide.',
    );
  }
  items.push(
    `Nothing needs to be dismissed: every survey is recorded in \`${SOURCES.discussions.tracker}\` and is not reported again.`,
  );
  return whatToDo(items, ctx);
}

function surveyReportBody(posts, ctx) {
  return [
    `## Skills Hub Discussions: ${posts.length} new blueprint ${posts.length === 1 ? "survey" : "surveys"}`,
    "Microsoft posts a blueprint survey on the Skills Hub Discussions board when it is considering a new exam or updating one it has: the answers decide how many questions each skill gets. " +
      "That is often the first public sign of an exam, and it confirms nothing. " +
      "Text quoted below comes from the post; open the post for the original. " +
      `Feed: ${markdownUrl(SURVEY_FEED_URL)}`,
    ...posts.map((post, index) => buildSurveySection(post, index + 1, ctx)),
    surveyChecklist(posts, ctx),
  ].join("\n\n");
}

/**
 * "Skills Hub post: <title>" / "Skills Hub posts (3): a; b +1 more" (at most 200
 * characters); for the surveys "Blueprint survey: <exam name>".
 */
export function buildIssueTitle(posts, source = SOURCES.blog) {
  const nameOf = isSurveySource(source) ? surveyName : (post) => post.title;
  // A title is shown as text, but a link of a post never goes into it.
  const names = posts.map(
    (post) =>
      plain(nameOf(post).replace(/https?:\/\/\S+/gi, "(link)")) || "post",
  );
  const [one, several] = source.issueTitle;
  if (names.length === 1) {
    return clip(`${one}: ${names[0]}`, ISSUE_TITLE_MAX_CHARS);
  }
  const head = `${several} (${names.length}): `;
  for (let shown = names.length; shown >= 1; shown--) {
    const rest = names.length - shown;
    const title =
      head + names.slice(0, shown).join("; ") + (rest ? ` +${rest} more` : "");
    if (title.length <= ISSUE_TITLE_MAX_CHARS) return title;
  }
  return clip(head + names[0], ISSUE_TITLE_MAX_CHARS);
}

function buildReportBody(posts, ctx, level, shortened) {
  const many = posts.length === 1 ? "post" : "posts";
  return [
    `## Skills Hub: ${posts.length} new ${many} to review`,
    `The Microsoft Skills Hub blog published ${posts.length} new ${many} that matched the relevance filter since the last check. ` +
      "Microsoft announces new, renamed and retiring exams and certifications, beta windows and vouchers there, often weeks before the Microsoft Learn pages change. " +
      "Text quoted below comes from the post and is escaped; open the post for the original. " +
      (shortened
        ? "The details are shortened to keep this issue under GitHub's size limit. "
        : "") +
      `Feed: ${markdownUrl(FEED_URL)}`,
    ...posts.map((post, index) =>
      buildPostSection(post, index + 1, ctx, level),
    ),
    checklist(posts, ctx),
  ].join("\n\n");
}

/**
 * The issue body for the new relevant posts. Text of a post is only ever
 * escaped inline text or inside a code fence. The details shrink in steps until
 * the body fits into one issue (a survey post has nothing to shorten).
 */
export function buildReport(posts, ctx, source = SOURCES.blog) {
  const bodies = isSurveySource(source)
    ? [() => surveyReportBody(posts, ctx)]
    : REPORT_LEVELS.map(
        (level, step) => () => buildReportBody(posts, ctx, level, step > 0),
      );
  let report = "";
  for (const body of bodies) {
    report = body() + "\n";
    if (report.length <= REPORT_MAX_CHARS) return report;
  }
  return (
    report.slice(0, REPORT_MAX_CHARS - 200) +
    "\n\n(The report was cut to fit into one issue.)\n"
  );
}

const problemAdvice = (source) =>
  "### What to do\n\n" +
  `1. Open the feed in a browser and check it still shows the newest posts of the ${source.place}: ` +
  `${markdownUrl(source.feedUrl)}\n` +
  `2. Compare it with the RSS link of the ${source.place} page itself (${source.rssLink}, which redirects to the feed). ` +
  `If Microsoft moved the feed, update \`${source.feedConstant}\` in \`scripts/skills-hub-watch.mjs\` (and the "Skills Hub Watch" runbook, \`docs/monitors/skills-hub-watch.md\`); never guess a feed URL.\n` +
  "3. Until it is fixed no post is reported. Nothing is lost for good: the next good read reports every relevant post published meanwhile, as long as the feed still holds it (the feed holds the 20 newest posts).\n" +
  `4. This issue is raised again every week while the problem lasts. Nothing needs to be dismissed once it is fixed: the next good run clears the counter in \`${source.tracker}\`.\n\n` +
  'See the "Skills Hub Watch" runbook (`docs/monitors/skills-hub-watch.md`) for the full process.';

const PROBLEM_TITLES = {
  feed: "the feed answered, but it is not a usable RSS or Atom feed",
  gone: "the feed address answers that the page does not exist",
  fetch: "the feed could not be fetched",
};

/** The text of the `bug` issue for an established feed problem. */
export function buildProblemReport(problem, reason, cfg) {
  return (
    `## The ${cfg.source.feed} cannot be read\n\n` +
    `The monitor has had no usable feed since ${problem.since}: ${PROBLEM_TITLES[problem.kind]}. It looks every hour and counts at most one failed try every ${cfg.countHours} hours, ${problem.runs} so far.\n\n` +
    `Last answer: ${safeText(reason) || "unknown"}\n\n` +
    `Feed: ${markdownUrl(cfg.feedUrl)}\n\n` +
    problemAdvice(cfg.source) +
    "\n"
  );
}

// ---------------------------------------------------------------------------
// Job summary
// ---------------------------------------------------------------------------
function summaryTable(rows) {
  return (
    "| Item | Value |\n|------|-------|\n" +
    rows.map(([name, value]) => `| ${name} | ${value} |`).join("\n") +
    "\n"
  );
}

function latestRelevantTable(posts) {
  const latest = sortPosts(posts.filter((post) => post.matched)).slice(
    0,
    BASELINE_SHOWN,
  );
  if (latest.length === 0) return "No relevant post in the feed.\n";
  return (
    `The ${latest.length} newest relevant post${latest.length === 1 ? "" : "s"} in the feed (the baseline swallows them, read them once):\n\n` +
    "| Published | Post | Exam codes |\n|-----------|------|------------|\n" +
    latest
      .map((post) => {
        const codes = extractExamCodes(
          [post.title, ...post.bodyBlocks].join("\n"),
        );
        return `| ${post.pubDate ? post.pubDate.slice(0, 10) : "—"} | ${cell(post.title)} | ${codes.length ? codes.slice(0, 8).join(", ") + (codes.length > 8 ? ", …" : "") : "—"} |`;
      })
      .join("\n") +
    "\n"
  );
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
function handleFailure(cfg, error) {
  const message =
    error instanceof ExtractionError
      ? error.message
      : `Unexpected error: ${error?.stack ?? error}`;
  console.error(`ERROR: ${message}`);
  try {
    writeFileSync(
      cfg.errorFile,
      `## ${cfg.source.heading} failed\n\n${message}\n`,
    );
  } catch {
    /* the error is already on stderr */
  }
  writeOutput(cfg.githubOutput, {
    changes_found: false,
    baseline_updated: false,
    extraction_failed: true,
    feed_problem: false,
    feed_read: false,
    issue_title: "",
    posts_new: 0,
    posts_relevant: 0,
  });
  process.exit(1);
}

/** A run without a usable feed: count it, warn, raise the issue when it is due. */
function handleProblem(cfg, tracker, problem) {
  const result = applyProblem(tracker, problem, cfg);
  const record = result.tracker.problem;
  const message =
    `no usable feed (${problem.reason}); ${record.runs} counted since ${record.since}` +
    (result.established
      ? ""
      : ". A single bad read is not evidence, so nothing is reported yet");
  warnLoud(message + ". Kept the previous posts.");

  const dirty = trackerContent(result.tracker) !== trackerContent(tracker);
  if (dirty) writeFileSync(cfg.trackerFile, trackerContent(result.tracker));
  if (result.alert) {
    writeFileSync(
      cfg.errorFile,
      buildProblemReport(record, problem.reason, cfg),
    );
  }
  appendStepSummary(
    cfg.stepSummary,
    `### ${cfg.source.heading}\n\n` +
      summaryTable([
        ["Feed", codeSpan(cfg.feedUrl)],
        ["Result", "NO USABLE FEED, previous posts kept"],
        ["Reason", cell(problem.reason)],
        [
          "Runs without a usable feed (counted)",
          `${record.runs}${result.established ? " (alert raised or due)" : ""}`,
        ],
        ["Since", record.since],
      ]),
  );
  // Nothing was read, so this run is no evidence of health either: feed_read stays
  // false and the workflow leaves an open failure issue alone.
  writeOutput(cfg.githubOutput, {
    changes_found: false,
    baseline_updated: dirty,
    extraction_failed: result.alert,
    feed_problem: result.established,
    feed_read: false,
    issue_title: "",
    posts_new: 0,
    posts_relevant: 0,
  });
  return {
    problem: record,
    alert: result.alert,
    established: result.established,
  };
}

export async function main(cfg) {
  console.log(`=== ${cfg.source.heading} ===`);
  console.log(`Started: ${new Date().toISOString()}`);

  const tracker = loadTracker(cfg);

  const fetched = await fetchFeed(cfg);
  if (!fetched.ok) {
    return handleProblem(cfg, tracker, fetched);
  }
  if (fetched.text.length > cfg.maxFeedBytes) {
    return handleProblem(cfg, tracker, {
      kind: "feed",
      definite: true,
      reason: `the response is larger than ${cfg.maxFeedBytes} bytes`,
    });
  }
  const parsed = parseFeed(fetched.text);
  if (!parsed.ok) {
    return handleProblem(cfg, tracker, {
      kind: "feed",
      definite: true,
      reason: parsed.reason,
    });
  }
  const { posts: usable, skipped } = feedPosts(parsed);
  if (usable.length < cfg.minFeedItems) {
    return handleProblem(cfg, tracker, {
      kind: "feed",
      definite: true,
      reason: `only ${usable.length} usable item${usable.length === 1 ? "" : "s"} in the feed (expected at least ${cfg.minFeedItems}; ${parsed.items.length} read, ${skipped} without a title or id)`,
    });
  }
  // Of the Discussions board only the surveys count from here on: a question of a
  // user is never recorded, so the tracker is not committed for it either.
  const posts = isSurveySource(cfg.source)
    ? usable.filter(isSurvey).map((post) => ({ ...post, matched: true }))
    : usable;

  const result = applyFeed(tracker, posts, cfg);
  const next = result.tracker;
  // Only the posts that count can get onto the News page; a survey never does.
  if (!isSurveySource(cfg.source)) {
    await readPublicationDays(result.relevant, cfg);
    for (const { id, published } of result.relevant) {
      const kept = next.posts.find((post) => post.id === id);
      if (kept && published) kept.published = published;
    }
  }
  const dirty = trackerContent(next) !== trackerContent(tracker);

  if (tracker.problem) {
    console.log(
      `The feed is readable again (it was not since ${tracker.problem.since}).`,
    );
  }
  if (skipped > 0) {
    warnLoud(`${skipped} feed item(s) had no title or id and were skipped.`);
  }
  const copyHours = parsed.madeAt
    ? Math.max(0, (cfg.now - Date.parse(parsed.madeAt)) / 3_600_000)
    : null;
  if (copyHours > OLD_COPY_HOURS) {
    warnLoud(
      `the copy of the feed is ${Math.round(copyHours)} hours old although a new one was asked for, so new posts are seen late.`,
    );
  }
  if (dirty) writeFileSync(cfg.trackerFile, trackerContent(next));

  let issueTitle = "";
  if (result.relevant.length > 0) {
    const ctx = await loadHubContext(cfg);
    // Newest first, like the blog.
    const ordered = sortPosts(result.relevant);
    writeFileSync(cfg.reportFile, buildReport(ordered, ctx, cfg.source));
    issueTitle = buildIssueTitle(ordered, cfg.source);
    console.log(`${result.relevant.length} new relevant post(s):`);
    for (const post of ordered) console.log(`  - ${post.title}`);
  } else if (result.baseline) {
    console.log(
      `Recorded ${result.news.length} post(s) as the baseline; nothing to report.`,
    );
  } else if (result.news.length > 0) {
    console.log(
      `${result.news.length} new post(s), none relevant; recorded without a report.`,
    );
  } else if (result.older.length === 0) {
    console.log("No new posts.");
  }
  if (result.older.length > 0) {
    console.log(
      `${result.older.length} post(s) more than ${cfg.oldPostDays} days older than the newest known post (a stale snapshot of the feed): not recorded, never reported.`,
    );
  }

  const newest = sortPosts(posts)[0];
  appendStepSummary(
    cfg.stepSummary,
    `### ${cfg.source.heading}\n\n` +
      summaryTable([
        ["Feed", codeSpan(cfg.feedUrl)],
        [
          "Copy of the feed made",
          copyHours === null
            ? "—"
            : `${parsed.madeAt.slice(0, 16).replace("T", " ")} UTC (${copyHours.toFixed(1)} hours ago)`,
        ],
        ["Items read", `${parsed.items.length} (${usable.length} usable)`],
        ...(isSurveySource(cfg.source)
          ? [["Blueprint surveys among them", posts.length]]
          : []),
        ["New posts", result.news.length],
        ...(result.older.length
          ? [["Old posts ignored (stale feed snapshot)", result.older.length]]
          : []),
        ["New relevant posts", result.relevant.length],
        ["Newest post", newest?.pubDate ? newest.pubDate.slice(0, 10) : "—"],
        ["Posts in the tracker", next.posts.length],
        [
          "Result",
          result.baseline
            ? "BASELINE recorded silently"
            : result.relevant.length
              ? "issue raised"
              : "nothing to report",
        ],
      ]) +
      (result.baseline ? "\n" + latestRelevantTable(posts) : ""),
  );

  // A usable feed was read and nothing failed: the only run that is healthy.
  writeOutput(cfg.githubOutput, {
    changes_found: result.relevant.length > 0,
    baseline_updated: dirty,
    extraction_failed: false,
    feed_problem: false,
    feed_read: true,
    issue_title: issueTitle,
    posts_new: result.news.length,
    posts_relevant: result.relevant.length,
  });
  return {
    baseline: result.baseline,
    news: result.news,
    older: result.older,
    relevant: result.relevant,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const cfg = loadConfig();
  main(cfg).catch((error) => handleFailure(cfg, error));
}
