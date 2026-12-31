// The dated public events of the News page and the RSS feeds (src/utils/news.ts):
// exam lifecycle changes, study guide changes, voucher updates, resource
// digests, credential notices and publications, next to the blog posts. Pure
// and dependency-free: the news loader reads the collections and trackers and
// passes them in, and the tests (tests/scripts/rss-updates.test.mjs) run
// offline without a build.
//
// Every event carries a real, past date (a status `since`, a beta `betaStart`,
// a retirement date, a guide change's effective/seen day, a voucher's
// `lastUpdated`); nothing here invents a date or publishes one from the
// future. GUIDs are stable per event (type + code + day), never per build.
//
// An event stays for good. The study guide changes are worked out from the
// recorded versions. What the badges and the voucher pages say today is gone
// later (a badge is replaced, an offer ends), so the daily publisher
// (scripts/rss-publish.mjs) records it in rss-publications.json: `exams`
// (`recordExams`) and `offers` (`recordOffers`).
import { firstDayOf } from "./guide-change-date.mjs";
import { onDate, prettyDate } from "./guide-changes/state.mjs";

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
// Four digits: a potential exam (DP-1000).
const EXAM_PAGE_ID =
  /^(?:aibusiness|azure|dynamics|github|microsoft365|office|power|security)\/([a-z]{2,3}-\d{3,4})$/;

/** The exam codes a text names, in capitals. */
export const examCodesIn = (...texts) => [
  ...new Set(
    texts.join(" ").match(/(?<![A-Za-z0-9-])[A-Z]{2,3}-\d{3,4}(?![\d-])/g) ?? [],
  ),
];

