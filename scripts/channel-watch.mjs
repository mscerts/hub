#!/usr/bin/env node
/**
 * YouTube Channel Watch: the newest videos of the YouTube channels in src/data_files/watched-channels.json (edited by
 * hand), read from each channel's public RSS feed (Atom, the 15 newest videos). ONE GitHub issue per run reports the
 * new videos that are worth a card on an exam page:
 *   - exam videos: the title names an exam code or says study cram, exam prep, certification and the like;
 *   - topic videos: a product or feature named in the title is named in a skill line of the current study guide of
 *     an exam the hub has a page for (src/data_files/study-guide-history/), so the issue suggests those exams and
 *     quotes the skill lines.
 *   - other videos: everything else that is not news, listed briefly so that a useful video no guide names is not lost.
 * News formats (weekly and monthly updates, event summaries, Tech in Five, Shorts) are recorded without an alert.
 * Runbook: docs/monitors/channel-watch.md.
 *
 *   node scripts/channel-watch.mjs
 *
 * Env (defaults in brackets): FEED_BASE_URL [https://www.youtube.com/feeds/videos.xml], WATCH_FILE
 * [src/data_files/watched-channels.json], TRACKER_FILE [src/data_files/channel-videos.json], HISTORY_DIR
 * [src/data_files/study-guide-history], DOCS_DIR [src/content/docs], ARCHIVE_DIR [src/content/archive], REPORT_FILE [/tmp/channel-watch-report.md], ERROR_FILE
 * [/tmp/channel-watch-error.md], GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, FETCH_ATTEMPTS [3], RETRY_BASE_MS [2000],
 * MAX_RETRY_AFTER_MS [60000], FETCH_TIMEOUT_MS [30000], MAX_FEED_BYTES [2000000], MIN_FEED_ITEMS [3],
 * MAX_NEW_VIDEOS [10], MAX_TRACKED_VIDEOS [100], OLD_VIDEO_DAYS [30], DEFINITE_FAILURE_DAYS [2],
 * FETCH_FAILURE_DAYS [4], REMINDER_DAYS [7], FORCE_BASELINE, TODAY (YYYY-MM-DD, tests).
 *
 * Outputs (GITHUB_OUTPUT): changes_found (an issue to open, its text in REPORT_FILE and its title in issue_title),
 * baseline_updated (the tracker was rewritten), extraction_failed (the failure issue is due, its text in ERROR_FILE),
 * feed_problem (a feed has been unreadable long enough: the run ends red) and feed_read (every feed was read and
 * nothing failed: the only run that may close the failure issue).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { appendStepSummary, warnLoud, writeOutput } from "./lib/actions.mjs";
import { EXAM_AREAS } from "./lib/areas.mjs";
import { retryDelayMs } from "./lib/retry.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const int = (value, fallback) => {
  const n = Number(value);
  return value !== undefined && value !== "" && Number.isInteger(n) && n >= 0
    ? n
    : fallback;
};

export function config(env = process.env) {
  return {
    feedBaseUrl:
      env.FEED_BASE_URL || "https://www.youtube.com/feeds/videos.xml",
    watchFile:
      env.WATCH_FILE || join(root, "src/data_files/watched-channels.json"),
    trackerFile:
      env.TRACKER_FILE || join(root, "src/data_files/channel-videos.json"),
    historyDir:
      env.HISTORY_DIR || join(root, "src/data_files/study-guide-history"),
    docsDir: env.DOCS_DIR || join(root, "src/content/docs"),
    archiveDir: env.ARCHIVE_DIR || join(root, "src/content/archive"),
    reportFile: env.REPORT_FILE || "/tmp/channel-watch-report.md",
    errorFile: env.ERROR_FILE || "/tmp/channel-watch-error.md",
    outputFile: env.GITHUB_OUTPUT || "",
    summaryFile: env.GITHUB_STEP_SUMMARY || "",
    fetchAttempts: Math.max(1, int(env.FETCH_ATTEMPTS, 3)),
    retryBaseMs: int(env.RETRY_BASE_MS, 2000),
    maxRetryAfterMs: int(env.MAX_RETRY_AFTER_MS, 60000),
    fetchTimeoutMs: int(env.FETCH_TIMEOUT_MS, 30000),
    maxFeedBytes: int(env.MAX_FEED_BYTES, 2000000),
    minFeedItems: int(env.MIN_FEED_ITEMS, 3),
    maxNewVideos: int(env.MAX_NEW_VIDEOS, 10),
    maxTrackedVideos: Math.max(1, int(env.MAX_TRACKED_VIDEOS, 100)),
    oldVideoDays: int(env.OLD_VIDEO_DAYS, 30),
    definiteFailureDays: Math.max(1, int(env.DEFINITE_FAILURE_DAYS, 2)),
    fetchFailureDays: Math.max(1, int(env.FETCH_FAILURE_DAYS, 4)),
    reminderDays: Math.max(1, int(env.REMINDER_DAYS, 7)),
    forceBaseline: env.FORCE_BASELINE === "1" || env.FORCE_BASELINE === "true",
    today: env.TODAY || "",
  };
}

// --- What counts as an exam video ------------------------------------------------------------------------------

// An exam code, also with a non-breaking hyphen (U+2011) as some titles have.
const CODE_RE = /\b([A-Z]{2,3})[-‑](\d{3,4})\b/g;
// The words that make a title about an exam. Plain words on purpose: a video reported for nothing costs a glance,
// a missed study cram costs an outdated page. RELEVANCE_RE is the only place they are defined.
export const RELEVANCE_RE =
  /\b(?:study cram|exam cram|cram|exam prep|exams?|certifications?|certified|study (?:guide|playlist|list))\b/i;

/** The exam codes a title names, in order, each once. */
export function examCodes(text) {
  const codes = [];
  for (const match of String(text ?? "").matchAll(CODE_RE)) {
    const code = `${match[1]}-${match[2]}`;
    if (!codes.includes(code)) codes.push(code);
  }
  return codes;
}

