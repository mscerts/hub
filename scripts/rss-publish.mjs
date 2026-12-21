#!/usr/bin/env node
/**
 * Publish the daily RSS feed data (src/data_files/rss-publications.json).
 *
 * The site's RSS feed (src/pages/rss.xml.ts) is built from this tracker at
 * build time; this script keeps it current on a daily schedule, with no
 * network access and no install. OFFICIAL_VIDEO_DIR holds optional scheduled
 * collections. The other inputs come from the checkout. It runs from the
 * repository root (the workflow checks main out with full history).
 *
 * Two sources, each with its own cadence:
 *
 * 1. New external resources of the exam and lab pages. On SUNDAYS (UTC) it
 *    calls `review(repo, { from, to })` of scripts/resource-digest.mjs, the
 *    additions between the recorded `resourceSha` baseline and HEAD, read
 *    straight out of the object database (no checkout, no worktree). The
 *    baseline is verified to be an ancestor of HEAD before anything runs. A
 *    Sunday with additions records ONE digest {date, additions:
 *    [{url, title, pages}]} (at most MAX_DIGESTS of them, newest first) and
 *    advances `resourceSha` to HEAD; a Sunday without additions changes
 *    nothing. The digest is idempotent per date: a digest for a day that is
 *    already recorded is never duplicated and the sha never moves twice for
 *    one day.
 * 2. New certification news from the Skills Hub Watch's tracker
 *    (src/data_files/skills-hub-posts.json, metadata only, no article text).
 *    Only posts the tracker flagged relevant (`matched: true`) whose title
 *    passes the strong classifier `isCertificationTitle` of
 *    scripts/lib/cert-news.mjs (a real exam code, a Microsoft Certified or
 *    GitHub Certified announcement, or a whole certification word; isolated
 *    "beta", "badge", "roundup", "discount" and "retirement" are rejected)
 *    and whose id is a real https techcommunity.microsoft.com article URL
 *    with a parseable publication date of TODAY or earlier become articles;
 *    the id is used verbatim. Posts that matched only inside the article
 *    text have no certification title and are skipped, and every skip is
 *    said in the job summary. The articles carry
 *    {id, date, title, url, publisher} and never full text.
 * 3. John Savill's exam videos, from the YouTube Channel Watch's tracker
 *    (src/data_files/channel-videos.json, optional: a checkout without the
 *    file simply publishes no videos). Only the John Savill channel
 *    (UCpIn7ox7j7bH_OFj7tYouOQ), only videos the tracker recorded as
 *    `kind: "exam"` whose title also passes `isCertificationTitle`, and only
 *    a validated 11-character YouTube id with a parseable publication date
 *    of TODAY or earlier. The URL is the canonical watch link the exam
 *    pages use (https://www.youtube.com/watch?v=<id>); the publisher is the
 *    channel's name and the category is "Videos". Weekly news, topic and
 *    other videos are never published, and no feed is ever fetched: the
 *    videos come only from the tracker the Channel Watch already wrote.
 *
 * The two article lists are combined with `dedupeArticles` of
 * scripts/lib/cert-news.mjs (deduped by stable id, canonical URL or
 * headline plus URL, newest first) before the MAX_ARTICLES cap, so the
 * Skills Hub posts and the videos share one cap and never duplicate each
 * other. Titles carry no em dash in the tracker: a spaced one becomes a
 * comma, an unspaced one a colon (sanitizeTitle).
 *
 * A run with nothing new writes nothing, so a quiet day produces no commit.
 * The run never writes timestamps of its own into the tracker. A
 * `resourceSha` that is not a commit of the checkout (or not an ancestor of
 * HEAD), or a tracker that cannot be read, stops the run with a non-zero
 * exit and no write: a broken state is never published. If no trustworthy
 * article exists, the article import is skipped (with the reason in the
 * summary) and the digest work still runs.
 *
 * Env (all optional): RSS_PUBLICATIONS_FILE, SKILLS_HUB_POSTS_FILE,
 * CHANNEL_VIDEOS_FILE, TODAY (YYYY-MM-DD, for the tests only), GITHUB_OUTPUT,
 * GITHUB_STEP_SUMMARY. Writes the GITHUB_OUTPUT keys `published`,
 * `baseline_updated`, `digest_added` and `articles_added` (true/false).
 *
 * Offline tests: tests/scripts/rss-publish.test.mjs (scratch repositories and
 * synthetic trackers; no network, no build).
 */

