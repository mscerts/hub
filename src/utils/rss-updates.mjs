// The dated public events of the RSS feed (src/pages/rss.xml.ts): exam
// lifecycle changes, study guide changes and voucher updates, published next
// to the blog posts. Pure and dependency-free: the feed route reads the
// collections and trackers and passes them in, and the tests
// (tests/scripts/rss-updates.test.mjs) run offline without a build.
//
// Every event carries a real, past date (a status `since`, a beta `betaStart`,
// a retirement date, a guide change's effective/seen day, a voucher's
// `lastUpdated`); nothing here invents a date or publishes one from the
// future. GUIDs are stable per event (type + code + day), never per build.
import { isExamStatusVisible } from "../data_files/exam-status.mjs";

export function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/** UTC midnight of a real YYYY-MM-DD day, else null (an invented day is not a date). */
export function isoDay(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const time = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== iso
    ? null
    : time;
}

/** UTC midnight of a Date. */
const utcMidnight = (date) =>
  Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());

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

/** "2026-11-30" -> "November 30, 2026" (the date wording the site uses elsewhere). */
const prettyDate = (iso) => {
  const [year, month, day] = iso.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}, ${year}`;
};

/** A real date at UTC midnight from a Date or a YYYY-MM-DD string, else null. */
const asUtcDay = (value) => {
  if (value instanceof Date)
    return Number.isNaN(value.getTime()) ? null : utcMidnight(value);
  return isoDay(value);
};

/** The stable, non-permalink GUID of one event: the same event always gets the same GUID. */
export function eventGuid(type, key, dateIso) {
  return `urn:msfthub:event:${type}:${String(key).toLowerCase()}:${dateIso}`;
}

const toSet = (ids) => new Set(ids ?? []);

// The eight exam areas (AGENTS.md, Exam Pages). courses/mb-500 and
// labs/power/pl-900 end in an exam code too, but they are not the exam page.
const EXAM_PAGE_ID =
  /^(?:aibusiness|azure|dynamics|github|microsoft365|office|power|security)\/([a-z]{2,3}-\d{3})$/;

/** The exam code (uppercased) of the collection id of an exam page such as "azure/az-800", else null. */
const examCodeOfId = (id) =>
  EXAM_PAGE_ID.exec(String(id ?? ""))?.[1].toUpperCase() ?? null;

/**
 * Where an exam's event points: its published exam page, else its archived
 * page, else null (an event without a valid target is not published).
 */
function examLink(code, area, docs, archive) {
  const id = `${area}/${code.toLowerCase()}`;
  if (docs.has(id)) return `/certs/${id}/`;
  if (archive.has(id)) return `/certs/archive/${id}/`;
  return null;
}

/**
 * One `exams[]` entry of src/data_files/beta-exams.json; only `code` and
 * `betaStart` matter here (an entry without a real `betaStart` is skipped).
 * @typedef {{ code?: string, betaStart?: string, name?: string }} BetaExamEntry
 */

/**
 * One `exams[]` entry of src/data_files/retiring-exams.json; `replacementCode`
 * is optional (an exam can retire without a named replacement).
 * @typedef {{ code?: string, retirementDate?: string, replacementCode?: string, name?: string }} RetiringExamEntry
 */

/**
 * The exam status events of `statuses` ({ area: { CODE: status } }, the shape
 * of `examStatuses`): NEW exams (at their `since` day, while the badge is
 * live), POTENTIAL exams (at their `since` day, the day Microsoft said it is
 * considering them), BETA exams (at the `betaStart` of their beta-exams.json
 * entry) and RETIRED exams (at their retirement-exams.json retirement date, once
 * it has passed; archived pages included). RETIRING has no event until the date
 * has actually passed. Exams without a published or archived page are skipped.
 * @param {{ statuses: Record<string, Record<string, { text?: string, since?: string }>>, betaExams?: BetaExamEntry[], retiringExams?: RetiringExamEntry[], docsIds?: Iterable<string>, archiveIds?: Iterable<string>, names?: Record<string, string | undefined>, now?: Date }} options
 * @returns {Array<{ guid: string, title: string, link: string, pubDate: Date, description: string, category: string }>}
 */
export function examEvents({
  statuses,
  betaExams = [],
  retiringExams = [],
  docsIds,
  archiveIds,
  names,
  now = new Date(),
}) {
  const docs = toSet(docsIds);
  const archive = toSet(archiveIds);
  const today = utcMidnight(now);
  const betaByCode = new Map(
    (betaExams ?? []).map((entry) => [
      String(entry?.code ?? "").toUpperCase(),
      entry,
    ]),
  );
  const retiringByCode = new Map(
    (retiringExams ?? []).map((entry) => [
      String(entry?.code ?? "").toUpperCase(),
      entry,
    ]),
  );
  const events = new Map();
  const add = (event) => {
    if (!events.has(event.guid)) events.set(event.guid, event);
  };

  for (const [area, exams] of Object.entries(statuses ?? {})) {
    for (const [code, status] of Object.entries(exams ?? {})) {
      const upper = code.toUpperCase();
      const link = examLink(upper, area, docs, archive);
      if (!link) continue;
      const text = status?.text;
      if (text === "NEW") {
        const since = isoDay(status.since);
        if (
          since === null ||
          since > today ||
          !isExamStatusVisible(status, now)
        )
          continue;
        const name = names?.[upper];
        add({
          guid: eventGuid("new-exam", upper, status.since),
          title: `Exam ${upper} is now generally available`,
          link,
          pubDate: new Date(since),
          description: name
            ? `Exam ${upper}: ${name} is generally available as of ${status.since}.`
            : `Microsoft launched Exam ${upper} as generally available; the hub recorded it as such on ${prettyDate(status.since)}.`,
          category: "Exams",
        });
      } else if (text === "POTENTIAL") {
        const since = isoDay(status.since);
        if (since === null || since > today) continue;
        const name = names?.[upper];
        // Certification exams have three digits: four are the code of the
        // blueprint survey ("Potential Exam Treatment" in AGENTS.md).
        const doubt = /-\d{4}$/.test(upper)
          ? `, and ${upper} is probably not the real exam code`
          : "";
        add({
          guid: eventGuid("potential-exam", upper, status.since),
          title: `Microsoft is considering a new exam: ${upper}`,
          link,
          pubDate: new Date(since),
          description: `Microsoft said on ${prettyDate(status.since)} that it is considering Exam ${upper}${name ? `: ${name}` : ""}. It is not confirmed${doubt}.`,
          category: "Exams",
        });
      } else if (text === "BETA") {
        const entry = betaByCode.get(upper);
        const start = isoDay(entry?.betaStart);
        if (!entry || start === null || start > today) continue;
        add({
          guid: eventGuid("beta-exam", upper, entry.betaStart),
          title: `Exam ${upper} is now in beta`,
          link,
          pubDate: new Date(start),
          description: entry.name
            ? `Exam ${upper}: ${entry.name} opened its beta period on ${prettyDate(entry.betaStart)}.`
            : `Exam ${upper} opened its beta period on ${prettyDate(entry.betaStart)}.`,
          category: "Beta exams",
        });
      } else if (text === "RETIRED") {
        const entry = retiringByCode.get(upper);
        const retired = isoDay(entry?.retirementDate);
        if (!entry || retired === null || retired >= today) continue;
        const replacement = entry.replacementCode
          ? ` Its replacement is Exam ${entry.replacementCode}.`
          : "";
        add({
          guid: eventGuid("retired-exam", upper, entry.retirementDate),
          title: `Exam ${upper} has retired`,
          link,
          pubDate: new Date(retired),
          description: entry.name
            ? `Exam ${upper}: ${entry.name} retired on ${prettyDate(entry.retirementDate)}.${replacement}`
            : `Exam ${upper} retired on ${prettyDate(entry.retirementDate)}.${replacement}`,
          category: "Exams",
        });
      }
    }
  }
  return [...events.values()];
}

/**
 * The study guide change events of the active exams: every published exam
 * page whose `guideChange` state (the banner state of guide-change.mjs) is
 * recent. The pubDate is the change's real effective day (the date the guide
 * states, or the day the hub saw the change). Upcoming notices use the
 * recorded discovery date and identify the future effective date separately;
 * one whose day Microsoft moved says so (`dateNote`). A change Microsoft took
 * back before its day (`withdrawn`) gets a notice of its own, because the
 * feed had announced it.
 */
export function guideChangeEvents({ guideChange, docsIds, now = new Date() }) {
  const docs = toSet(docsIds);
  const today = utcMidnight(now);
  const events = new Map();
  for (const id of [...docs].sort()) {
    const code = examCodeOfId(id);
    if (!code) continue;
    const { state, firstSeen, withdrawn } = guideChange?.(code, now) ?? {};
    const goneOn = isoDay(withdrawn?.seen);
    if (goneOn !== null && goneOn <= today) {
      const guid = eventGuid("guide-withdrawn", code, withdrawn.asOf);
      events.set(guid, {
        guid,
        title: `Exam ${code} study guide does not change on ${prettyDate(withdrawn.asOf)}`,
        link: `/certs/changelog/${code.toLowerCase()}/`,
        pubDate: new Date(goneOn),
        description:
          "Microsoft took the announced version back before it took effect. The skills measured are the same as before the announcement.",
        category: "Study guides",
      });
    }
    const effective = isoDay(state?.effective);
    const seen = isoDay(firstSeen);
    if (
      state?.kind === "upcoming" &&
      effective > today &&
      seen !== null &&
      seen <= today &&
      state.summary
    ) {
      const guid = eventGuid("guide-preview", code, state.effective);
      events.set(guid, {
        guid,
        title: `Exam ${code} study guide changes on ${prettyDate(state.effective)}`,
        link: `/certs/changelog/${code.toLowerCase()}/`,
        pubDate: new Date(seen),
        description: [state.dateNote, state.summary].filter(Boolean).join(" "),
        category: "Study guides",
      });
    }
    if (
      state?.kind !== "recent" ||
      effective === null ||
      effective > today ||
      !state.summary
    )
      continue;
    const guid = eventGuid("guide-change", code, state.effective);
    if (events.has(guid)) continue;
    events.set(guid, {
      guid,
      title: `Study guide changes for Exam ${code}`,
      link: `/certs/${id}/`,
      pubDate: new Date(effective),
      description: state.summary,
      category: "Study guides",
    });
  }
  return [...events.values()];
}

/**
 * The voucher events of the listed, non-draft voucher pages (docs collection
 * entries under `vouchers/`): one at each page's real `lastUpdated` day. A
 * page whose offer has not started yet (`voucherStarts` ahead of today, the
 * start day itself is live) is published as its own upcoming event, and a
 * page whose offer has ended (`voucherEnds` before today, the last day itself
 * is live) is not published. `lastUpdated` counts only when it is a real
 * Date; a boolean or missing one is not an event.
 */
export function voucherEvents(vouchers, now = new Date()) {
  const today = utcMidnight(now);
  const events = new Map();
  for (const entry of vouchers ?? []) {
    const data = entry?.data;
    if (!data || data.draft === true || !data.voucherCategory) continue;
    const updated = asUtcDay(data.lastUpdated);
    if (updated === null || updated > today) continue;
    const ends = asUtcDay(data.voucherEnds);
    if (ends !== null && ends < today) continue;
    const starts = asUtcDay(data.voucherStarts);
    const upcoming = starts !== null && starts > today;
    const slug = String(entry.id ?? "").replace(/^vouchers\//, "");
    if (!slug) continue;
    const dateIso = /** @type {Date} */ (data.lastUpdated)
      .toISOString()
      .slice(0, 10);
    const guid = eventGuid(
      upcoming ? "voucher-upcoming" : "voucher",
      slug,
      dateIso,
    );
    if (events.has(guid)) continue;
    events.set(guid, {
      guid,
      title: upcoming
        ? `Upcoming voucher: ${data.title}`
        : `Voucher: ${data.title}`,
      link: `/certs/vouchers/${slug}/`,
      pubDate: new Date(updated),
      description: data.description ?? "",
      category: "Vouchers",
    });
  }
  return [...events.values()];
}

/**
 * Feed items (blog posts and events alike) in feed order: newest first, ties
 * broken by GUID, so the order never depends on the build. Two items with the
 * same GUID are one event; the first wins.
 */
export function sortItems(items) {
  const seen = new Map();
  for (const item of items ?? []) {
    if (item?.guid && !seen.has(item.guid)) seen.set(item.guid, item);
  }
  return [...seen.values()].sort(
    (a, b) =>
      b.pubDate.valueOf() - a.pubDate.valueOf() ||
      (a.guid < b.guid ? -1 : a.guid > b.guid ? 1 : 0),
  );
}

/** The feed's lastBuildDate: the newest post or event day, deterministic in UTC; `fallback` when the feed is empty. */
export function feedLastBuildDate(posts, events, fallback = new Date()) {
  let newest = null;
  for (const post of posts ?? []) {
    const date = post?.data?.updatedDate ?? post?.data?.pubDate;
    if (date instanceof Date && !Number.isNaN(date.getTime()))
      if (newest === null || date.valueOf() > newest.valueOf()) newest = date;
  }
  for (const event of events ?? []) {
    const date = event?.pubDate;
    if (date instanceof Date && !Number.isNaN(date.getTime()))
      if (newest === null || date.valueOf() > newest.valueOf()) newest = date;
  }
  return newest ?? fallback;
}

/** One event as an RSS `<item>`: a stable non-permalink GUID and an escaped description and category. */
export function eventItemXml(event) {
  return [
    "    <item>",
    `      <title>${escapeXml(event.title)}</title>`,
    `      <link>${escapeXml(event.link)}</link>`,
    `      <guid isPermaLink="false">${escapeXml(event.guid)}</guid>`,
    `      <pubDate>${event.pubDate.toUTCString()}</pubDate>`,
    `      <description>${escapeXml(event.description)}</description>`,
    `      <category>${escapeXml(event.category)}</category>`,
    "    </item>",
  ].join("\n");
}

/**
 * One news item (a blog post or an event, the shape of `NewsItem` in
 * src/utils/news.ts) as an RSS `<item>`. An absolute GUID keeps
 * `isPermaLink="true"` (the blog posts), a `urn:` GUID is a non-permalink
 * event. `tags` render as extra categories beside the item's category.
 */
export function newsItemXml(item) {
  const permalink =
    typeof item.guid === "string" && /^https?:\/\//i.test(item.guid);
  const categories = [
    item.category
      ? `      <category>${escapeXml(item.category)}</category>`
      : "",
    ...(item.tags ?? []).map(
      (tag) => `      <category>${escapeXml(tag)}</category>`,
    ),
  ]
    .filter(Boolean)
    .join("\n");
  return [
    "    <item>",
    `      <title>${escapeXml(item.title)}</title>`,
    `      <link>${escapeXml(item.link)}</link>`,
    `      <guid isPermaLink="${permalink}">${escapeXml(item.guid)}</guid>`,
    `      <pubDate>${item.pubDate.toUTCString()}</pubDate>`,
    `      <description>${escapeXml(item.description)}</description>`,
    categories,
    "    </item>",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

/**
 * The whole RSS channel from news items: `selfHref` is the feed address the
 * reader is on (`/rss.xml` for the legacy endpoint, `/news/rss` for the
 * canonical one), so each endpoint's atom:link names itself. At
 * serialization every item's link is resolved against `siteUrl` (a relative
 * internal link becomes absolute in the XML; an external one stays as it
 * is), so readers never see a bare `/certs/...`; the item objects, with
 * their relative links and `urn:` GUIDs, are left untouched for the news
 * timeline. Pure: the same items, site and day always build the same XML.
 */
export function buildRssXml({
  siteUrl,
  selfHref,
  items,
  lastBuildDate,
  title,
  description,
}) {
  const resolveLink = (link) => {
    try {
      return new URL(link, `${String(siteUrl).replace(/\/$/, "")}/`).href;
    } catch {
      return link;
    }
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(title)}</title>
    <link>${escapeXml(`${siteUrl}/news/`)}</link>
    <description>${escapeXml(description)}</description>
    <language>en-us</language>
    <lastBuildDate>${lastBuildDate.toUTCString()}</lastBuildDate>
    <atom:link href="${escapeXml(`${siteUrl}${selfHref}`)}" rel="self" type="application/rss+xml" />
${(items ?? [])
  .map((item) => newsItemXml({ ...item, link: resolveLink(item.link) }))
  .join("\n")}
  </channel>
</rss>
`;
}

