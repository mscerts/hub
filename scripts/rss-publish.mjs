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
 * What it publishes stays: the News page keeps every entry.
 *
 * 1. New external resources of the exam and lab pages. On SUNDAYS (UTC), or
 *    on the Monday after for a run that started after midnight, it calls
 *    `review(repo, { from, to })` of scripts/resource-digest.mjs, the
 *    additions between the recorded `resourceSha` baseline and HEAD, read
 *    straight out of the object database (no checkout, no worktree). The
 *    baseline is verified to be an ancestor of HEAD before anything runs. A
 *    week with additions records ONE digest {date, additions:
 *    [{url, title, pages}]} (newest first; from the thirteenth on, MAX_DIGESTS,
 *    only {date, summary} is kept) and advances `resourceSha` to HEAD; a
 *    Sunday without additions changes nothing.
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
 *    {id, date, title, url, publisher} and never full text; one whose day
 *    was corrected also {firstDate}, by which the feeds still know it. The
 *    sentence in our own words that the News page shows under some of them
 *    is not here but in src/data_files/news-notes.json, edited by hand.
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
 * 4. What Microsoft Learn's trackers found since the last comparison
 *    (`discoveries` of scripts/lib/official-news.mjs): each notice once.
 * 5. What a badge or a voucher page says today and no longer says later: the
 *    launches, betas and retirements of the exams (`exams`) and the offers
 *    (`offers`), worked out by src/utils/rss-updates.mjs.
 *
 * The two article lists are combined with `dedupeArticles` of
 * scripts/lib/cert-news.mjs (deduped by stable id, canonical URL or
 * headline plus URL, newest first), so the Skills Hub posts and the videos
 * never duplicate each other. An article whose source no longer lists it
 * stays. Titles carry no em dash in the tracker: a spaced one becomes a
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
import { AREA_BY_PREFIX } from "./lib/areas.mjs";
import {
  discoveries,
  officialVideos,
  withNotices,
} from "./lib/official-news.mjs";
import { hubPages } from "./channel-watch.mjs";
import { parseHubPage } from "./learn-content-watch.mjs";
import { parseFrontmatter } from "./voucher-review-check.mjs";
import {
  digestSummary,
  examFacts,
  recordExams,
  recordOffers,
} from "../src/utils/rss-updates.mjs";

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