/** Where the events of each exam point: code -> its published exam page, else its archived page. */
export function examPages(docsIds, archiveIds) {
  const pages = new Map();
  for (const [ids, base] of [
    [docsIds, "/certs/"],
    [archiveIds, "/certs/archive/"],
  ])
    for (const id of [...toSet(ids)].sort()) {
      const code = EXAM_PAGE_ID.exec(String(id))?.[1].toUpperCase();
      if (code && !pages.has(code)) pages.set(code, `${base}${id}/`);
    }
  return pages;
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
 * One fact of the life of an exam, as the News page tells it: `type` is
 * "new-exam", "beta-exam", "beta-results", "potential-exam" or "retired-exam".
 * @typedef {{ type: string, code: string, date: string }} ExamFact
 */

/** The entry of an exam in a tracker's `exams` list. */
const entryOf = (exams, code) =>
  (exams ?? []).find(
    (entry) => String(entry?.code ?? "").toUpperCase() === code,
  );

/**
 * What the badges say today, as dated facts: NEW exams (at their `since` day,
 * also after the badge has gone from the site) and the results of their beta (at
 * their `betaResultsOut` day), POTENTIAL exams (at their
 * `since` day, the day Microsoft said it is considering them), BETA exams (at
 * the `betaStart` of their beta-exams.json entry) and RETIRED exams (at their
 * retiring-exams.json date, once that day has passed). RETIRING is no fact
 * yet, and one without a real day until today is left out.
 * @param {{ statuses?: Record<string, Record<string, { text?: string, since?: string, betaResultsOut?: string }>>, betaExams?: BetaExamEntry[], retiringExams?: RetiringExamEntry[], now?: Date }} options
 * @returns {ExamFact[]}
 */
export function examFacts({
  statuses,
  betaExams = [],
  retiringExams = [],
  now = new Date(),
}) {
  const today = utcMidnight(now);
  return Object.values(statuses ?? {}).flatMap((exams) =>
    Object.entries(exams ?? {}).flatMap(([key, status]) => {
      const code = key.toUpperCase();
      const dates =
        {
          NEW: {
            "new-exam": status?.since,
            "beta-results": status?.betaResultsOut,
          },
          POTENTIAL: { "potential-exam": status?.since },
          BETA: { "beta-exam": entryOf(betaExams, code)?.betaStart },
          RETIRED: {
            "retired-exam": entryOf(retiringExams, code)?.retirementDate,
          },
        }[status?.text] ?? {};
      return Object.entries(dates).flatMap(([type, date]) => {
        const day = isoDay(date);
        if (day === null || day > today) return [];
        if (type === "retired-exam" && day === today) return [];
        return [{ type, code, date }];
      });
    }),
  );
}

const newestFirst = (a, b) =>
  a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.key < b.key ? -1 : 1;

/**
 * The recorded facts and today's in one list, newest first: one per exam and
 * type. Today's replaces the recorded one, so a corrected day does not leave a
 * second entry behind.
 * @param {ExamFact[] | undefined} recorded
 * @param {ExamFact[]} facts
 * @returns {ExamFact[]}
 */
export function recordExams(recorded, facts) {
  const byKey = new Map();
  for (const { type, code, date } of [...facts, ...(recorded ?? [])]) {
    const key = `${code} ${type}`;
    if (!byKey.has(key)) byKey.set(key, { key, date, fact: { type, code, date } });
  }
  return [...byKey.values()].sort(newestFirst).map(({ fact }) => fact);
}

/**
 * The exam events: today's facts (`examFacts`) and the ones the publisher
 * recorded (`recorded`), so an exam's launch, beta and retirement stay on the
 * News page when its badge has changed. Each links the published exam page,
 * else the archived one, else the list of all exams (a potential exam whose
 * page is gone).
 * @param {{ statuses?: Record<string, Record<string, { text?: string, since?: string }>>, betaExams?: BetaExamEntry[], retiringExams?: RetiringExamEntry[], recorded?: ExamFact[], docsIds?: Iterable<string>, archiveIds?: Iterable<string>, names?: Record<string, string | undefined>, now?: Date }} options
 * @returns {Array<{ guid: string, title: string, link: string, pubDate: Date, description: string, category: string, exams: string[] }>}
 */
export function examEvents({
  statuses,
  betaExams = [],
  retiringExams = [],
  recorded = [],
  docsIds,
  archiveIds,
  names,
  now = new Date(),
}) {
  const today = utcMidnight(now);
  const pages = examPages(docsIds, archiveIds);
  const facts = recordExams(
    recorded,
    examFacts({ statuses, betaExams, retiringExams, now }),
  );
  return facts.flatMap(({ type, code, date }) => {
    const day = isoDay(date);
    if (day === null || day > today) return [];
    const retiring = entryOf(retiringExams, code);
    const name =
      names?.[code] ?? entryOf(betaExams, code)?.name ?? retiring?.name;
    const exam = `Exam ${code}${name ? `: ${name}` : ""}`;
    const on = prettyDate(date);
    const texts = {
      "new-exam": () => ({
        title: `Exam ${code} is now generally available`,
        description: name
          ? `${exam} is generally available as of ${on}.`
          : `Microsoft launched ${exam} as generally available; the hub recorded it as such on ${on}.`,
      }),
      "potential-exam": () => {
        // Certification exams have three digits: four are the code of the
        // blueprint survey ("Potential Exam Treatment" in docs/pages/potential-and-at-risk-exams.md).
        const doubt = /-\d{4}$/.test(code)
          ? `, and ${code} is probably not the real exam code`
          : "";
        return {
          title: `Microsoft is considering a new exam: ${code}`,
          description: `Microsoft said on ${on} that it is considering ${exam}. It is not confirmed${doubt}.`,
        };
      },
      "beta-exam": () => ({
        title: `Exam ${code} is now in beta`,
        description: `${exam} opened its beta period on ${on}.`,
      }),
      "beta-results": () => ({
        title: `The beta results of Exam ${code} are out`,
        description: `Microsoft released the beta results of ${exam} on ${on}. If you took part, look for yours in your Learn profile.`,
      }),
      "retired-exam": () => ({
        title: `Exam ${code} has retired`,
        description: `${exam} retired on ${on}.${retiring?.replacementCode ? ` Its replacement is Exam ${retiring.replacementCode}.` : ""}`,
      }),
    }[type]?.();
    if (!texts) return [];
    return [
      {
        guid: eventGuid(type, code, date),
        title: texts.title,
        link: pages.get(code) ?? "/certs/",
        pubDate: new Date(day),
        description: texts.description,
        category: type.startsWith("beta-") ? "Beta exams" : "Exams",
        exams: [code],
      },
    ];
  });
}

/**
 * The study guide change events of the published and archived exam pages, from
 * the log of each guide (`changeLog(code, now)`, the shape of `changeLog` in
 * guide-changes/state.mjs): every change that took effect, at its real
 * effective day (the date the guide states, or the day the hub saw the change);
 * every announced one, at the day the hub first saw it, naming the future
 * effective date separately and saying when Microsoft moved that day
 * (`dateNote`); and a change Microsoft took back before its day, because the
 * feed had announced it. A change links the exam page, a notice the change page
 * (a retired exam has none: its archived page).
 */
export function guideChangeEvents({
  changeLog,
  docsIds,
  archiveIds,
  now = new Date(),
}) {
  const today = utcMidnight(now);
  const events = new Map();
  for (const [code, page] of examPages(docsIds, archiveIds)) {
    const changePage = page.startsWith("/certs/archive/")
      ? page
      : `/certs/changelog/${code.toLowerCase()}/`;
    for (const change of changeLog?.(code, now) ?? []) {
      const { kind, date, seen, summary, dateNote } = change;
      const day = isoDay(kind === "changed" ? firstDayOf(date) : seen);
      if (day === null || day > today) continue;
      const event = {
        changed: summary && {
          type: "guide-change",
          title: `Study guide changes for Exam ${code}`,
          link: page,
          description: summary,
        },
        announced: summary && {
          type: "guide-preview",
          title: `Exam ${code} study guide changes ${onDate(date)}`,
          link: changePage,
          description: [dateNote, summary].filter(Boolean).join(" "),
        },
        withdrawn: {
          type: "guide-withdrawn",
          title: `Exam ${code} study guide does not change ${onDate(date)}`,
          link: changePage,
          description:
            "Microsoft took the announced version back before it took effect. The skills measured are the same as before the announcement.",
        },
      }[kind];
      if (!event) continue;
      const { type, ...texts } = event;
      const guid = eventGuid(type, code, date);
      if (!events.has(guid))
        events.set(guid, {
          guid,
          ...texts,
          pubDate: new Date(day),
          category: "Study guides",
          exams: [code],
        });
    }
  }
  return [...events.values()];
}

const voucherSlug = (entry) =>
  String(entry?.id ?? "").replace(/^vouchers\//, "");

/** Whether a voucher page is an offer on `today` (UTC midnight): published, listed and not over (its last day is live). */
function isOffer(data, today) {
  if (!data || data.draft === true || !data.voucherCategory) return false;
  const ends = asUtcDay(data.voucherEnds);
  return ends === null || ends >= today;
}

/**
 * One offer the News page has told about: the slug of its voucher page, the
 * page's `lastUpdated` day, its title, and `ended` once the offer was over.
 * @typedef {{ id: string, date: string, title: string, ended?: boolean }} OfferFact
 */

/** The offers that voucher pages carry today with a real `lastUpdated` until today; `upcoming` before their first day. */
function offerFacts(vouchers, today) {
  return (vouchers ?? []).flatMap((entry) => {
    const { data } = entry ?? {};
    const id = voucherSlug(entry);
    const updated = asUtcDay(data?.lastUpdated);
    if (!id || !isOffer(data, today) || updated === null || updated > today)
      return [];
    const starts = asUtcDay(data.voucherStarts);
    return [
      {
        id,
        date: new Date(updated).toISOString().slice(0, 10),
        title: data.title,
        description: data.description ?? "",
        exams: [
          ...new Set([
            ...(data.linkedExam ? [data.linkedExam] : []),
            ...examCodesIn(data.title),
          ]),
        ],
        upcoming: starts !== null && starts > today,
      },
    ];
  });
}

/**
 * The voucher events: one per offer. A listed, non-draft voucher page (docs
 * collection entries under `vouchers/`) has one at its real `lastUpdated` day;
 * a page whose offer has not started yet (`voucherStarts` ahead of today, the
 * start day itself is live) is published as its own upcoming event, and a
 * boolean or missing `lastUpdated` is not an event. An offer that is over
 * (`voucherEnds` before today, or the page is no longer listed) keeps the entry
 * the publisher recorded (`recorded`), which then says so.
 * @param {any[]} vouchers
 * @param {Date} [now]
 * @param {{ recorded?: OfferFact[], archiveIds?: Iterable<string> }} [options]
 */
export function voucherEvents(
  vouchers,
  now = new Date(),
  { recorded = [], archiveIds } = {},
) {
  const today = utcMidnight(now);
  const events = new Map();
  const add = (type, { id, date }, texts) => {
    const guid = eventGuid(type, id, date);
    if (!events.has(guid))
      events.set(guid, {
        guid,
        ...texts,
        pubDate: new Date(/** @type {number} */ (isoDay(date))),
        category: "Vouchers",
      });
  };
  for (const offer of offerFacts(vouchers, today))
    add(offer.upcoming ? "voucher-upcoming" : "voucher", offer, {
      title: `${offer.upcoming ? "Upcoming voucher" : "Voucher"}: ${offer.title}`,
      link: `/certs/vouchers/${offer.id}/`,
      description: offer.description,
      exams: offer.exams,
    });

  const pages = new Map(
    (vouchers ?? []).map((entry) => [voucherSlug(entry), entry?.data]),
  );
  const archive = toSet(archiveIds);
  for (const offer of recorded ?? []) {
    const day = isoDay(offer.date);
    const page = pages.get(offer.id);
    if (day === null || day > today) continue;
    if (!offer.ended && isOffer(page, today)) continue; // its page tells it
    add("voucher", offer, {
      title: `Voucher: ${offer.title} (ended)`,
      link:
        page && page.draft !== true
          ? `/certs/vouchers/${offer.id}/`
          : archive.has(`vouchers/${offer.id}`)
            ? `/certs/archive/vouchers/${offer.id}/`
            : "/certs/vouchers/",
      description: "This offer has ended.",
      exams: examCodesIn(offer.title),
    });
  }
  return [...events.values()];
}

/**
 * The offers to keep on record, newest first: the live ones of today, one per
 * page (a new `lastUpdated` replaces the recorded day, and a page whose day was
 * taken off goes), and the ones that are over, marked `ended` for good, so that
 * the next round of the same offer is an entry of its own.
 * @param {OfferFact[] | undefined} recorded
 * @param {any[]} vouchers
 * @param {Date} [now]
 * @returns {OfferFact[]}
 */
export function recordOffers(recorded, vouchers, now = new Date()) {
  const today = utcMidnight(now);
  const pages = new Map(
    (vouchers ?? []).map((entry) => [voucherSlug(entry), entry?.data]),
  );
  const live = offerFacts(vouchers, today)
    .filter(({ upcoming }) => !upcoming)
    .map(({ id, date, title }) => ({ id, date, title }));
  const over = (recorded ?? [])
    .filter(({ id, ended }) => ended || !isOffer(pages.get(id), today))
    .filter(({ id, date }) => !live.some((o) => o.id === id && o.date === date))
    .map(({ id, date, title }) => ({ id, date, title, ended: true }));
  return [...live, ...over]
    .map((offer) => ({ key: offer.id, date: offer.date, offer }))
    .sort(newestFirst)
    .map(({ offer }) => offer);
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

/**
 * The news about one exam (`page` is its page): the entries that name it. A resource digest is for many exams, so its
 * entry says only what is new for this one; an older digest has no list any more and keeps its summary.
 */
export function itemsForExam(items, code, page) {
  return (items ?? [])
    .filter(({ exams }) => exams?.includes(code))
    .map((item) => {
      const additions = (item.additions ?? []).filter(({ pages }) =>
        examCodesOf(pages).includes(code),
      );
      if (!additions.length) return item;
      const pages = new Set(
        additions.map(({ pages: all }) =>
          all.find((path) => examCodeOfPage(path) === code),
        ),
      );
      return {
        ...item,
        title: `New resources for Exam ${code}`,
        link: pages.size === 1 ? [...pages][0] : page,
        description: `New on the hub: ${additions.map(({ title }) => title.trim()).join("; ")}`,
        additions,
      };
    });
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

/** A feed holds the newest entries only; the News page lists them all. */
export const FEED_ITEMS = 100;

/**
 * The whole RSS channel from news items (in feed order, the newest FEED_ITEMS
 * of them are written): `selfHref` is the feed address the
 * reader is on (`/rss.xml` for the legacy endpoint, `/news/rss` for the
 * canonical one), so each endpoint's atom:link names itself. At
 * serialization `link` (the page the feed belongs to) and every item's link
 * are resolved against `siteUrl` (a relative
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
  link = "/news/",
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
    <link>${escapeXml(resolveLink(link))}</link>
    <description>${escapeXml(description)}</description>
    <language>en-us</language>
    <lastBuildDate>${lastBuildDate.toUTCString()}</lastBuildDate>
    <atom:link href="${escapeXml(`${siteUrl}${selfHref}`)}" rel="self" type="application/rss+xml" />
${(items ?? [])
  .slice(0, FEED_ITEMS)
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

/** The exams of the pages a resource was added to. */
export const examCodesOf = (pages) => [
  ...new Set((pages ?? []).map(examCodeOfPage).filter(Boolean)),
];

/**
 * The text of a resource digest in a feed, where nothing else says which exam a
 * resource is for (the news page shows the codes next to each one): the titles
 * grouped by exam, or for a long digest the number of resources per exam.
 * `listed` is false for a digest the news page no longer lists one by one.
 */
export function digestSummary(additions, { listed = true } = {}) {
  const codesOf = (addition) => examCodesOf(addition.pages).sort();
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
    return `${additions.length} new resources on the hub, by exam: ${list.join(", ")}.${listed ? " The news page lists them all." : ""}`;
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
 * which exams the additions are for. An older digest has only its `summary`
 * left (`shortenDigests`) and shows that text. A digest from the future, an
 * invalid date or one with neither a safe addition nor a summary is not
 * published.
 */
export function publicationDigestEvents(digests, now = new Date()) {
  const today = utcMidnight(now);
  const events = new Map();
  for (const digest of digests ?? []) {
    const day = isoDay(digest?.date);
    const additions = (digest?.additions ?? []).filter(safeAddition);
    const summary = additions.length
      ? digestSummary(additions)
      : digest?.summary;
    if (day === null || day > today || !summary) continue;
    const guid = eventGuid("resource-digest", "news", digest.date);
    if (events.has(guid)) continue;
    events.set(guid, {
      guid,
      title: `New resources: ${prettyDate(digest.date)}`,
      link: additions.length ? `/news/#resources-${digest.date}` : "/news/",
      pubDate: new Date(day),
      description: summary,
      category: "Resources",
      additions,
      exams: additions.length
        ? [...new Set(additions.flatMap(({ pages }) => examCodesOf(pages)))]
        : examCodesIn(summary),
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
 * `notes` (src/data_files/news-notes.json) has what a title does not say, in
 * our own words, by the id of the article: `note` for the page, and the start
 * of the description in the feeds.
 */
export function publicationArticleEvents(
  articles,
  now = new Date(),
  notes = {},
) {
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
    const guid = eventGuid(
      "publication",
      article.id ?? url,
      article.firstDate ?? article.date,
    );
    if (events.has(guid)) continue;
    const video =
      article.category === "Videos" &&
      /^https:\/\/(www\.)?youtube\.com\/watch\?v=[A-Za-z0-9_-]+/i.test(url);
    const category = video
      ? "Videos"
      : /skills hub/i.test(article.publisher)
        ? "Certification news"
        : "Publications";
    const note = notes[article.id];
    const source = video
      ? `A video from ${article.publisher} on ${prettyDate(article.date)}.`
      : `Published by ${article.publisher} on ${prettyDate(article.date)}.`;
    events.set(guid, {
      guid,
      title: article.title,
      link: url,
      pubDate: new Date(day),
      description: note ? `${note} ${source}` : source,
      category,
      publisher: article.publisher,
      exams: examCodesIn(article.title, note ?? ""),
      ...(note && { note }),
    });
  }
  return [...events.values()];
}

/**
 * The credential notices of the publications tracker (`discoveries` of
 * scripts/lib/official-news.mjs). `retiringExams` (retiring-exams.json) adds
 * the exam's name and its replacement to the notice of an announced retirement.
 * A retirement and a practice assessment link our own exam page, everything
 * else Microsoft Learn.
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
  const assessment = (id) => {
    const code = /^assessment:([A-Z]{2,3}-\d{3})$/.exec(id)?.[1];
    return code
      ? `Microsoft has published the free practice assessment for Exam ${code}. The Tests tab of the exam page links it.`
      : null;
  };
  return (notices ?? []).flatMap(({ id, date, title, url, category }) => {
    const day = isoDay(date);
    const internal = /^\/certs\/[a-z0-9]+\/[a-z]{2,3}-\d{3}\/$/.test(url);
    if (
      day === null ||
      day > today ||
      !id ||
      !title ||
      !(internal
        ? category === "Exams" || assessment(id)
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
          ? (assessment(id) ??
            retirement(id) ??
            "Check the exam page for retirement details and replacement options.")
          : `Reported by MSFTHub on ${prettyDate(date)}. See Microsoft Learn for details.`,
        publisher: internal ? undefined : "Microsoft Learn",
        exams: examCodesIn(title),
      },
    ];
  });
}
