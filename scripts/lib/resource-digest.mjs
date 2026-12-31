/**
 * The external resources of the active exam and lab pages, collected from
 * plain page text ({path, text} records) so no caller has to read the disk.
 * Every literal external https `<LinkCard>` of an active (non-draft) exam page
 * in the eight exam areas or a lab page of the same areas is grouped by its
 * destination, with the canonical /certs/ pages that link it. diffResources()
 * compares two snapshots and returns only the additions: a destination that is
 * new, or a new association of a known destination with a page. Title changes,
 * reordering and card moves within a page change nothing. Pure functions over
 * the given text: no I/O, no clock, no network. Imports nothing.
 */

// The eight exam areas (AGENTS.md, Exam Pages); files outside them are ignored.
export const EXAM_AREAS = Object.freeze([
  "aibusiness",
  "azure",
  "dynamics",
  "github",
  "microsoft365",
  "office",
  "power",
  "security",
]);

const AREAS = new Set(EXAM_AREAS);

// Microsoft locale path segments that carry no meaning of their own: the same
// page is reachable with and without them.
const LOCALES = new Set([
  "en-us",
  "en-gb",
  "ja-jp",
  "de-de",
  "fr-fr",
  "es-es",
  "pt-br",
  "zh-cn",
  "zh-tw",
  "ko-kr",
  "it-it",
  "ru-ru",
  "cs-cz",
  "nl-nl",
  "pl-pl",
  "tr-tr",
]);

// The tracking parameter Microsoft links carry on the hub is noise for
// comparison; only on a Microsoft host, though: on anyone else's site
// wt.mc_id is a meaningful query value like any other.
const TRACKING_PARAM = "wt.mc_id";
const isMicrosoftHost = (host) =>
  /(^|\.)microsoft\.com$/.test(host) || host === "aka.ms";

/**
 * The canonical /certs/ path of an active exam or lab page, or null when the
 * repo-relative path is not one. Exam pages live at
 * src/content/docs/<area>/<CODE>.mdx, lab pages one labs/ level deeper.
 */
export function canonicalPage(path) {
  if (typeof path !== "string") return null;
  const exam = /^src\/content\/docs\/([a-z0-9]+)\/([A-Za-z0-9-]+)\.mdx$/.exec(
    path,
  );
  if (exam) {
    return AREAS.has(exam[1])
      ? `/certs/${exam[1]}/${exam[2].toLowerCase()}/`
      : null;
  }
  const lab = /^src\/content\/docs\/labs\/([a-z0-9]+)\/([a-z0-9-]+)\.mdx$/.exec(
    path,
  );
  if (lab) {
    return AREAS.has(lab[1]) ? `/certs/labs/${lab[1]}/${lab[2]}/` : null;
  }
  return null;
}

/**
 * The comparison key of an href: the host in lowercase (www. and its absence
 * are different domains) and the path exactly as written, so distinct
 * case-sensitive URLs and trailing slashes stay distinct. Two things are
 * normalized, and only on a Microsoft host: a leading /<locale>/ segment
 * (never one deeper in the path) and the WT.mc_id tracking parameter. Every
 * other query value and the fragment are kept.
 */
function normalizePath(url) {
  const host = url.host.toLowerCase();
  const microsoft = isMicrosoftHost(host);
  const segments = url.pathname.split("/");
  const stripped =
    microsoft && segments.length > 2 && LOCALES.has(segments[1].toLowerCase())
      ? [segments[0], ...segments.slice(2)]
      : segments;
  return `${host}${stripped.join("/")}`;
}

/**
 * The comparison key of an href: host and path without the locale segment,
 * the query without the WT.mc_id tracking parameter (sorted, so parameter
 * order is ignored), and the fragment. Case-sensitive query values and the
 * fragment are kept.
 */
export function normalizeHref(href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const microsoft = isMicrosoftHost(url.host.toLowerCase());
  const params = [...url.searchParams]
    .filter(([name]) => !(microsoft && name.toLowerCase() === TRACKING_PARAM))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const query = params.map(([name, value]) => `${name}=${value}`).join("&");
  return `${normalizePath(url)}${query ? `?${query}` : ""}${url.hash}`;
}