/** An addition worth publishing: a real title and an absolute, HTTPS-only external URL. */
const safeAddition = (addition) =>
  Boolean(
    addition &&
    typeof addition.title === "string" &&
    addition.title.trim() !== "" &&
    typeof addition.url === "string" &&
    /^https:\/\//i.test(addition.url) &&
    !/\s/.test(addition.url) &&
    Array.isArray(addition.pages),
  );

/** How many resources a digest names one by one; a longer digest gives the number per exam. */
const DIGEST_TITLES = 20;

/** The exam code of a page a resource was added to ("/certs/labs/azure/az-104/"), else null. */
const examCodeOfPage = (page) =>
  /(?:^|\/)([a-z]{2,3}-\d{3,4})\/?$/i
    .exec(String(page ?? ""))?.[1]
    .toUpperCase() ?? null;

/**
 * The text of a resource digest in a feed, where nothing else says which exam a
 * resource is for (the news page shows the codes next to each one): the titles
 * grouped by exam, or for a long digest the number of resources per exam.
 */
function digestSummary(additions) {
  const codesOf = (addition) =>
    [...new Set(addition.pages.map(examCodeOfPage).filter(Boolean))].sort();
  const OTHER = "Other pages";
  const sorted = (groups) =>
    [...groups].sort(([a], [b]) =>
      a === OTHER ? 1 : b === OTHER ? -1 : a < b ? -1 : a > b ? 1 : 0,
    );
  if (additions.length > DIGEST_TITLES) {
    const counts = new Map();
    for (const addition of additions) {
      const codes = codesOf(addition);
      for (const code of codes.length ? codes : [OTHER])
        counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    const list = sorted(counts).map(([code, n]) => `${code} (${n})`);
    return `${additions.length} new resources on the hub, by exam: ${list.join(", ")}. The news page lists them all.`;
  }
  const groups = new Map();
  for (const addition of additions) {
    const codes = codesOf(addition);
    const label =
      codes.length > 5 ? `${codes.length} exams` : codes.join(", ") || OTHER;
    groups.set(label, [...(groups.get(label) ?? []), addition.title.trim()]);
  }
  return `New resources on the hub. ${sorted(groups)
    .map(([label, titles]) => `${label}: ${titles.join("; ")}`)
    .join(" | ")}`;
}

/**
 * The resource digest events of the publications tracker
 * (src/data_files/rss-publications.json): one per UTC date whose additions
 * are publishable, linking to the digest section of the news page and saying
 * which exams the additions are for. A digest from the future, an
 * invalid date or one without a safe addition is not published.
 */
export function publicationDigestEvents(digests, now = new Date()) {
  const today = utcMidnight(now);
  const events = new Map();
  for (const digest of digests ?? []) {
    const day = isoDay(digest?.date);
    const additions = (digest?.additions ?? []).filter(safeAddition);
    if (day === null || day > today || additions.length === 0) continue;
    const guid = eventGuid("resource-digest", "news", digest.date);
    if (events.has(guid)) continue;
    events.set(guid, {
      guid,
      title: `New resources: ${prettyDate(digest.date)}`,
      link: `/news/#resources-${digest.date}`,
      pubDate: new Date(day),
      description: digestSummary(additions),
      category: "Resources",
      additions,
    });
  }
  return [...events.values()];
}

/**
 * The external publication events of the publications tracker: one per
 * article at its real date, pointing at the external URL, titled with the
 * external title and crediting its publisher. A future or invalid date, an
 * article without a publisher, without a title or without an HTTPS URL is
 * not published. John Savill's videos (category "Videos", a youtube.com
 * watch URL) are published as "Videos" and Skills Hub articles as
 * "Certification news"; everything else is a generic "Publications" event.
 */
export function publicationArticleEvents(articles, now = new Date()) {
  const today = utcMidnight(now);
  const events = new Map();
  for (const article of articles ?? []) {
    const day = isoDay(article?.date);
    const url = article?.url;
    const valid =
      day !== null &&
      day <= today &&
      typeof article?.title === "string" &&
      article.title.trim() !== "" &&
      typeof article?.publisher === "string" &&
      article.publisher.trim() !== "" &&
      typeof url === "string" &&
      /^https:\/\//i.test(url) &&
      !/\s/.test(url);
    if (!valid) continue;
    const guid = eventGuid("publication", article.id ?? url, article.date);
    if (events.has(guid)) continue;
    const video =
      article.category === "Videos" &&
      /^https:\/\/(www\.)?youtube\.com\/watch\?v=[A-Za-z0-9_-]+/i.test(url);
    const category = video
      ? "Videos"
      : /skills hub/i.test(article.publisher)
        ? "Certification news"
        : "Publications";
    events.set(guid, {
      guid,
      title: article.title,
      link: url,
      pubDate: new Date(day),
      description: video
        ? `A video from ${article.publisher} on ${prettyDate(article.date)}.`
        : `Published by ${article.publisher} on ${prettyDate(article.date)}.`,
      category,
      publisher: article.publisher,
    });
  }
  return [...events.values()];
}

/**
 * The credential notices of the publications tracker (`discoveries` of
 * scripts/lib/official-news.mjs). `retiringExams` (retiring-exams.json) adds
 * the exam's name and its replacement to the notice of an announced retirement.
 */
export function credentialEvents(
  notices,
  now = new Date(),
  retiringExams = [],
) {
  const today = utcMidnight(now);
  const retirement = (id) => {
    const [, code, end] =
      /^retirement:([A-Z]{2,3}-\d{3}):(\d{4}-\d{2}-\d{2})$/.exec(id) ?? [];
    const entry = (retiringExams ?? []).find(
      (exam) => exam?.code === code && exam?.retirementDate === end,
    );
    if (!code || !entry || isoDay(end) === null) return null;
    return (
      `Exam ${code}${entry.name ? `: ${entry.name}` : ""} retires on ${prettyDate(end)}.` +
      (entry.replacementCode
        ? ` Its replacement is Exam ${entry.replacementCode}.`
        : "")
    );
  };
  return notices.flatMap(({ id, date, title, url, category }) => {
    const day = isoDay(date);
    const internal = /^\/certs\/[a-z0-9]+\/[a-z]{2}-\d{3}\/$/.test(url);
    if (
      day === null ||
      day > today ||
      !id ||
      !title ||
      !(internal
        ? category === "Exams"
        : ["Resources", "Certification news"].includes(category) &&
          /^https:\/\/learn\.microsoft\.com\/(?:credentials|training)\/\S+$/.test(
            url,
          ))
    )
      return [];
    return [
      {
        guid: eventGuid("credential", id, date),
        title,
        link: url,
        pubDate: new Date(day),
        category,
        description: internal
          ? (retirement(id) ??
            "Check the exam page for retirement details and replacement options.")
          : `Reported by MSFTHub on ${prettyDate(date)}. See Microsoft Learn for details.`,
        publisher: internal ? undefined : "Microsoft Learn",
      },
    ];
  });
}