/** This many weekly digests keep the list of their resources; an older one keeps its summary. */
export const MAX_DIGESTS = 12;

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
  for (const key of ["digests", "articles", "exams", "offers"]) {
    const optional = key === "exams" || key === "offers";
    if (!Array.isArray(data[key] ?? (optional ? [] : null))) {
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
 * newest first, deduped by id. A post qualifies when the tracker flagged it relevant (`matched: true`), its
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
    // The day the watch read on the post's page: the feed's is that of the last edit.
    const date = isRealDate(post.published)
      ? post.published
      : dateOf(post.pubDate);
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
  return { articles, skipped };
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

/**
 * The articles with `firstDate`, the day an article was first listed under, where
 * its day has changed since (Microsoft edits a post, YouTube moves a video). The
 * feeds name an entry by that day, so a corrected one is not new there again.
 */
export function withFirstDates(articles, listed) {
  const known = new Map(listed.map((article) => [article.id, article]));
  return articles.map(({ firstDate: _, ...article }) => {
    const old = known.get(article.id);
    const first = old?.firstDate ?? old?.date ?? article.date;
    return first === article.date ? article : { ...article, firstDate: first };
  });
}

/** The digests of the tracker, validated one by one (a corrupt entry fails). */
function validateDigests(digests, file) {
  for (const digest of digests) {
    if (
      !digest ||
      typeof digest !== "object" ||
      !isRealDate(digest.date ?? "") ||
      !(Array.isArray(digest.additions) || digest.summary)
    ) {
      throw new Error(
        `the publications tracker ${file} has a digest without a real date or additions`,
      );
    }
    for (const addition of digest.additions ?? []) {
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

/**
 * The Sunday whose digest a run on `day` writes, null on any other day: the day
 * itself, or the day before for a Monday, because GitHub often starts a
 * scheduled run hours late.
 */
export function digestSunday(day) {
  const date = new Date(`${day}T00:00:00Z`);
  const weekday = date.getUTCDay();
  if (weekday > 1) return null;
  date.setUTCDate(date.getUTCDate() - weekday);
  return date.toISOString().slice(0, 10);
}

/** The digests with the list of their resources for the newest MAX_DIGESTS, with their summary for the older ones. */
export const shortenDigests = (digests) =>
  digests.map((digest, index) =>
    index < MAX_DIGESTS || !digest.additions
      ? digest
      : {
          date: digest.date,
          summary: digestSummary(digest.additions, { listed: false }),
        },
  );

/** The trackers of a commit, and which of the exams `waiting` for a practice assessment have a card for it there. */
function snapshot(sha, waiting) {
  const read = (name) =>
    JSON.parse(git(["show", `${sha}:src/data_files/${name}.json`]));
  const content = read("learn-content-watch");
  const codes = waiting ?? content.practiceAssessments.map(({ code }) => code);
  return {
    skills: read("applied-skills-cache"),
    content,
    courses: read("learn-courses"),
    retirements: read("retiring-exams"),
    assessmentCards: new Set(codes.filter((code) => hasAssessment(sha, code))),
  };
}

/** Whether the page of an exam links a practice assessment of its own in a commit. */
function hasAssessment(sha, code) {
  const area = AREA_BY_PREFIX[code.split("-")[0]];
  const path = `src/content/docs/${area}/${code}.mdx`;
  if (!git(["ls-tree", "--name-only", sha, "--", path]).trim()) return false;
  return parseHubPage(git(["show", `${sha}:${path}`]), code, area)
    .hasPracticeCard;
}

/** The launches, betas and retirements on record with what the badges say today; as they are without the badge file. */
async function examRecord(recorded, now) {
  const file = join(repo, "src/data_files/exam-status.mjs");
  if (!existsSync(file)) return recorded;
  const { examStatuses } = await import(pathToFileURL(file).href);
  const examsOf = (name) =>
    JSON.parse(readFileSync(join(repo, `src/data_files/${name}.json`), "utf8"))
      .exams;
  return recordExams(
    recorded,
    examFacts({
      statuses: examStatuses,
      betaExams: examsOf("beta-exams"),
      retiringExams: examsOf("retiring-exams"),
      now,
    }),
  );
}

/** The offers on record with what the voucher pages say today; as they are when there is no voucher page to read. */
function offerRecord(recorded, now) {
  const dir = join(repo, "src/content/docs/vouchers");
  const names = existsSync(dir)
    ? readdirSync(dir).filter((name) => name.endsWith(".mdx"))
    : [];
  if (!names.length) return recorded;
  const dayOf = (value) =>
    isRealDate(value) ? new Date(`${value}T00:00:00Z`) : undefined;
  const pages = names.map((name) => {
    const fields =
      parseFrontmatter(readFileSync(join(dir, name), "utf8")) ?? {};
    return {
      id: `vouchers/${name.slice(0, -4)}`,
      data: {
        title: fields.title,
        draft: fields.draft === "true",
        voucherCategory: fields.voucherCategory,
        voucherStarts: dayOf(fields.voucherStarts),
        voucherEnds: dayOf(fields.voucherEnds),
        lastUpdated: dayOf(fields.lastUpdated),
      },
    };
  });
  return recordOffers(recorded, pages, now);
}

async function main() {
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

  // 1. The weekly digest: the additions since the baseline, once per Sunday.
  const sunday = digestSunday(day);
  if (sunday) {
    if (data.digests.some((digest) => digest.date >= sunday)) {
      notes.push(
        `The digest of Sunday ${sunday} is already recorded; nothing was added again.`,
      );
    } else {
      const record = review(repo, { from: baseline, to: head });
      if (record.additions.length === 0) {
        notes.push(
          `Sunday ${sunday}: no new external resources between ${baseline.slice(0, 12)} and ${head.slice(0, 12)}; no digest and no baseline move.`,
        );
      } else {
        next.digests = shortenDigests([
          { date: day, additions: record.additions },
          ...data.digests,
        ]);
        next.resourceSha = head;
        outputs.digest_added = "true";
        outputs.baseline_updated = "true";
        notes.push(
          `Sunday ${sunday}: ${record.additions.length} new external resource${record.additions.length === 1 ? "" : "s"} since ${baseline.slice(0, 12)}; digest recorded and resourceSha advanced to ${head.slice(0, 12)}.`,
        );
      }
    }
  } else {
    notes.push(
      `${day} is neither a Sunday nor the day after (UTC); the resource digest is weekly.`,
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
  // what the two trackers list is judged anew in every run; the rest stays
  const tracked = new Set(posts.posts.map((post) => post?.id));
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
    for (const video of channel.channels[CHANNEL_ID]?.videos ?? [])
      tracked.add(video?.id);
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
    const last = snapshot(data.newsSha);
    const waiting = last.content.practiceAssessments.map(({ code }) => code);
    const found = discoveries(
      { ...last, day: data.newsDay },
      snapshot(head, waiting),
      day,
      exams,
    ).filter(({ id }) => !data.notices.some((notice) => notice.id === id));
    if (found.length) {
      next.notices = withNotices(found, data.notices);
      notes.push(`Credential notices: ${found.length}.`);
    }
    // the comparison starts anew with what it found, and at least with each digest
    if (found.length || outputs.digest_added === "true") {
      next.newsSha = head;
      next.newsDay = day;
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
  // A source that still lists an entry says its day; the rest stays as it was.
  for (const { id } of official) tracked.add(id);
  const retained = data.articles.filter(({ id }) => !tracked.has(id));
  const combined = withFirstDates(
    dedupeArticles([...hubArticles, ...videos, ...official, ...retained]),
    data.articles,
  );
  if (combined.length === 0) {
    notes.push(
      `No trustworthy certification article and no eligible video (Skills Hub skipped: ${counts}); the article list was left unchanged. ${videoNote}`,
    );
  } else if (JSON.stringify(combined) !== JSON.stringify(next.articles)) {
    next.articles = combined;
    outputs.articles_added = "true";
    notes.push(
      `Articles: ${combined.length} (certification posts and exam videos, deduped; Skills Hub skipped: ${counts}). ${videoNote}`,
    );
  } else {
    notes.push(`Articles: unchanged (${combined.length} kept). ${videoNote}`);
  }

  // 4. What the badges and the voucher pages say today, kept for later.
  const now = new Date(`${day}T00:00:00Z`);
  const record = {
    exams: await examRecord(data.exams ?? [], now),
    offers: offerRecord(data.offers ?? [], now),
  };
  for (const [key, list] of Object.entries(record)) {
    if (!data[key] && !list.length) continue;
    next[key] = list;
    if (JSON.stringify(list) !== JSON.stringify(data[key]))
      notes.push(`Recorded ${key}: ${list.length}.`);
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
    await main();
  } catch (error) {
    console.error(`rss-publish: ${error.message}`);
    appendStepSummary(SUMMARY_FILE, `rss-publish stopped: ${error.message}`);
    process.exit(1);
  }
}