/** Strip frontmatter, fenced code and the two MDX comment forms. */
function stripComments(text) {
  return text
    .replace(/^---\n[\s\S]*?\n---\n/, "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
}

// The Get Started card and every other page-level card of an exam page sit
// before its <Tabs>; only what is inside the Tabs is a tab resource. Lab pages
// are Tabs all the way down and are taken whole.
function tabsScope(text, isExam) {
  if (!isExam) return text;
  const open = text.indexOf("<Tabs>");
  if (open === -1) return "";
  const close = text.lastIndexOf("</Tabs>");
  return close > open ? text.slice(open, close) : "";
}

function attribute(tag, name) {
  const match = new RegExp(`${name}="([^"]*)"|${name}='([^']*)'`).exec(tag);
  if (!match) return null;
  return match[1] ?? match[2] ?? "";
}

/** Every literal external https LinkCard href of a piece of page text. */
export function linkCards(text) {
  const cards = [];
  const tagPattern = /<LinkCard\b([^>]*)>/g;
  let tag;
  while ((tag = tagPattern.exec(text)) !== null) {
    const href = attribute(tag[1], "href");
    if (!href || !href.startsWith("https://")) continue;
    cards.push({ href, title: attribute(tag[1], "title") ?? href });
  }
  return cards;
}

/**
 * collectResources(files) -> [{url, title, pages}]
 * `files` is an array of {path, text} repo-relative MDX records. Only active
 * (no `draft: true` frontmatter) exam pages of the eight areas and lab pages
 * are read; on an exam page only the <Tabs> content counts. Destinations are
 * grouped once by their normalized address; `url` is the first href as written
 * (tracking parameters and all), `title` the first title seen, `pages` the
 * sorted canonical pages that link the destination. Deterministic: the same
 * records always give the same array.
 */
export function collectResources(files) {
  const records = (files ?? [])
    .filter((file) => file && typeof file.text === "string")
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const byKey = new Map();
  for (const file of records) {
    const page = canonicalPage(file.path);
    if (!page) continue;
    if (/^---\n[\s\S]*?\bdraft:\s*true\b[\s\S]*?\n---\n/.test(file.text))
      continue;
    const isExam = !file.path.includes("/labs/");
    const text = tabsScope(stripComments(file.text), isExam);
    for (const card of linkCards(text)) {
      const key = normalizeHref(card.href);
      if (!key) continue;
      if (!byKey.has(key)) {
        byKey.set(key, { url: card.href, title: card.title, pages: new Set() });
      }
      byKey.get(key).pages.add(page);
    }
  }

  return [...byKey.values()]
    .map((entry) => ({ ...entry, pages: [...entry.pages].sort() }))
    .sort((a, b) =>
      a.url < b.url ? -1 : a.url > b.url ? 1 : a.title < b.title ? -1 : 1,
    );
}

/** The (destination, page) pairs of a snapshot, keyed for comparison. */
function pairsOf(entries) {
  const pairs = new Map();
  for (const entry of entries ?? []) {
    const key = normalizeHref(entry.url);
    if (!key) continue;
    for (const page of entry.pages ?? []) {
      pairs.set(`${key}\u0000${page}`, { url: entry.url, title: entry.title });
    }
  }
  return pairs;
}

/**
 * diffResources(before, after) -> additions in the same shape.
 * before === null (no previous snapshot at all) is silent and returns [];
 * before === [] is a real empty previous snapshot, so everything in after is
 * an addition. An addition is a destination page never linked before, either
 * because the destination is new or because a known destination is now also on
 * another page. Entries that a snapshot only holds with a different title or
 * href spelling are the same destination and are not additions.
 */
export function diffResources(before, after) {
  if (before === null) return [];
  const pairs = pairsOf(before);
  const additions = new Map();
  for (const entry of after ?? []) {
    const key = normalizeHref(entry.url);
    if (!key) continue;
    for (const page of entry.pages ?? []) {
      if (pairs.has(`${key}\u0000${page}`)) continue;
      if (!additions.has(key)) {
        additions.set(key, {
          url: entry.url,
          title: entry.title,
          pages: new Set(),
        });
      }
      additions.get(key).pages.add(page);
    }
  }
  return [...additions.values()]
    .map((entry) => ({ ...entry, pages: [...entry.pages].sort() }))
    .sort((a, b) =>
      a.url < b.url ? -1 : a.url > b.url ? 1 : a.title < b.title ? -1 : 1,
    );
}
