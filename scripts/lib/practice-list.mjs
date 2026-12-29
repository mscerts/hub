/**
 * Microsoft's own list of the practice assessments, compared with the practice assessment cards of the exam pages.
 * Pure functions; scripts/learn-content-watch.mjs does the reading. Runbook: docs/monitors/learn-content-watch.md.
 *
 * A wrong or replaced address cannot be found by opening it: AI Skills Navigator answers 200 to every address, and
 * Learn to every assessment id on the page of an exam that has an assessment. Microsoft's list says which address
 * belongs to which exam.
 */

/** The list, without host and locale. */
export const LIST_PATH =
  "/credentials/certifications/practice-assessments-for-microsoft-certifications";

const ASN_HOST = "aiskillsnavigator.microsoft.com";
const LEARN_BASE = "https://learn.microsoft.com";
const TRACKING = "WT.mc_id=studentamb_165290";
const ASSESSMENT_ID_RE = /^\d{1,15}$/;
const LOCALE_RE = /^\/[a-z]{2}-[a-z]{2}(?=\/)/i;
// "Microsoft Learn Practice Assessment (Legacy)": the older version on Learn that stays next to the one on AI Skills
// Navigator. Microsoft's list no longer has those addresses.
const LEGACY_RE = /\(legacy\)\s*$/i;

/**
 * An AI Skills Navigator address without locale, query, fragment or trailing slash, or null for any other link. Two
 * links to the same credential compare equal.
 */
export function asnAddress(href) {
  try {
    const url = new URL(href);
    if (url.protocol !== "https:" || url.hostname !== ASN_HOST) return null;
    return `${url.origin}${url.pathname.replace(LOCALE_RE, "")}`.replace(
      /\/+$/,
      "",
    );
  } catch {
    return null;
  }
}

/** The assessment id of a practice route on Learn, or null. */
function learnAssessment(href) {
  try {
    const url = new URL(href, LEARN_BASE);
    if (url.hostname !== new URL(LEARN_BASE).hostname) return null;
    if (!/\/practice\/assessment\/?$/i.test(url.pathname)) return null;
    const id = url.searchParams.get("assessmentId") ?? "";
    return ASSESSMENT_ID_RE.test(id) ? { id, url } : null;
  } catch {
    return null;
  }
}

/**
 * What a practice assessment link opens: the credential on AI Skills Navigator, or the assessment id on Learn (the
 * route in front of the id does not matter: the list itself has GH-900's id on the page of another certification).
 */
export function practiceKey(href) {
  const asn = asnAddress(href);
  if (asn) return asn;
  const learn = learnAssessment(href);
  return learn ? `learn:${learn.id}` : null;
}

/** A listed address the way the hub writes it (AGENTS.md > URL Formats), or null for a link that is no assessment. */
export function hubAddress(href) {
  const asn = asnAddress(href);
  if (asn) return asn;
  const learn = learnAssessment(href);
  if (!learn) return null;
  const query = [...learn.url.searchParams]
    .filter(([key]) => key.toLowerCase() !== "wt.mc_id")
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join("&");
  return `${LEARN_BASE}${learn.url.pathname.replace(LOCALE_RE, "")}?${query}&${TRACKING}`;
}

const plain = (html) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The practice assessments Microsoft lists: Map exam code -> [address in the hub's form]. An entry is a link to an
 * assessment whose text starts with the exam code ("AZ-104: Microsoft Azure Administrator").
 */
export function parsePracticeList(html) {
  const listed = new Map();
  for (const [, attributes, text] of String(html).matchAll(
    /<a\b([^>]*)>([\s\S]*?)<\/a>/gi,
  )) {
    const code = /^(?:Exam\s+)?([A-Z]{2,3}-\d{3})\b/.exec(plain(text))?.[1];
    const href = /\bhref="([^"]*)"/i.exec(attributes)?.[1];
    if (!code || !href) continue;
    const address = hubAddress(href.replace(/&amp;/g, "&"));
    if (!address) continue;
    const entries = listed.get(code) ?? [];
    if (!entries.includes(address)) entries.push(address);
    listed.set(code, entries);
  }
  return listed;
}

/**
 * How the practice assessment cards of one exam page differ from the list, or null when they do not:
 *   missing  listed addresses that no card of the page links
 *   extra    addresses of cards that the list does not have for this exam (a card marked as legacy does not count)
 */
export function compareWithList(cards, addresses) {
  const onPage = new Set(cards.map((card) => practiceKey(card.href)));
  const onList = new Set(addresses.map(practiceKey));
  const missing = addresses.filter((a) => !onPage.has(practiceKey(a)));
  const extra = cards
    .filter(
      (card) =>
        !LEGACY_RE.test(card.title) && !onList.has(practiceKey(card.href)),
    )
    .map((card) => hubAddress(card.href) ?? card.href);
  return missing.length || extra.length ? { missing, extra } : null;
}

export function daysBetween(from, to) {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.floor(ms / 86400000) : 0;
}

/**
 * The next state of the comparison and what to report. Pure.
 *   previous     the tracker's `practiceList`: { findings: [{ code, missing, extra, since, reported? }],
 *                failedSince?, failureReported? }, or undefined when nothing was open
 *   listed       parsePracticeList(...), or null when the list could not be read (`reason` says why)
 *   pages        [{ code, practiceCards: [{ title, href }] }], the exam pages in code order
 *   known        Map code -> address that the exam's own Learn page already gave (reported on its own)
 * Returns { state, alerts, unreadable }: `state` is null when there is nothing to remember. An address the page lacks
 * is reported at once; an address the list lacks only when it is still missing on a later day, because the list is
 * edited by hand. Everything is reported once, until it changes.
 */
export function evaluatePracticeList({
  previous,
  listed,
  reason = "",
  pages,
  known = new Map(),
  today,
  failureDays = 5,
}) {
  if (!listed) {
    const state = {
      findings: previous?.findings ?? [],
      failedSince: previous?.failedSince ?? today,
    };
    if (previous?.failureReported)
      state.failureReported = previous.failureReported;
    const days = daysBetween(state.failedSince, today) + 1;
    if (days < failureDays || state.failureReported)
      return { state, alerts: [], unreadable: null };
    state.failureReported = today;
    return { state, alerts: [], unreadable: { days, reason } };
  }
  const before = new Map((previous?.findings ?? []).map((f) => [f.code, f]));
  const findings = [];
  const alerts = [];
  for (const { code, practiceCards } of pages) {
    const found = compareWithList(practiceCards, listed.get(code) ?? []);
    if (!found) continue;
    const old = before.get(code);
    const same =
      old &&
      JSON.stringify([old.missing, old.extra]) ===
        JSON.stringify([found.missing, found.extra]);
    const finding = { code, ...found, since: same ? old.since : today };
    const alreadyTold =
      practiceCards.length === 0 &&
      found.missing.every(
        (a) => practiceKey(a) === practiceKey(known.get(code)),
      );
    if (same && old.reported) finding.reported = old.reported;
    else if (alreadyTold) finding.reported = today;
    else if (found.missing.length > 0 || finding.since < today) {
      finding.reported = today;
      alerts.push({ code, ...found });
    }
    findings.push(finding);
  }
  return {
    state: findings.length > 0 ? { findings } : null,
    alerts,
    unreadable: null,
  };
}
