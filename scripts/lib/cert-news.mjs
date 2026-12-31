/**
 * Certification-news helpers for the RSS publications data
 * (docs/monitors/rss-publish.md): deciding whether an article title is
 * certification news and deduplicating a list of articles. Pure functions:
 * no I/O, no clock, no locale, no network. Imports nothing.
 */

/**
 * Whether `title` is certification news, by deterministic case-insensitive
 * strong signals only. A title qualifies when it names a real Microsoft exam
 * code (AZ, AB, AI, DP, PL, MS, MD, MB, SC, GH or MO followed by three
 * digits), is a Microsoft Certified / GitHub Certified announcement, or names
 * a certification term as a whole word: certification(s), credential(s)
 * (including the Skills Hub "Introducing a credential based on real work..."
 * family), Applied Skills, exam (exam prep, exam vouchers, exam reviews),
 * practice assessment, certification renewal or the study cram series.
 *
 * Everything else is rejected, on purpose even when it shares a substring
 * with a signal: isolated "beta", "badge", "roundup", "discount" and
 * "retirement" posts, product releases, generic training, bare dates, and
 * words that merely contain "exam" ("example", "examine"). Exam-dump content
 * is rejected outright, even in a title that also carries a signal. Only the
 * title is ever inspected: the callers show it unchanged in the feed.
 */
export function isCertificationTitle(title) {
  if (typeof title !== "string") {
    return false;
  }
  const text = title.normalize("NFKC").toLowerCase();
  // Dumps are never published, however the rest of the title reads.
  if (/\b(?:exam|brain)\s+dumps?\b/.test(text)) {
    return false;
  }
  // A real exam code is the strongest signal there is.
  if (/\b(?:az|ab|ai|dp|pl|ms|md|mb|sc|gh|mo)-\d{3}\b/.test(text)) {
    return true;
  }
  // Microsoft Certified / GitHub Certified announcements.
  if (/\bcertified\b/.test(text)) {
    return true;
  }
  // Applied Skills are their own content type on Learn, and practice
  // assessments are how most people prepare for an exam.
  if (/\b(?:applied\s+skills?|practice\s+assessments?)\b/.test(text)) {
    return true;
  }
  const tokens = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return tokens.some((token) => CERT_NEWS_TOKENS.has(token));
}

// Certification terms that stand alone as whole words. Deliberately absent:
// "beta", "badge", "roundup", "discount", "retirement", "voucher" (an exam
// voucher title also carries "exam"), "renewal" (a certification-renewal
// title also carries "certification") and "practice" (almost always "best
// practices"), so none of them publishes on its own.
const CERT_NEWS_TOKENS = new Set([
  "exam",
  "exams",
  "certification",
  "certifications",
  "credential",
  "credentials",
  "cram",
]);

/** Known tracking parameters: never part of a canonical URL, and never IDs. */
const TRACKING_PARAMS = new Set([
  "wt.mc_id",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "mc_cid",
  "mc_eid",
  "gclid",
  "fbclid",
  "ref",
  "referrer",
]);

/**
 * The canonical form of an article URL: lowercase host, tracking parameters
 * dropped, the path, fragment and every other query parameter (assessment
 * IDs, exam IDs, slugs) kept exactly, and an empty query removed. Returns
 * `null` for anything that is not an http(s) URL; nothing is guessed or
 * constructed.
 */
export function canonicalUrl(url) {
  if (typeof url !== "string" || !url) {
    return null;
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  for (const key of [...parsed.searchParams.keys()]) {
    if (TRACKING_PARAMS.has(key.toLowerCase())) {
      parsed.searchParams.delete(key);
    }
  }
  const query = parsed.searchParams.toString();
  return `${parsed.protocol}//${parsed.host.toLowerCase()}${parsed.pathname}${query ? `?${query}` : ""}${parsed.hash}`;
}

/**
 * The normalized headline of a title: NFKC, lowercased, punctuation collapsed
 * to single spaces. Two titles that differ only in punctuation, case or
 * spacing share a headline; two that differ in a word (an exam code, say) do
 * not. Returns "" for anything that is not a string.
 */
export function normalizedHeadline(title) {
  if (typeof title !== "string") {
    return "";
  }
  return title
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(" ");
}

/**
 * The stable dedupe identity of an article: its `id` when the article carries
 * one, otherwise its canonical URL, otherwise "" (an article without any of
 * them can still be deduped by its headline). Never built from the title, so
 * an edited headline does not change an article's identity.
 */
export function articleKey(article) {
  if (!article || typeof article !== "object") {
    return null;
  }
  const { id, url } = article;
  if (typeof id === "string" && id) {
    return id;
  }
  const canonical = canonicalUrl(url);
  if (canonical) {
    return canonical;
  }
  return "";
}

/**
 * Deduplicate a list of articles ({ id?, date?, title?, url?, ..., no
 * mutation) and return them newest first. The list is sorted first (newest
 * first, deterministic ties), then deduped: an article is a duplicate of an
 * earlier one when it shares ANY of three independent identities: a nonempty
 * stable id, a nonempty normalized headline (so the same headline at two
 * addresses is the same article), or a nonempty canonical URL (so two
 * addresses that differ only by tracking parameters are the same article,
 * while a changed headline is deduped on the URL alone). A title that differs
 * only in an exam code is a different headline, so distinct exam-code links
 * are always preserved; an article with no id, title or URL is never a
 * duplicate on its own.
 */
export function dedupeArticles(articles) {
  if (!Array.isArray(articles)) {
    return [];
  }
  const sorted = [...articles].sort(compareArticles);
  const kept = [];
  const seenIds = new Set();
  const seenHeadlines = new Set();
  const seenUrls = new Set();
  for (const article of sorted) {
    const id = hasId(article) ? article.id : null;
    const headline = normalizedHeadline(article && article.title);
    const canonical = canonicalUrl(article && article.url);
    if (
      (id && seenIds.has(id)) ||
      (headline && seenHeadlines.has(headline)) ||
      (canonical && seenUrls.has(canonical))
    ) {
      continue;
    }
    if (id) {
      seenIds.add(id);
    }
    if (headline) {
      seenHeadlines.add(headline);
    }
    if (canonical) {
      seenUrls.add(canonical);
    }
    kept.push(article);
  }
  // The list was sorted before the dedupe, so the order is already right.
  return kept;
}

function hasId(article) {
  return Boolean(article && typeof article.id === "string" && article.id);
}

/** The deterministic newest-first comparison behind dedupeArticles. */
function compareArticles(a, b) {
  const byDate = cmp(String(b?.date ?? ""), String(a?.date ?? ""));
  if (byDate !== 0) {
    return byDate;
  }
  const byHeadline = cmp(
    normalizedHeadline(a?.title),
    normalizedHeadline(b?.title),
  );
  if (byHeadline !== 0) {
    return byHeadline;
  }
  const byUrl = cmp(canonicalUrl(a?.url) ?? "", canonicalUrl(b?.url) ?? "");
  if (byUrl !== 0) {
    return byUrl;
  }
  return cmp(articleKey(a), articleKey(b));
}

// Plain code-point comparison, so the order never depends on a locale.
function cmp(a, b) {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}
