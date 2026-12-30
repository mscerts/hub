#!/usr/bin/env node
/**
 * Data Days Watch: notices a new round of the Microsoft Data Days voucher offer.
 *
 * Data Days is run by the Fabric Community, not by Microsoft Learn or the Skills
 * Hub, and its pages answer a script with HTTP 403, so the offer cannot be read.
 * Two things can be: the aka.ms short links of the programme (every round points
 * them at its own pages and request forms: a short link that now leads somewhere
 * else is the first sign of a round) and the community blog's RSS feed (the
 * announcement posts). This script records where the short links lead and which
 * posts it has seen, and reports what changed. It never edits the voucher page:
 * the terms, the exams and the schedule are written by hand.
 *
 * A short link is asked once with the redirect NOT followed (the answer is the
 * Location header). A failed read is never evidence: a link that cannot be read
 * keeps its record, and a link that is gone (404/410, or no redirect any more) is
 * reported only when two runs in a row say so.
 *
 * Env (all optional): AKA_ORIGIN (https://aka.ms), FEED_URL, TRACKER_FILE,
 * PAGE_FILE (the voucher page, for the state shown in the report), REPORT_FILE,
 * ERROR_FILE, GITHUB_OUTPUT, FORCE_BASELINE ("1": record everything silently),
 * TODAY (YYYY-MM-DD), FETCH_ATTEMPTS (3), RETRY_BASE_MS, FETCH_TIMEOUT_MS,
 * FEED_FAILURE_DAYS (5), LINK_FAILURE_DAYS (3), GONE_RUNS (2), OLD_POST_DAYS (60).
 * Set FEED_URL to "off" to leave the feed out.
 *
 * Writes the GITHUB_OUTPUT keys changes_found, baseline_updated,
 * extraction_failed (a problem that needs a human; the message is in ERROR_FILE),
 * and issue_title. The exit code is 1 only for a corrupt tracker.
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { retryDelayMs } from "./lib/retry.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The short links the programme uses. `round` links change when a new round starts. */
export const LINKS = [
  { path: "dd/cert", label: "Get Certified post", kind: "round" },
  { path: "dd/schedule", label: "Full schedule post", kind: "round" },
  { path: "dd/cert100", label: "100% voucher request form", kind: "form" },
  { path: "dd/cert50", label: "50% voucher request form", kind: "form" },
  { path: "dd/cert100/terms", label: "100% voucher terms", kind: "terms" },
  { path: "dd/cert50/terms", label: "50% voucher terms", kind: "terms" },
  { path: "dd/modules", label: "Learning collection", kind: "modules" },
  { path: "FBC-VoucherFAQ", label: "Voucher FAQ", kind: "faq" },
];

const DEFAULT_FEED =
  "https://community.fabric.microsoft.com/rss/board?board.id=community_blog";
const USER_AGENT =
  "Mozilla/5.0 (compatible; msfthub-data-days-watch; +https://msfthub.com)";
const LINKED_HOSTS = [
  "community.fabric.microsoft.com",
  "learn.microsoft.com",
  "aka.ms",
];
const MAX_TRACKED_POSTS = 100;

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export function settings(env = process.env) {
  const number = (name, fallback) => {
    const value = Number(env[name]);
    return env[name] !== undefined && env[name] !== "" && Number.isFinite(value)
      ? value
      : fallback;
  };
  return {
    akaOrigin: (env.AKA_ORIGIN ?? "https://aka.ms").replace(/\/$/, ""),
    feedUrl: env.FEED_URL ?? DEFAULT_FEED,
    trackerFile:
      env.TRACKER_FILE ?? join(root, "src/data_files/data-days-watch.json"),
    pageFile:
      env.PAGE_FILE ?? join(root, "src/content/docs/vouchers/datadays.mdx"),
    reportFile: env.REPORT_FILE ?? join(tmpdir(), "data-days-report.md"),
    errorFile: env.ERROR_FILE ?? join(tmpdir(), "data-days-error.md"),
    githubOutput: env.GITHUB_OUTPUT ?? join(tmpdir(), "github-output"),
    forceBaseline: env.FORCE_BASELINE === "1",
    today: env.TODAY ?? new Date().toISOString().slice(0, 10),
    attempts: number("FETCH_ATTEMPTS", 3),
    retryBaseMs: number("RETRY_BASE_MS", 2000),
    timeoutMs: number("FETCH_TIMEOUT_MS", 20000),
    feedFailureDays: number("FEED_FAILURE_DAYS", 5),
    linkFailureDays: number("LINK_FAILURE_DAYS", 3),
    goneRuns: number("GONE_RUNS", 2),
    oldPostDays: number("OLD_POST_DAYS", 60),
  };
}