// Formats that are news, not study material: never reported, whatever they mention.
export const NEWS_RE =
  /\b(?:weekly update|monthly update|ai update|azure update|infrastructure update|state of the union|ask me anything|AMA)\b|\b(?:tech in five|ctrl shift)\b|\b(?:ignite|build|inspire)\s+\d{4}\b/i;

/** Whether a title is about an exam, and why: `{ exam, codes, terms }`. */
export function classify(title) {
  const codes = examCodes(title);
  const terms = [
    ...new Set(
      [...String(title ?? "").matchAll(new RegExp(RELEVANCE_RE, "gi"))].map(
        (match) => match[0].toLowerCase(),
      ),
    ),
  ];
  return { exam: codes.length > 0 || terms.length > 0, codes, terms };
}

// --- Topic videos: the study guides ------------------------------------------------------------------------------

// Words that cannot start or end a phrase: function words and the words of video titles ("overview", "deep dive").
const STOP = new Set(
  `a an and or the of to in on for with by from at as is are be your my our what why how when where who it its this that
these those vs versus overview deep dive update updates new top ten five three 3 5 10 guide walkthrough understanding
using use getting started beginner beginners introduction intro part v2 v3 now really more about everyone anyone you
care act need should can do not no just quick look looking simplify simplified improved flexible large scale very
free`.split(/\s+/),
);
// Words that appear in many skill lines without naming a product: a phrase needs at least one other word.
const GENERIC = new Set(
  `azure microsoft windows m365 365 security secure data ai cloud network networking storage management manage identity
resource resources access app apps application applications solution solutions service services gateway files file
monitor monitoring capabilities features feature options option resiliency resilience reliability isolated isolation
private public premium standard performance optimization architecture design designing deployment deploy changes model
models agent agents copilot account accounts group groups policy policies hosting server servers linux virtual machine
machines sql database databases logs log types type organization organizations things tips principles every`.split(
    /\s+/,
  ),
);
// Words that are capitalised in a skill line without being a product name of their own.
const BRANDS = new Set(["azure", "microsoft", "windows", "365", "m365"]);
// A product name (capitalised in the skill line) may be named in up to MAX_WORD_EXAMS guides as one word and up to
// MAX_PHRASE_EXAMS as a phrase. A plain lowercase phrase ("availability zones") counts only when it is rare, in up to
// MAX_PLAIN_PHRASE_EXAMS guides; a plain lowercase word never does ("default" and "compliant" matched skills that have
// nothing to do with the video). When nothing else matches, such a word is still a hint ("passkeys") if it is in no
// more than MAX_HINT_EXAMS guides.
export const MAX_WORD_EXAMS = 5;
export const MAX_PHRASE_EXAMS = 12;
export const MAX_PLAIN_PHRASE_EXAMS = 3;
export const MAX_HINT_EXAMS = 3;

