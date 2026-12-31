// The shared news loader of the feeds and the news timeline: every dated,
// public item of the hub as plain `NewsItem`s: blog posts, exam lifecycle
// and study guide changes, voucher updates, resource digests and external
// publications. Deterministic: descending pubDate with a GUID tie-break, no
// future dates, and every item carries a real, past date. An item stays for
// good: the study guide changes come from the recorded versions, and the
// daily publisher records what a badge or a voucher page no longer says later.
import { getCollection } from "astro:content";
import { SITE } from "@data/constants";
import { examStatuses } from "@data/exam-status.mjs";
import betaExams from "@data/beta-exams.json";
import newsNotes from "@data/news-notes.json";
import retiringExams from "@data/retiring-exams.json";
import rssPublications from "@data/rss-publications.json";
import { calendarEntries, calendarFile } from "@utils/exam-calendar.mjs";
import { guideChangeLog } from "@utils/guide-change.mjs";
import {
  buildRssXml,
  credentialEvents,
  examCodesIn,
  examEvents,
  examPages,
  feedLastBuildDate,
  guideChangeEvents,
  publicationArticleEvents,
  publicationDigestEvents,
  sortItems,
  voucherEvents,
} from "@utils/rss-updates.mjs";

export interface NewsAddition {
  url: string;
  title: string;
  pages: string[];
}

export interface NewsItem {
  guid: string;
  title: string;
  description: string;
  /** Internal links stay relative; external links are absolute. */
  link: string;
  pubDate: Date;
  category: string;
  tags?: string[];
  publisher?: string;
  /** What the title of somebody else's article does not say, in our own words. */
  note?: string;
  additions?: NewsAddition[];
  /** The codes of the exams it is about, in capitals. */
  exams: string[];
}

/** An exam the News page can be narrowed to: every exam with a page, also an archived one. */
export interface NewsExam {
  code: string;
  name?: string;
  page: string;
  archived: boolean;
}

const siteUrlOf = (site?: URL): string =>
  (site ?? new URL(SITE.url)).toString().replace(/\/$/, "");

const publishedIds = async (collection: "docs" | "archive") =>
  (await getCollection(collection, ({ data }) => data.draft !== true)).map(
    ({ id }) => id,
  );

const getVouchers = () =>
  getCollection("docs", ({ id }) => id.startsWith("vouchers/"));