import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { appendStepSummary, writeOutput } from "./lib/actions.mjs";
import { dedupeArticles, isCertificationTitle } from "./lib/cert-news.mjs";
import { review } from "./resource-digest.mjs";
import { channels, discoveries, officialVideos } from "./lib/official-news.mjs";
import { hubPages } from "./channel-watch.mjs";

const HEX40 = /^[0-9a-f]{40}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Whether `value` is a real UTC calendar day: YYYY-MM-DD in shape AND a day
 * that exists (the roundtrip through Date catches 2027-13-01, 2027-02-30
 * and friends, which the shape alone lets through).
 */
export function isRealDate(value) {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

// Paths default to the working directory (the checkout root on the runner),
// so the tests can point everything at scratch repositories with env.
const repo = process.cwd();
const PUBLICATIONS_FILE =
  process.env.RSS_PUBLICATIONS_FILE ||
  join(repo, "src/data_files/rss-publications.json");
const POSTS_FILE =
  process.env.SKILLS_HUB_POSTS_FILE ||
  join(repo, "src/data_files/skills-hub-posts.json");
const CHANNEL_FILE =
  process.env.CHANNEL_VIDEOS_FILE ||
  join(repo, "src/data_files/channel-videos.json");
const TODAY_FILE = process.env.TODAY; // YYYY-MM-DD; for the tests only
const OUTPUT_FILE = process.env.GITHUB_OUTPUT;
const SUMMARY_FILE = process.env.GITHUB_STEP_SUMMARY;

/** A run keeps at most this many weekly digests and articles. */
export const MAX_DIGESTS = 12;
export const MAX_ARTICLES = 30;

/**
 * The only host a Skills Hub article may come from, strict: https, exactly
 * this hostname (a lookalike subdomain such as
 * techcommunity.microsoft.com.evil.example is refused). The id is used
 * verbatim as the article's URL; nothing is ever rewritten.
 */
const SKILLS_HUB_HOST = "techcommunity.microsoft.com";

/** The John Savill channel of the YouTube Channel Watch's tracker. */
export const CHANNEL_ID = "UCpIn7ox7j7bH_OFj7tYouOQ";
const CHANNEL_PUBLISHER = "John Savill's Technical Training";
const VIDEO_CATEGORY = "Videos";
/** A real YouTube video id: exactly 11 characters of the id alphabet. */
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * Displayed titles carry no em dash: a spaced one becomes a comma and an
 * unspaced one a colon, so the feed reads naturally without the dash.
 */
export function sanitizeTitle(title) {
  return title
    .replace(/ \u2014 /g, ", ")
    .replace(/(\S)\u2014(\S)/g, "$1: $2")
    .replace(/\u2014/g, ": ");
}

const PUBLISHER = "Microsoft Skills Hub";

/** The UTC day the run happens on, or TODAY when the tests supply it. */
function today() {
  if (TODAY_FILE) {
    if (!isRealDate(TODAY_FILE)) {
      throw new Error(
        `TODAY must be a real YYYY-MM-DD day, not "${TODAY_FILE}"`,
      );
    }
    return TODAY_FILE;
  }
  return new Date().toISOString().slice(0, 10);
}

function git(args) {
  return execFileSync("git", args, {
    cwd: repo,
    encoding: "utf8",
    maxBuffer: 1 << 26,
  });
}

/** The 40-hex commit id of the checkout's HEAD. */
function headOf() {
  return git(["rev-parse", "HEAD"]).trim();
}

/** Whether `sha` names a commit of this checkout, without guessing. */
function commitExists(sha) {
  git(["rev-parse", "--quiet", "--verify", `${sha}^{commit}`]);
}

/** Whether `sha` is an ancestor of `head` (the baseline must be behind us). */
function checkAncestry(sha, head) {
  try {
    git(["merge-base", "--is-ancestor", sha, head]);
  } catch (error) {
    if (error.status === 1) {
      throw new Error(
        `resourceSha ${sha} is not an ancestor of HEAD ${head}; the baseline must be behind the checkout`,
      );
    }
    throw new Error(
      `git merge-base failed for ${sha} ${head} (exit ${error.status ?? "?"})`,
    );
  }
}

/** The publications tracker, validated against its shape. */
export function readPublications(file) {
  let raw;
  try {
    raw = readFileSync(file, "utf8");
  } catch (error) {
    throw new Error(
      `cannot read the publications tracker ${file}: ${error.message}`,
    );
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `the publications tracker ${file} is not valid JSON: ${error.message}`,
    );
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(`the publications tracker ${file} is not an object`);
  }
  if (!HEX40.test(data.resourceSha ?? "")) {
    throw new Error(
      `the publications tracker ${file} has no 40-hex resourceSha`,
    );
  }
  for (const key of ["digests", "articles"]) {
    if (!Array.isArray(data[key])) {
      throw new Error(`the publications tracker ${file} has no ${key} array`);
    }
  }
  return data;
}