// ---------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------

const sleep = (ms) =>
  new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

/**
 * One GET, the redirect not followed, retried for 429, 5xx and network errors.
 * Resolves to { status, location?, body? } or { error } after the last attempt.
 */
async function request(url, config, { readBody = false } = {}) {
  let error = "no attempt";
  for (let attempt = 1; attempt <= config.attempts; attempt++) {
    try {
      const response = await fetch(url, {
        redirect: readBody ? "follow" : "manual",
        headers: { "user-agent": USER_AGENT, accept: "*/*" },
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      if (response.status === 429 || response.status >= 500) {
        error = `HTTP ${response.status}`;
        await response.body?.cancel();
        if (attempt < config.attempts) {
          await sleep(
            retryDelayMs({
              attempt,
              retryAfter: response.headers.get("retry-after"),
              baseMs: config.retryBaseMs,
              maxMs: 30000,
            }),
          );
        }
        continue;
      }
      const result = {
        status: response.status,
        location: response.headers.get("location") ?? undefined,
      };
      if (readBody) result.body = await response.text();
      else await response.body?.cancel();
      return result;
    } catch (caught) {
      error = `${caught.name}: ${caught.cause?.code ?? caught.message}`;
      if (attempt < config.attempts)
        await sleep(
          retryDelayMs({ attempt, baseMs: config.retryBaseMs, maxMs: 30000 }),
        );
    }
  }
  return { error };
}

/** The address without its fragment, tracking parameters and trailing slash, host in lower case. */
export function normalizeTarget(location, base) {
  try {
    const url = new URL(location, base);
    url.hash = "";
    for (const name of [...url.searchParams.keys()]) {
      if (/^(wt\.mc_id|utm_.*|previewmessage)$/i.test(name))
        url.searchParams.delete(name);
    }
    if (url.searchParams.toString() === "") url.search = "";
    url.hostname = url.hostname.toLowerCase();
    return url.toString().replace(/\/$/, "");
  } catch {
    return String(location);
  }
}

/** What a short link answers: { target } (it leads somewhere), { gone } or { unknown } (no evidence). */
async function readLink(link, config) {
  const url = `${config.akaOrigin}/${link.path}`;
  const answer = await request(url, config);
  if (answer.error) return { unknown: answer.error };
  if (answer.status >= 300 && answer.status < 400 && answer.location)
    return { target: normalizeTarget(answer.location, url) };
  if (answer.status === 404 || answer.status === 410 || answer.status === 200)
    return { gone: `HTTP ${answer.status} without a redirect` };
  return { unknown: `HTTP ${answer.status}` };
}

// ---------------------------------------------------------------------------
// The feed
// ---------------------------------------------------------------------------

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
    if (name[0] === "#") {
      const code =
        name[1].toLowerCase() === "x"
          ? parseInt(name.slice(2), 16)
          : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : "";
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

const tagText = (block, tag) => {
  const start = block.indexOf(`<${tag}>`);
  if (start < 0) return "";
  const end = block.indexOf(`</${tag}>`, start);
  if (end < 0) return "";
  return block
    .slice(start + tag.length + 2, end)
    .replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, "");
};

/** The posts of an RSS 2.0 feed: { id, title, link, pubDate, text }. A feed without items is not a feed. */
export function parseFeed(xml) {
  if (!/<rss[\s>]/.test(xml)) return null;
  const posts = [];
  for (const block of xml.split("<item>").slice(1)) {
    const title = decodeEntities(tagText(block, "title")).trim();
    const link = decodeEntities(tagText(block, "link")).trim();
    const id = /\/ba-p\/(\d+)/.exec(link)?.[1] ?? tagText(block, "guid").trim();
    const date = new Date(tagText(block, "pubDate").trim());
    if (!id || !title || Number.isNaN(date.getTime())) continue;
    const html = decodeEntities(tagText(block, "description"));
    const text = decodeEntities(html.replace(/<[^>]*>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
    posts.push({ id, title, link, pubDate: date.toISOString(), text });
  }
  return posts;
}

/** Why a post is worth a look, or null: a voucher in it, or a Data Days post about certification or the schedule. */
export function relevance(post) {
  if (/voucher/i.test(post.title)) return "voucher in the title";
  if (/voucher/i.test(post.text)) return "voucher in the post";
  if (
    /data days/i.test(post.title) &&
    /certif|schedule|study group|round|season|kick-?off/i.test(post.title)
  )
    return "Data Days post about certification or the schedule";
  return null;
}

// ---------------------------------------------------------------------------
// Text for an issue
// ---------------------------------------------------------------------------

const ZWSP = "​";

/** Text that came from a page or a feed, made harmless in an issue: no HTML, links, mentions, references or code. */
export function plain(text, max = 200) {
  const cleaned = String(text)
    .replace(/[<>`[\]|\\]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/@/g, `@${ZWSP}`)
    .replace(/#(?=\d)/g, `#${ZWSP}`)
    .replace(/\b(GH)-(?=\d)/g, `$1${ZWSP}-`)
    .trim();
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

/** A link only for a host the report knows; anything else is shown as plain text. */
function linked(url, label) {
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol === "https:" &&
      LINKED_HOSTS.includes(parsed.hostname.toLowerCase())
    )
      return `[${plain(label, 120)}](${parsed.toString()})`;
  } catch {
    // not an address
  }
  return plain(label || url, 120);
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

/** A line about the hub page, so the report says what to do with it. */
function pageState(file) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return { line: "The hub page could not be read.", live: null };
  }
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  const live = /^voucherCategory:/m.test(frontmatter);
  const ends = /^voucherEnds:\s*["']?(\d{4}-\d{2}-\d{2})/m.exec(
    frontmatter,
  )?.[1];
  return {
    live,
    line: live
      ? `The hub page \`vouchers/datadays\` is live${ends ? ` (the offer ends ${ends})` : ""}.`
      : "The hub page `vouchers/datadays` is paused (no round is on).",
  };
}

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

function emptyTracker() {
  return { lastSynced: null, links: {}, feed: { problem: 0 }, posts: [] };
}

function readTracker(file) {
  if (!existsSync(file)) return null;
  let tracker;
  try {
    tracker = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`the tracker ${file} is not valid JSON (${error.message})`);
  }
  if (
    !tracker ||
    typeof tracker !== "object" ||
    typeof tracker.links !== "object" ||
    !Array.isArray(tracker.posts)
  )
    throw new Error(`the tracker ${file} does not have links and posts`);
  tracker.feed ??= { problem: 0 };
  return tracker;
}

/**
 * One run against the tracker (null: the first run) and what was read.
 * Pure of the file system and the clock: `reads` has the answer of every link
 * (by path) and `feed` is { posts } or { error } (or null when the feed is off).
 * Returns { tracker, moved, gone, back, posts, problems, changed }.
 */
export function evaluate({ tracker, reads, feed, config }) {
  const baseline = !tracker || config.forceBaseline;
  const next = structuredClone(tracker ?? emptyTracker());
  const moved = [];
  const gone = [];
  const problems = [];
  let changed = !tracker;

  let unreadable = 0;
  for (const link of LINKS) {
    const read = reads[link.path] ?? { unknown: "not read" };
    const record = next.links[link.path];
    if (read.unknown) {
      unreadable++;
      continue; // a failed read is no evidence: the record stays
    }
    if (read.gone) {
      if (!record) continue; // never seen: nothing to report, and nothing to record
      const runs = Math.min((record.goneRuns ?? 0) + 1, config.goneRuns);
      if (runs !== record.goneRuns) {
        record.goneRuns = runs;
        changed = true;
      }
      if (runs === config.goneRuns && !record.goneReported) {
        record.goneReported = true;
        if (!baseline) gone.push({ link, record, why: read.gone });
      }
      continue;
    }
    // it leads somewhere
    if (!record) {
      next.links[link.path] = { target: read.target, firstSeen: config.today };
      changed = true;
      continue;
    }
    for (const key of ["goneRuns", "goneReported"]) {
      if (key in record) {
        delete record[key];
        changed = true;
      }
    }
    if (record.target !== read.target) {
      if (!baseline) moved.push({ link, from: record.target, to: read.target });
      record.target = read.target;
      record.changedOn = config.today;
      changed = true;
    }
  }
  // The watch runs several times a day, and a day without an answer counts once.
  if (unreadable === LINKS.length) {
    const days = next.shortLinkProblem ?? 0;
    if (
      days < config.linkFailureDays &&
      next.shortLinkProblemOn !== config.today
    ) {
      next.shortLinkProblem = days + 1;
      next.shortLinkProblemOn = config.today;
      changed = true;
    }
    if (next.shortLinkProblem >= config.linkFailureDays)
      problems.push(
        `None of the ${LINKS.length} aka.ms short links could be read for ${next.shortLinkProblem} days in a row (${reads[LINKS[0].path]?.unknown ?? "unknown error"}). The links cannot be watched until this is fixed.`,
      );
  } else if (next.shortLinkProblem) {
    delete next.shortLinkProblem;
    delete next.shortLinkProblemOn;
    changed = true;
  }

  // the feed
  const fresh = [];
  if (feed?.error) {
    const days = next.feed.problem ?? 0;
    if (days < config.feedFailureDays && next.feed.problemOn !== config.today) {
      next.feed.problem = days + 1;
      next.feed.problemOn = config.today;
      changed = true;
    }
    if (next.feed.problem >= config.feedFailureDays)
      problems.push(
        `The community blog feed could not be read for ${next.feed.problem} days in a row (${feed.error}). The short links are still watched; remove the feed from scripts/data-days-watch.mjs (or set FEED_URL=off) if the site blocks the runner for good.`,
      );
  } else if (feed?.posts) {
    if (next.feed.problem) {
      next.feed.problem = 0;
      delete next.feed.problemOn;
      changed = true;
    }
    const known = new Set(next.posts.map((post) => post.id));
    const newest = Math.max(
      0,
      ...next.posts.map((post) => Date.parse(post.pubDate)),
    );
    for (const post of feed.posts) {
      if (known.has(post.id)) continue;
      const why = relevance(post);
      const tooOld =
        newest > 0 &&
        Date.parse(post.pubDate) < newest - config.oldPostDays * 86400000;
      // a post far older than the newest known one is a stale snapshot, not news
      if (tooOld) continue;
      next.posts.push({
        id: post.id,
        title: post.title,
        link: post.link,
        pubDate: post.pubDate,
        matched: why !== null,
      });
      changed = true;
      if (why && !baseline) fresh.push({ ...post, why });
    }
    next.posts.sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate));
    next.posts.length = Math.min(next.posts.length, MAX_TRACKED_POSTS);
  }
  if (changed) next.lastSynced = config.today;
  return {
    tracker: next,
    moved,
    gone,
    posts: fresh,
    problems,
    changed,
    baseline,
  };
}

/** The title and the body of the issue for what changed, or null when there is nothing to report. */
export function buildReport({ moved, gone, posts }, page) {
  if (moved.length + gone.length + posts.length === 0) return null;
  const round = moved.some((m) => m.link.kind === "round");
  const parts = [];
  if (moved.length)
    parts.push(
      `short link${moved.length > 1 ? "s" : ""} moved (${moved.map((m) => m.link.path.replace(/^dd\//, "")).join(", ")})`,
    );
  if (gone.length)
    parts.push(
      `short link${gone.length > 1 ? "s" : ""} gone (${gone.map((g) => g.link.path.replace(/^dd\//, "")).join(", ")})`,
    );
  if (posts.length)
    parts.push(`${posts.length} new post${posts.length > 1 ? "s" : ""}`);
  const title = `Data Days: ${parts.join(", ")}`.slice(0, 200);

  const lines = [`## Data Days watch`, ""];
  lines.push(
    round
      ? "A **round link** moved: Microsoft pointed the Data Days short links at new pages. That is usually a new round."
      : "Something about the Data Days programme changed.",
    "",
    page.line,
    "",
  );
  if (moved.length) {
    lines.push("### Short links that lead somewhere else", "");
    lines.push(
      "| Short link | What it is | Was | Now |",
      "| --- | --- | --- | --- |",
    );
    for (const m of moved) {
      lines.push(
        `| \`aka.ms/${m.link.path}\` | ${plain(m.link.label)} | ${linked(m.from, m.from.replace(/^https?:\/\//, ""))} | ${linked(m.to, m.to.replace(/^https?:\/\//, ""))} |`,
      );
    }
    lines.push("");
  }
  if (gone.length) {
    lines.push("### Short links that stopped redirecting", "");
    for (const g of gone)
      lines.push(
        `- \`aka.ms/${g.link.path}\` (${plain(g.link.label)}): ${plain(g.why)} on two runs in a row. It used to lead to ${linked(g.record.target, g.record.target)}.`,
      );
    lines.push("");
  }
  if (posts.length) {
    lines.push("### New posts on the Fabric Community blog", "");
    for (const post of posts) {
      lines.push(
        `- ${linked(post.link, post.title)} (${post.pubDate.slice(0, 10)}, matched: ${plain(post.why)})`,
        `  > ${plain(post.text, 300)}`,
      );
    }
    lines.push("");
  }
  lines.push(
    "### What to do",
    "",
    "The community pages block scripts, so open them in a browser. Nothing here is verified.",
    "",
  );
  if (page.live === false) {
    lines.push(
      "- [ ] Open the new pages and read the offer: exams, discount, dates, request deadline, terms, countries, how vouchers are sent.",
      '- [ ] Bring the page back: restore `voucherCategory`, `voucherEnds` (the last day to request, from the official source), `lastUpdated`, remove the "This offer has ended" caution, add the request buttons, and rewrite the offers, steps, terms and schedule. The sidebar entry returns by itself.',
      "- [ ] Check the Voucher FAQ and the learning collection links.",
    );
  } else {
    lines.push(
      "- [ ] Open each moved link and compare it with the links on the page (`aka.ms/dd/...` cards and buttons, the terms, the schedule).",
      "- [ ] If the offer or its dates changed, update the page text and `voucherEnds`.",
    );
  }
  lines.push(
    "",
    "The runbook is `docs/monitors/data-days-watch.md`. This issue is only a heads-up: the tracker already records what was reported.",
  );
  return { title, body: lines.join("\n") };
}

async function run() {
  const config = settings();
  const output = (key, value) =>
    appendFileSync(config.githubOutput, `${key}=${value}\n`);
  output("changes_found", "false");
  output("baseline_updated", "false");
  output("extraction_failed", "false");

  let tracker;
  try {
    tracker = readTracker(config.trackerFile);
  } catch (error) {
    console.error(error.message);
    writeFileSync(
      config.errorFile,
      `Data Days Watch cannot read its tracker: ${error.message}.\n\nRestore src/data_files/data-days-watch.json from git, or delete it to start again (the next run records a silent baseline).\n`,
    );
    output("extraction_failed", "true");
    process.exit(1);
  }

  const reads = {};
  for (const link of LINKS) {
    reads[link.path] = await readLink(link, config);
    await sleep(Number(process.env.FETCH_DELAY_MS ?? 300));
  }
  let feed = null;
  if (config.feedUrl !== "off") {
    const answer = await request(config.feedUrl, config, { readBody: true });
    if (answer.error) feed = { error: answer.error };
    else if (answer.status !== 200) feed = { error: `HTTP ${answer.status}` };
    else {
      const posts = parseFeed(answer.body);
      feed =
        posts && posts.length >= 3
          ? { posts }
          : { error: "the answer is not an RSS feed with posts" };
    }
  }

  const result = evaluate({ tracker, reads, feed, config });
  for (const link of LINKS) {
    const read = reads[link.path];
    console.log(
      `aka.ms/${link.path}: ${read.target ?? (read.gone ? `gone (${read.gone})` : `unread (${read.unknown})`)}`,
    );
  }
  console.log(
    feed?.posts
      ? `feed: ${feed.posts.length} posts read`
      : feed
        ? `feed: ${feed.error}`
        : "feed: off",
  );

  if (result.problems.length > 0) {
    writeFileSync(
      config.errorFile,
      `${result.problems.join("\n\n")}\n\nThe tracker and the issue handling are not affected. See docs/monitors/data-days-watch.md.\n`,
    );
    output("extraction_failed", "true");
  }

  const report = result.baseline
    ? null
    : buildReport(result, pageState(config.pageFile));
  if (report) {
    writeFileSync(config.reportFile, `${report.body}\n`);
    output("changes_found", "true");
    output("issue_title", report.title);
  }
  if (result.baseline && result.changed)
    console.log("Baseline recorded silently (no issue).");

  if (result.changed) {
    mkdirSync(dirname(config.trackerFile), { recursive: true });
    writeFileSync(
      config.trackerFile,
      `${JSON.stringify(result.tracker, null, 2)}\n`,
    );
    output("baseline_updated", "true");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await run();