async function collectNews(
  site?: URL,
): Promise<{ items: NewsItem[]; posts: unknown[]; exams: NewsExam[] }> {
  const siteUrl = siteUrlOf(site);
  const posts = (
    await getCollection("blog", ({ data }) => data.draft !== true)
  ).sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
  const docs = await getCollection("docs");
  const archive = await getCollection("archive");
  const now = new Date();
  const docsIds = await publishedIds("docs");
  const archiveIds = await publishedIds("archive");
  const examNames = Object.fromEntries(
    [...archive, ...docs]
      .filter(
        ({ id, data }) =>
          data.draft !== true &&
          data.examName &&
          // four digits: a potential exam (DP-1000)
          /^[a-z]{2,3}-\d{3,4}$/.test(id.split("/").pop() ?? ""),
      )
      .map(({ id, data }) => [
        id.split("/").pop()!.toUpperCase(),
        data.examName,
      ]),
  );
  const vouchers = await getVouchers();

  const events = sortItems([
    ...examEvents({
      statuses: examStatuses,
      betaExams: betaExams.exams,
      retiringExams: retiringExams.exams,
      recorded: rssPublications.exams,
      docsIds,
      archiveIds,
      names: examNames,
      now,
    }),
    ...guideChangeEvents({
      changeLog: guideChangeLog,
      docsIds,
      archiveIds,
      now,
    }),
    ...voucherEvents(vouchers, now, {
      recorded: rssPublications.offers,
      archiveIds,
    }),
    ...publicationDigestEvents(rssPublications.digests, now),
    ...credentialEvents(rssPublications.notices, now, retiringExams.exams),
    ...publicationArticleEvents(rssPublications.articles, now, newsNotes),
  ]);

  const items: NewsItem[] = [
    // The blog posts keep their feed identity: absolute permalink GUIDs and
    // links (preserved from the original /rss.xml), with their own category.
    ...posts.map((post) => ({
      guid: `${siteUrl}/news/${post.id}/`,
      title: post.data.title,
      description: post.data.description,
      link: `${siteUrl}/news/${post.id}/`,
      pubDate: post.data.pubDate,
      category: "Hub news",
      tags: post.data.tags,
      exams: examCodesIn(post.data.title, post.data.description),
    })),
    ...events.map((event) => ({
      guid: event.guid,
      title: event.title,
      description: event.description,
      link: event.link,
      pubDate: event.pubDate,
      category: event.category,
      publisher: event.publisher,
      note: event.note,
      additions: event.additions,
      exams: event.exams,
    })),
  ];
  // the page of a retired exam has the name in its description ("... for Exam AZ-800: <name>, retired <day>.")
  const archivedNames = Object.fromEntries(
    archive.flatMap(({ data }) => {
      const [, code, name] =
        /Exam ([A-Z]{2,3}-\d{3,4}): (.+?), retired /.exec(
          data.description ?? "",
        ) ?? [];
      return code ? [[code, name]] : [];
    }),
  );
  const exams = [...examPages(docsIds, archiveIds)]
    .map(([code, page]) => ({
      code,
      name: examNames[code] ?? archivedNames[code],
      page,
      archived: page.startsWith("/certs/archive/"),
    }))
    .sort((a, b) => (a.code < b.code ? -1 : 1));
  return { items: sortItems(items), posts, exams };
}

/**
 * Every news item of the hub: blog posts and dated public events in feed
 * order (deterministic, newest first, GUID tie-break, duplicates collapsed).
 * `site` absolutizes the blog permalinks; without it they fall back to the
 * configured site URL, so the GUIDs are the same either way.
 */
export async function getNewsItems(site?: URL): Promise<NewsItem[]> {
  return (await collectNews(site)).items;
}

/** The exams that have a feed of their own, and that the News page can be narrowed to. */
export async function getNewsExams(): Promise<NewsExam[]> {
  return (await collectNews()).exams;
}

/** The dates of the exams and the voucher offers as a file for calendar apps. */
export async function getExamCalendar(site?: URL): Promise<string> {
  const now = new Date();
  const entries = calendarEntries({
    retiringExams: retiringExams.exams,
    changeLog: guideChangeLog,
    vouchers: await getVouchers(),
    docsIds: await publishedIds("docs"),
    archiveIds: await publishedIds("archive"),
    now,
  });
  return calendarFile(entries, { siteUrl: siteUrlOf(site), now });
}

/** The feed's lastBuildDate: the newest post (its updatedDate wins) or event, deterministic in UTC. */
export async function getNewsLastBuildDate(site?: URL): Promise<Date> {
  const { items, posts } = await collectNews(site);
  return feedLastBuildDate(posts, items, new Date());
}

/** The whole RSS channel of the news items, for `selfHref` ("/rss.xml" or "/news/rss"). */
export function newsFeedXml({
  site,
  selfHref,
  items,
  lastBuildDate,
  title = SITE.title,
  description = SITE.description,
  link,
}: {
  title?: string;
  description?: string;
  link?: string;
  site?: URL;
  selfHref: string;
  items: NewsItem[];
  lastBuildDate: Date;
}): string {
  return buildRssXml({
    siteUrl: siteUrlOf(site),
    selfHref,
    items,
    lastBuildDate,
    title,
    description,
    link,
  });
}

/** The feed for one endpoint in a single pass over the collections. */
export async function getNewsFeed(
  site: URL | undefined,
  selfHref: string,
): Promise<string> {
  const { items, posts } = await collectNews(site);
  return newsFeedXml({
    site,
    selfHref,
    items,
    lastBuildDate: feedLastBuildDate(posts, items, new Date()),
  });
}