const titleWords = (title) =>
  String(title ?? "")
    .replace(/[^\p{L}\p{N}+#.\- ]/gu, " ")
    .split(/\s+/)
    .map((word) => word.replace(/^[.\-]+|[.\-]+$/g, ""))
    .filter(Boolean);
const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The skill lines of the current study guide of every exam that has a hub page: `[{ code, lines }]`. The audience
 * profile and the "Skills measured as of" headings are left out.
 */
export function loadGuides(historyDir, pages) {
  const guides = [];
  if (!existsSync(historyDir)) return guides;
  for (const name of readdirSync(historyDir).sort()) {
    const code = name.replace(/\.json$/, "");
    const page = pages.get(code);
    if (!page || page.archived) continue;
    let versions;
    try {
      versions = JSON.parse(
        readFileSync(join(historyDir, name), "utf8"),
      ).versions;
    } catch {
      continue;
    }
    const latest = Array.isArray(versions) ? versions.at(-1) : null;
    if (!Array.isArray(latest?.lines)) continue;
    let audience = false;
    const lines = [];
    for (const line of latest.lines) {
      if (/^#{2,4} /.test(line)) audience = /audience profile/i.test(line);
      if (audience || /^## Skills measured/i.test(line)) continue;
      if (/^#{2,4} /.test(line) || line.startsWith("- "))
        lines.push(line.replace(/^[-#\s]+/, "").trim());
    }
    if (lines.length) guides.push({ code, lines });
  }
  return guides;
}

/**
 * The phrases of a title worth looking up: 1 to 4 words, not starting or ending with a stop word, not all generic.
 * Each is lower case; `titlePhrases.forms` (a Map) keeps the words as the title writes them.
 */
export function titlePhrases(title) {
  const forms = new Map();
  const words = titleWords(title);
  const out = [];
  for (let n = 4; n >= 1; n--) {
    for (let i = 0; i + n <= words.length; i++) {
      const part = words.slice(i, i + n);
      const lower = part.map((w) => w.toLowerCase());
      if (STOP.has(lower[0]) || STOP.has(lower.at(-1))) continue;
      if (lower.every((w) => STOP.has(w) || GENERIC.has(w))) continue;
      if (n === 1 && !(part[0].length >= 3 && /^\p{Lu}/u.test(part[0])))
        continue;
      const phrase = lower.join(" ");
      if (!out.includes(phrase)) {
        out.push(phrase);
        forms.set(phrase, part);
      }
    }
  }
  out.forms = forms;
  return out;
}

const allCaps = (word) =>
  /\p{Lu}/u.test(word) && word === word.toUpperCase() && word.length > 1;

/**
 * How a skill line names a phrase: "name" when it holds it as whole words and (for fewer than three words) one of its
 * words that is not a brand is capitalised there and is not the first word of the line, "plain" when it holds it as
 * whole words otherwise, null when it does not hold it.
 */
function namedIn(line, phrase, titleForm = []) {
  let plain = null;
  const re = new RegExp(
    `(?<![\\p{L}\\p{N}])${escapeRe(phrase).replace(/ /g, "\\s+")}s?(?![\\p{L}\\p{N}])`,
    "giu",
  );
  for (const match of line.matchAll(re)) {
    if (phrase.split(" ").length >= 3) return "name";
    const words = match[0].split(/\s+/);
    // A word in capitals in the line (AKS, but also the SQL keyword DEFAULT) names a product only when the title
    // writes it in capitals too.
    const proper = words.some(
      (word, i) =>
        /^\p{Lu}/u.test(word) &&
        !BRANDS.has(word.toLowerCase()) &&
        !(match.index === 0 && i === 0) &&
        (!allCaps(word) || allCaps(titleForm[i] ?? "")),
    );
    if (proper) return "name";
    plain = "plain";
  }
  return plain;
}

/**
 * The exams whose study guide names a product of the title: `[{ code, phrases, lines }]`, strongest first (longest
 * phrase, then the number of phrases). A phrase named in too many guides says nothing about an exam and is dropped.
 */
export function topicMatches(title, guides) {
  const hits = new Map();
  const phrases = titlePhrases(title);
  for (const phrase of phrases) {
    const form = phrases.forms.get(phrase);
    const named = [];
    const plain = [];
    for (const guide of guides) {
      const kinds = guide.lines.map((line) => namedIn(line, phrase, form));
      const pick = (kind) =>
        guide.lines.filter((_line, i) => kinds[i] === kind);
      if (kinds.includes("name"))
        named.push({ code: guide.code, lines: pick("name") });
      else if (kinds.includes("plain"))
        plain.push({ code: guide.code, lines: pick("plain") });
    }
    const multi = phrase.includes(" ");
    let exams = named;
    if (exams.length > (multi ? MAX_PHRASE_EXAMS : MAX_WORD_EXAMS)) exams = [];
    const plainLimit = multi ? MAX_PLAIN_PHRASE_EXAMS : 0;
    if (plain.length && named.length + plain.length <= plainLimit)
      exams = [...exams, ...plain];
    if (!exams.length) continue;
    for (const { code, lines } of exams) {
      const hit = hits.get(code) ?? { code, phrases: [], lines: [] };
      // A shorter phrase inside a longer one already found adds nothing.
      if (!hit.phrases.some((p) => ` ${p} `.includes(` ${phrase} `))) {
        hit.phrases.push(phrase);
        for (const line of lines)
          if (!hit.lines.includes(line)) hit.lines.push(line);
      }
      hits.set(code, hit);
    }
  }
  const size = (hit) =>
    Math.max(...hit.phrases.map((p) => p.split(" ").length));
  return [...hits.values()].sort(
    (a, b) =>
      size(b) - size(a) ||
      b.phrases.length - a.phrases.length ||
      (a.code < b.code ? -1 : 1),
  );
}

/**
 * The guides that hold a single word of the title, for a title that matches no guide: `[{ word, exams: [{ code, lines }] }]`.
 * One lowercase word says little ("upgrade" is also in a skill about Business Central), so only words of a few guides
 * count, and they are listed as a hint, never as a suggestion.
 */
export function wordHints(title, guides) {
  const hints = [];
  for (const word of titlePhrases(title)) {
    if (word.includes(" ")) continue;
    const exams = guides
      .map(({ code, lines }) => ({
        code,
        lines: lines.filter((line) => namedIn(line, word)),
      }))
      .filter((exam) => exam.lines.length > 0);
    if (exams.length > 0 && exams.length <= MAX_HINT_EXAMS)
      hints.push({ word, exams });
  }
  return hints;
}

/**
 * What a video is for the hub: `{ kind: "exam" | "topic" | "news" | "other", codes, terms, matches }`, and `hints` for
 * the kind "other" (`wordHints`).
 */
export function videoKind(video, guides) {
  const why = classify(video.title);
  if (video.short || NEWS_RE.test(video.title))
    return { kind: "news", ...why, matches: [] };
  if (why.exam) return { kind: "exam", ...why, matches: [] };
  const matches = topicMatches(video.title, guides);
  if (matches.length) return { kind: "topic", ...why, matches };
  return {
    kind: "other",
    ...why,
    matches,
    hints: wordHints(video.title, guides),
  };
}

// --- The feed ---------------------------------------------------------------------------------------------------

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export function decodeXml(text) {
  return String(text ?? "").replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi,
    (whole, hex, dec, name) => {
      if (name) return ENTITIES[name.toLowerCase()];
      const point = hex ? parseInt(hex, 16) : Number(dec);
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : whole;
    },
  );
}

const tag = (block, name) => {
  const match = new RegExp(
    `<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}\\s*>`,
    "i",
  ).exec(block);
  return match
    ? decodeXml(match[1].replace(/<!\[CDATA\[|\]\]>/g, "")).trim()
    : "";
};

/**
 * The videos of a channel feed: `{ ok, channelId, title, videos: [{ id, title, published }], reason }`. `ok` is
 * false for a document that is not a YouTube channel feed.
 */
export function parseFeed(xml) {
  const text = String(xml ?? "");
  if (!/<feed\b[^>]*xmlns="http:\/\/www\.w3\.org\/2005\/Atom"/i.test(text))
    return { ok: false, videos: [], reason: "not an Atom feed" };
  const head = text.split(/<entry\b/i)[0];
  const channelId = tag(head, "yt:channelId");
  const videos = [];
  for (const match of text.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry\s*>/gi)) {
    const id = tag(match[1], "yt:videoId");
    const title = tag(match[1], "title");
    const published = tag(match[1], "published");
    if (
      !/^[\w-]{11}$/.test(id) ||
      !title ||
      Number.isNaN(Date.parse(published))
    )
      continue;
    const short =
      /<link\b[^>]*href="https?:\/\/(?:www\.)?youtube\.com\/shorts\//i.test(
        match[1],
      );
    videos.push({
      id,
      title,
      published: new Date(published).toISOString(),
      short,
    });
  }
  return { ok: true, channelId, title: tag(head, "title"), videos, reason: "" };
}

async function fetchFeed(cfg, channelId) {
  const url = `${cfg.feedBaseUrl}?channel_id=${encodeURIComponent(channelId)}`;
  let last = { kind: "transient", reason: "not fetched" };
  for (let attempt = 1; attempt <= cfg.fetchAttempts; attempt++) {
    let retryAfter = null;
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(cfg.fetchTimeoutMs),
        headers: {
          "User-Agent":
            "msfthub-channel-watch (+https://github.com/mscerts/hub)",
        },
      });
      if (response.ok) {
        const body = await response.text();
        if (Buffer.byteLength(body) > cfg.maxFeedBytes)
          return {
            kind: "definite",
            reason: `the feed is larger than ${cfg.maxFeedBytes} bytes`,
          };
        const feed = parseFeed(body);
        if (!feed.ok) return { kind: "definite", reason: feed.reason };
        // The feed's own header writes the id without its "UC" prefix (its entries write it in full).
        if (
          feed.channelId &&
          feed.channelId.replace(/^UC/, "") !== channelId.replace(/^UC/, "")
        )
          return {
            kind: "definite",
            reason: `the feed is of another channel (${feed.channelId})`,
          };
        if (feed.videos.length < cfg.minFeedItems)
          return {
            kind: "definite",
            reason: `the feed has ${feed.videos.length} usable videos, fewer than ${cfg.minFeedItems}`,
          };
        return { kind: "ok", feed };
      }
      // YouTube's feeds answer 404 and 5xx now and then for a channel that exists: both are transient.
      last = { kind: "transient", reason: `HTTP ${response.status}` };
      retryAfter = response.headers.get("retry-after");
      if (![404, 408, 429].includes(response.status) && response.status < 500) {
        // 401, 403 and the like: retrying now changes nothing, the next run tries again.
        return last;
      }
    } catch (error) {
      last = {
        kind: "transient",
        reason:
          error?.name === "TimeoutError"
            ? "timeout"
            : String(error?.message ?? error),
      };
    }
    if (attempt < cfg.fetchAttempts)
      await new Promise((done) =>
        setTimeout(
          done,
          retryDelayMs({
            attempt,
            retryAfter,
            baseMs: cfg.retryBaseMs,
            maxMs: cfg.maxRetryAfterMs,
          }),
        ),
      );
  }
  return last;
}

// --- Files ------------------------------------------------------------------------------------------------------

/** The watch list: `[{ id, name, url }]`. Throws on a list that is not usable. */
export function readWatchList(file) {
  const data = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(data?.channels) || data.channels.length === 0)
    throw new Error(
      `${file}: "channels" must be a list with at least one channel`,
    );
  const seen = new Set();
  for (const channel of data.channels) {
    if (!/^UC[\w-]{22}$/.test(channel?.id ?? ""))
      throw new Error(
        `${file}: "${channel?.id}" is not a YouTube channel id (UC followed by 22 characters)`,
      );
    if (typeof channel.name !== "string" || !channel.name.trim())
      throw new Error(`${file}: channel ${channel.id} has no name`);
    if (seen.has(channel.id))
      throw new Error(`${file}: channel ${channel.id} is listed twice`);
    seen.add(channel.id);
  }
  return data.channels;
}

/** The tracker, or a new one. Throws on a tracker that is not usable. */
export function readTracker(file) {
  if (!existsSync(file)) return { lastSynced: null, channels: {} };
  const data = JSON.parse(readFileSync(file, "utf8"));
  if (
    !data ||
    typeof data.channels !== "object" ||
    Array.isArray(data.channels)
  )
    throw new Error(`${file}: "channels" must be an object`);
  for (const [id, entry] of Object.entries(data.channels)) {
    if (!Array.isArray(entry?.videos))
      throw new Error(`${file}: channel ${id} has no "videos" list`);
    if (!Number.isInteger(entry.problem ?? 0))
      throw new Error(`${file}: channel ${id} has a bad "problem" counter`);
  }
  return data;
}

/** The exam pages of the hub: code -> `{ area, archived }`. */
export function hubPages(docsDir, archiveDir) {
  const pages = new Map();
  for (const [dir, archived] of [
    [docsDir, false],
    [archiveDir, true],
  ]) {
    for (const area of EXAM_AREAS) {
      const folder = join(dir, area);
      if (!existsSync(folder)) continue;
      for (const name of readdirSync(folder)) {
        const match = /^([A-Z]{2,3}-\d{3,4})\.mdx$/.exec(name);
        if (match && !pages.has(match[1]))
          pages.set(match[1], { area, archived });
      }
    }
  }
  return pages;
}

// --- The report -------------------------------------------------------------------------------------------------

/** Text from a feed made safe for an issue: no Markdown, HTML, @mentions or #123 / GH-123 references. */
export function plain(text) {
  return String(text ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\`*_[\]<>|~]/g, (c) => `\\${c}`)
    .replace(/@/g, "@​")
    .replace(/#(?=\d)/g, "#​")
    .replace(/\b([A-Za-z]{2,3})-(\d+)/g, (_m, a, b) => `${a}​-${b}`);
}

const day = (iso) => String(iso).slice(0, 10);

export function issueTitle(videos) {
  const clip = (text, n) =>
    text.length > n ? `${text.slice(0, n - 1)}…` : text;
  const clean = (v) => String(v.title).replace(/\s+/g, " ").trim();
  if (videos.length === 1)
    return clip(`New video to review: ${clean(videos[0])}`, 200);
  const head = `New videos to review (${videos.length}): `;
  const names = videos.slice(0, 2).map(clean).join("; ");
  const more = videos.length > 2 ? ` +${videos.length - 2} more` : "";
  return clip(`${head}${names}${more}`, 200);
}

// The most exams and skill lines one topic video lists in the issue.
export const MAX_SUGGESTED_EXAMS = 6;
const MAX_QUOTED_LINES = 2;

const pageOf = (code, pages) => {
  const page = pages.get(code);
  if (!page) return "no hub page";
  return page.archived
    ? `archived page /certs/archive/${page.area}/${code.toLowerCase()}/ (a retired exam)`
    : `hub page /certs/${page.area}/${code.toLowerCase()}/ (Videos tab)`;
};

export function buildReport(found, pages) {
  const exams = found.filter((f) => f.why.kind === "exam");
  const topics = found.filter((f) => f.why.kind === "topic");
  const others = found.filter((f) => f.why.kind === "other");
  const lines = [
    "New videos on the YouTube channels the hub watches (`src/data_files/watched-channels.json`) that may deserve a card on an exam page. Nothing here is verified: watch the video and read the exam's study guide before a card goes on a page.",
    "",
  ];
  const head = ({ channel, video }) => [
    `### ${plain(video.title)}`,
    "",
    `- **Video:** https://www.youtube.com/watch?v=${video.id}`,
    `- **Channel:** ${plain(channel.name)}`,
    `- **Published:** ${day(video.published)}`,
  ];
  if (exams.length)
    lines.push(
      "## Exam videos",
      "",
      "The title names an exam or says study cram, exam prep or certification.",
      "",
    );
  for (const item of exams) {
    lines.push(...head(item));
    if (item.why.terms.length)
      lines.push(`- **Matched:** ${item.why.terms.map(plain).join(", ")}`);
    for (const code of item.why.codes)
      lines.push(`- **${plain(code)}:** ${pageOf(code, pages)}`);
    lines.push("");
  }
  if (topics.length)
    lines.push(
      "## Topic videos",
      "",
      "A product or feature in the title is named in a skill line of the current study guide of these exams. The suggestions come from words, not from the video: check that the video teaches the skill.",
      "",
    );
  for (const item of topics) {
    lines.push(...head(item), "- **Suggested exams:**");
    for (const match of item.why.matches.slice(0, MAX_SUGGESTED_EXAMS)) {
      lines.push(
        `  - **${plain(match.code)}** (${match.phrases.map(plain).join(", ")}): ${pageOf(match.code, pages)}`,
      );
      for (const skill of match.lines.slice(0, MAX_QUOTED_LINES))
        lines.push(`    - skill: ${plain(skill)}`);
    }
    const rest = item.why.matches.length - MAX_SUGGESTED_EXAMS;
    if (rest > 0)
      lines.push(`  - and ${rest} more exam(s) with a weaker match`);
    lines.push("");
  }
  if (others.length) {
    lines.push(
      "## Other videos",
      "",
      "Not news, but the check found no product or feature of the title in the study guides. It only compares words, so a guide can still cover the topic: a card is fine where the video teaches a skill of an exam. A hint below a video is a single word that a study guide has too, often in another sense.",
      "",
    );
    for (const { video, why } of others) {
      lines.push(
        `- ${plain(video.title)} (${day(video.published)}): https://www.youtube.com/watch?v=${video.id}`,
      );
      for (const { word, exams: named } of why.hints ?? [])
        for (const { code, lines: skills } of named)
          lines.push(
            `  - hint, "${plain(word)}": **${plain(code)}**, ${pageOf(code, pages)}, skill: ${plain(skills[0])}`,
          );
    }
    lines.push("");
  }
  lines.push(
    "### What to do",
    "",
    "- [ ] Watch each video and decide which exam pages it belongs on (`docs/monitors/channel-watch.md` > Working the list).",
    "- [ ] Add the card on the Videos tab (`AGENTS.md` > Exam Page Anatomy), titled and described like the other cards of the creator, or replace an older card that the video supersedes.",
    "- [ ] Close this issue. Nothing needs to be dismissed: every video is recorded and is not reported again.",
    "",
  );
  return lines.join("\n");
}

// --- The run ----------------------------------------------------------------------------------------------------

function merge(known, fresh, max) {
  const byId = new Map(known.map((v) => [v.id, v]));
  for (const v of fresh) if (!byId.has(v.id)) byId.set(v.id, v);
  return [...byId.values()]
    .sort((a, b) =>
      a.published < b.published
        ? 1
        : a.published > b.published
          ? -1
          : a.id < b.id
            ? -1
            : 1,
    )
    .slice(0, max);
}

export async function run(cfg = config(), { now = new Date() } = {}) {
  const out = {
    changes_found: false,
    baseline_updated: false,
    extraction_failed: false,
    feed_problem: false,
    feed_read: false,
    issue_title: "",
  };
  const summary = ["## YouTube Channel Watch", ""];
  const finish = (errors = []) => {
    if (errors.length) {
      out.extraction_failed = true;
      writeFileSync(
        cfg.errorFile,
        `${errors.join("\n\n")}\n\nRunbook: docs/monitors/channel-watch.md\n`,
      );
      summary.push("", ...errors.map((e) => `- ${e}`));
    }
    writeOutput(cfg.outputFile, out);
    appendStepSummary(cfg.summaryFile, `${summary.join("\n")}\n`);
    return out;
  };

  let channels;
  let tracker;
  try {
    channels = readWatchList(cfg.watchFile);
    tracker = readTracker(cfg.trackerFile);
  } catch (error) {
    return finish([
      `The watch list or the tracker cannot be read: ${error.message}. Nothing was written.`,
    ]);
  }
  const today = cfg.today || now.toISOString().slice(0, 10);
  const pages = hubPages(cfg.docsDir, cfg.archiveDir);
  const guides = loadGuides(cfg.historyDir, pages);
  const next = { lastSynced: tracker.lastSynced, channels: {} };
  const found = [];
  const errors = [];
  let changed = false;
  let allRead = true;

  for (const channel of channels) {
    const before = tracker.channels[channel.id];
    const entry = {
      name: channel.name,
      problem: before?.problem ?? 0,
      ...(before?.problemOn ? { problemOn: before.problemOn } : {}),
      videos: before?.videos ?? [],
    };
    next.channels[channel.id] = entry;
    if (before && before.name !== channel.name) changed = true;
    const read = await fetchFeed(cfg, channel.id);
    if (read.kind !== "ok") {
      allRead = false;
      // The check runs several times a day, and a bad day counts once, however
      // many runs fail on it.
      const counted = entry.problemOn !== today;
      if (counted) {
        entry.problem += 1;
        entry.problemOn = today;
        changed = true;
      }
      const threshold =
        read.kind === "definite"
          ? cfg.definiteFailureDays
          : cfg.fetchFailureDays;
      const message = `${channel.name} (${channel.id}): the feed could not be used (${read.reason}), ${entry.problem} day(s) in a row.`;
      console.log(message);
      summary.push(`- ${plain(message)}`);
      if (entry.problem >= threshold) {
        out.feed_problem = true;
        if (counted && (entry.problem - threshold) % cfg.reminderDays === 0)
          errors.push(message);
      }
      continue;
    }
    if (entry.problem !== 0) {
      entry.problem = 0;
      delete entry.problemOn;
      changed = true;
    }
    const known = new Set(entry.videos.map((v) => v.id));
    const fresh = read.feed.videos.filter((v) => !known.has(v.id));
    const baseline = cfg.forceBaseline || !before;
    if (!baseline && fresh.length > cfg.maxNewVideos) {
      errors.push(
        `${channel.name} (${channel.id}): ${fresh.length} new videos in one read, more than MAX_NEW_VIDEOS (${cfg.maxNewVideos}). That points to a changed feed, not news; nothing was written. If the videos are real, run the workflow with force_baseline ticked.`,
      );
      return finish(errors);
    }
    const newest = entry.videos.reduce(
      (max, v) => (v.published > max ? v.published : max),
      "",
    );
    const cutoff = newest
      ? Date.parse(newest) - cfg.oldVideoDays * 86400000
      : -Infinity;
    for (const video of fresh) {
      const why = videoKind(video, guides);
      const record = {
        id: video.id,
        title: video.title,
        published: video.published,
        kind: why.kind,
      };
      video.kind = why.kind;
      const reportable = why.kind !== "news";
      if (baseline) {
        if (reportable)
          summary.push(
            `- baseline, not reported (${why.kind}): ${plain(video.title)} (${day(video.published)})`,
          );
        continue;
      }
      // A video much older than the newest one known is an old video made public again, not a release.
      if (cfg.oldVideoDays > 0 && Date.parse(video.published) < cutoff) {
        summary.push(
          `- older than the newest known video by more than ${cfg.oldVideoDays} days, recorded only: ${plain(video.title)}`,
        );
        continue;
      }
      if (reportable) found.push({ channel, video: record, why });
      else
        summary.push(
          `- new, recorded only (${why.kind}): ${plain(video.title)} (${day(video.published)})`,
        );
    }
    if (fresh.length) {
      entry.videos = merge(
        entry.videos,
        fresh.map(({ id, title, published, kind }) => ({
          id,
          title,
          published,
          kind: kind ?? "other",
        })),
        cfg.maxTrackedVideos,
      );
      changed = true;
      next.lastSynced = now.toISOString();
    }
    console.log(
      `${channel.name}: ${read.feed.videos.length} videos in the feed, ${fresh.length} new${baseline ? " (baseline)" : ""}.`,
    );
  }
  // A channel taken off the watch list leaves the tracker.
  if (Object.keys(tracker.channels).some((id) => !next.channels[id]))
    changed = true;

  if (found.length) {
    // Exam videos first, then topic videos, then the rest; oldest first within each, as they were published.
    const rank = { exam: 0, topic: 1, other: 2 };
    found.sort(
      (a, b) =>
        rank[a.why.kind] - rank[b.why.kind] ||
        (a.video.published < b.video.published ? -1 : 1),
    );
    out.changes_found = true;
    out.issue_title = issueTitle(found.map((f) => f.video));
    writeFileSync(cfg.reportFile, buildReport(found, pages));
    summary.push(
      `- reported: ${found.map((f) => plain(f.video.title)).join("; ")}`,
    );
  }
  if (changed) {
    writeFileSync(cfg.trackerFile, `${JSON.stringify(next, null, 2)}\n`);
    out.baseline_updated = true;
  }
  out.feed_read = allRead && errors.length === 0;
  return finish(errors);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    await run();
  } catch (error) {
    warnLoud(`YouTube Channel Watch failed: ${error?.stack ?? error}`);
    process.exitCode = 1;
  }
}