/** The UTC day (YYYY-MM-DD) of an RSS pubDate, or null when it does not parse. */
export function dateOf(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

/** The verbatim https techcommunity.microsoft.com URL of an article id, else null. */
function parseHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.hostname.toLowerCase() === SKILLS_HUB_HOST
      ? value
      : null;
  } catch {
    return null;
  }
}

/**
 * The trustworthy Skills Hub articles: {id, date, title, url, publisher},
 * newest first, deduped by id, at most MAX_ARTICLES of them. A post
 * qualifies when the tracker flagged it relevant (`matched: true`), its
 * title passes the strong certification classifier, its id is a real
 * techcommunity.microsoft.com https URL and its pubDate parses to a day of
 * TODAY or earlier (a future date is never published). Returns
 * { articles, skipped }, where skipped counts why posts were dropped. A
 * corrupt tracker throws instead.
 */
export function articlesFrom(posts, day) {
  if (!posts || typeof posts !== "object" || !Array.isArray(posts.posts)) {
    throw new Error("the Skills Hub tracker has no posts array");
  }
  const byId = new Map();
  const skipped = {
    unmatched: 0,
    unclassified: 0,
    notUrl: 0,
    undated: 0,
    future: 0,
  };
  for (const post of posts.posts) {
    if (!post || typeof post !== "object") continue;
    const id = typeof post.id === "string" ? post.id : "";
    const url = parseHttpsUrl(id);
    if (!url) {
      skipped.notUrl += 1;
      continue;
    }
    const title = typeof post.title === "string" ? post.title.trim() : "";
    if (post.matched !== true || !title) {
      skipped.unmatched += 1;
      continue;
    }
    if (!isCertificationTitle(title)) {
      // The strong classifier, not a loose term list, decides. Includes the
      // posts that matched only inside the article text: with no
      // certification title of their own there is nothing trustworthy to
      // show in the feed.
      skipped.unclassified += 1;
      continue;
    }
    const date = dateOf(post.pubDate);
    if (!date) {
      skipped.undated += 1;
      continue;
    }
    if (day && date > day) {
      // Never publish a day that has not happened yet.
      skipped.future += 1;
      continue;
    }
    if (!byId.has(id)) {
      byId.set(id, {
        id,
        date,
        title: sanitizeTitle(title),
        url,
        publisher: PUBLISHER,
      });
    }
  }
  const articles = [...byId.values()].sort((a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? -1 : 1,
  );
  return { articles: articles.slice(0, MAX_ARTICLES), skipped };
}

/**
 * John Savill's exam videos of the channel tracker: {id, date, title, url,
 * publisher, category: "Videos"}, newest first, deduped by video id. Only
 * the John Savill channel is read, only `kind: "exam"` videos whose title
 * also passes the strong classifier, and only a validated 11-character
 * YouTube id with a publication date of TODAY or earlier. The URL is the
 * canonical watch link the exam pages use; no feed is fetched and nothing
 * is guessed. A tracker of the wrong shape throws; a tracker without the
 * channel yields no videos (skipped.missing says so).
 */
export function videosFrom(tracker, day) {
  if (
    !tracker ||
    typeof tracker !== "object" ||
    !tracker.channels ||
    typeof tracker.channels !== "object" ||
    Array.isArray(tracker.channels)
  ) {
    throw new Error("the channel tracker has no channels object");
  }
  const entry = tracker.channels[CHANNEL_ID];
  const skipped = {
    notExam: 0,
    unclassified: 0,
    badId: 0,
    undated: 0,
    future: 0,
  };
  if (!entry || typeof entry !== "object" || !Array.isArray(entry.videos)) {
    return { videos: [], skipped, missing: true };
  }
  const publisher =
    typeof entry.name === "string" && entry.name.trim()
      ? entry.name.trim()
      : CHANNEL_PUBLISHER;
  const byId = new Map();
  for (const video of entry.videos) {
    if (!video || typeof video !== "object") continue;
    if (video.kind !== "exam") {
      // Weekly news, topic and other videos are never published.
      skipped.notExam += 1;
      continue;
    }
    const id = typeof video.id === "string" ? video.id : "";
    if (!YOUTUBE_ID.test(id)) {
      skipped.badId += 1;
      continue;
    }
    const title = typeof video.title === "string" ? video.title.trim() : "";
    if (!title || !isCertificationTitle(title)) {
      skipped.unclassified += 1;
      continue;
    }
    const date = dateOf(video.published);
    if (!date) {
      skipped.undated += 1;
      continue;
    }
    if (day && date > day) {
      skipped.future += 1;
      continue;
    }
    if (!byId.has(id)) {
      byId.set(id, {
        id,
        date,
        title: sanitizeTitle(title),
        url: `https://www.youtube.com/watch?v=${id}`,
        publisher,
        category: VIDEO_CATEGORY,
      });
    }
  }
  const videos = [...byId.values()].sort((a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? -1 : 1,
  );
  return { videos, skipped };
}

/** The digests of the tracker, validated one by one (a corrupt entry fails). */
function validateDigests(digests, file) {
  for (const digest of digests) {
    if (
      !digest ||
      typeof digest !== "object" ||
      !isRealDate(digest.date ?? "") ||
      !Array.isArray(digest.additions)
    ) {
      throw new Error(
        `the publications tracker ${file} has a digest without a real date or additions`,
      );
    }
    for (const addition of digest.additions) {
      if (
        !addition ||
        typeof addition !== "object" ||
        typeof addition.url !== "string" ||
        typeof addition.title !== "string" ||
        !Array.isArray(addition.pages)
      ) {
        throw new Error(
          `the publications tracker ${file} has a malformed digest addition`,
        );
      }
    }
  }
}

function snapshot(sha) {
  const read = (name) =>
    JSON.parse(git(["show", `${sha}:src/data_files/${name}.json`]));
  return {
    skills: read("applied-skills-cache"),
    content: read("learn-content-watch"),
    courses: read("learn-courses"),
    retirements: read("retiring-exams"),
  };
}

function main() {
  const day = today();
  const head = headOf();
  const data = readPublications(PUBLICATIONS_FILE);
  validateDigests(data.digests, PUBLICATIONS_FILE);

  const baseline = data.resourceSha;
  commitExists(baseline);
  checkAncestry(baseline, head);

  const next = {
    resourceSha: baseline,
    ...(data.newsSha && {
      newsSha: data.newsSha,
      newsDay: data.newsDay,
      notices: data.notices,
    }),
    digests: data.digests,
    articles: data.articles,
  };
  const notes = [];
  const outputs = {
    published: "false",
    baseline_updated: "false",
    digest_added: "false",
    articles_added: "false",
  };

  // 1. The weekly digest: Sundays (UTC) only, additions since the baseline.
  if (new Date(`${day}T00:00:00Z`).getUTCDay() === 0) {
    if (data.digests.some((digest) => digest.date === day)) {
      notes.push(
        `A digest for ${day} is already recorded; nothing was added again.`,
      );
    } else {
      const record = review(repo, { from: baseline, to: head });
      if (record.additions.length === 0) {
        notes.push(
          `Sunday ${day}: no new external resources between ${baseline.slice(0, 12)} and ${head.slice(0, 12)}; no digest and no baseline move.`,
        );
      } else {
        next.digests = [
          { date: day, additions: record.additions },
          ...data.digests,
        ].slice(0, MAX_DIGESTS);
        next.resourceSha = head;
        outputs.digest_added = "true";
        outputs.baseline_updated = "true";
        notes.push(
          `Sunday ${day}: ${record.additions.length} new external resource${record.additions.length === 1 ? "" : "s"} since ${baseline.slice(0, 12)}; digest recorded and resourceSha advanced to ${head.slice(0, 12)}.`,
        );
      }
    }
  } else {
    notes.push(
      `${day} is not a Sunday (UTC); the resource digest is computed on Sundays only.`,
    );
  }

  // 2. The articles of the Skills Hub tracker, metadata only.
  let posts;
  try {
    posts = JSON.parse(readFileSync(POSTS_FILE, "utf8"));
  } catch (error) {
    throw new Error(
      `cannot read the Skills Hub tracker ${POSTS_FILE}: ${error.message}`,
    );
  }
  const { articles: hubArticles, skipped } = articlesFrom(posts, day);
  const counts = `${skipped.unmatched} not relevant, ${skipped.unclassified} without a certification title, ${skipped.notUrl} not a real techcommunity.microsoft.com https URL, ${skipped.undated} without a readable date, ${skipped.future} dated after today`;

  // 3. John Savill's exam videos, from the Channel Watch's tracker when the
  // checkout has one (it is optional: no file, no videos, no failure).
  let videos = [];
  let videoNote = null;
  if (existsSync(CHANNEL_FILE)) {
    let channel;
    try {
      channel = JSON.parse(readFileSync(CHANNEL_FILE, "utf8"));
    } catch (error) {
      throw new Error(
        `cannot read the channel tracker ${CHANNEL_FILE}: ${error.message}`,
      );
    }
    const picked = videosFrom(channel, day);
    videos = picked.videos;
    if (picked.missing) {
      videoNote = `The channel tracker does not know the John Savill channel (${CHANNEL_ID}); no videos were added.`;
    } else {
      const videoCounts = `${picked.skipped.notExam} not exam videos, ${picked.skipped.unclassified} without a certification title, ${picked.skipped.badId} without a valid YouTube id, ${picked.skipped.undated} without a readable date, ${picked.skipped.future} dated after today`;
      videoNote = `Videos: ${videos.length} exam video${videos.length === 1 ? "" : "s"} of the John Savill channel (skipped: ${videoCounts}).`;
    }
  } else {
    videoNote = `No channel tracker at ${CHANNEL_FILE}; no videos were added.`;
  }

  const exams = new Set(
    [...hubPages("src/content/docs", "src/content/archive")]
      .filter(([, page]) => !page.archived)
      .map(([code]) => code),
  );
  if (data.newsSha) {
    if (
      !HEX40.test(data.newsSha) ||
      !isRealDate(data.newsDay) ||
      !Array.isArray(data.notices)
    )
      throw new Error("Invalid credential news baseline");
    checkAncestry(data.newsSha, head);
    const found = discoveries(
      { ...snapshot(data.newsSha), day: data.newsDay },
      snapshot(head),
      day,
      exams,
    );
    if (found.length) {
      next.notices = dedupeArticles([...found, ...data.notices]).slice(0, 60);
      next.newsSha = head;
      next.newsDay = day;
      notes.push(`Credential notices: ${found.length}.`);
    }
  }
  const dir = process.env.OFFICIAL_VIDEO_DIR;
  const feeds = [];
  if (dir && existsSync(dir)) {
    for (const run of readdirSync(dir).filter((name) => /^\d+$/.test(name))) {
      const file = join(dir, run, "official-videos.json");
      if (existsSync(file))
        feeds.push(...JSON.parse(readFileSync(file, "utf8")));
    }
  }
  const official = officialVideos(feeds, day, exams);
  const retained = data.articles.filter((a) =>
    [...channels.values()].includes(a.publisher),
  );
  const combined = dedupeArticles([
    ...hubArticles,
    ...videos,
    ...official,
    ...retained,
  ]).slice(0, MAX_ARTICLES);
  if (combined.length === 0) {
    notes.push(
      `No trustworthy certification article and no eligible video (Skills Hub skipped: ${counts}); the article list was left unchanged. ${videoNote}`,
    );
  } else if (JSON.stringify(combined) !== JSON.stringify(next.articles)) {
    next.articles = combined;
    outputs.articles_added = "true";
    notes.push(
      `Articles: ${combined.length} (certification posts and exam videos, deduped and capped at ${MAX_ARTICLES}; Skills Hub skipped: ${counts}). ${videoNote}`,
    );
  } else {
    notes.push(
      `Articles: unchanged (${combined.length} kept, at most ${MAX_ARTICLES}). ${videoNote}`,
    );
  }

  const before = JSON.stringify(data);
  const after = JSON.stringify(next);
  if (before !== after) {
    writeFileSync(PUBLICATIONS_FILE, `${JSON.stringify(next, null, 2)}\n`);
    outputs.published = "true";
  } else {
    notes.push("Nothing changed; the tracker was not rewritten.");
  }

  for (const note of notes) appendStepSummary(SUMMARY_FILE, `- ${note}`);
  writeOutput(OUTPUT_FILE, outputs);
}

// The running check compares real paths: on a machine whose checkout is
// reached through a symlink, argv[1] and import.meta.url name the same file
// with different path prefixes.
const invoked =
  process.argv[1] ===
    pathToFileURL(realpathSync(import.meta.filename)).toString() ||
  process.argv[1] === import.meta.filename;
if (invoked) {
  try {
    main();
  } catch (error) {
    console.error(`rss-publish: ${error.message}`);
    appendStepSummary(SUMMARY_FILE, `rss-publish stopped: ${error.message}`);
    process.exit(1);
  }
}
