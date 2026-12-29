/**
 * Microsoft's own list of the practice assessments and the short link of each (aka.ms/AB100-PA), compared with the
 * practice assessment cards of the exam pages. Pure functions; scripts/learn-content-watch.mjs does the reading.
 * Runbook: docs/monitors/learn-content-watch.md.
 *
 * A wrong or replaced address cannot be found by opening it: AI Skills Navigator answers 200 to every address, and
 * Learn to every assessment id on the page of an exam that has an assessment. Microsoft's list and the short links say
 * which address belongs to which exam.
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

/** The name of Microsoft's short link for the practice assessment of an exam: AB100-PA. */
export const shortLinkName = (code) => `${code.replace("-", "")}-PA`;
export const shortLink = (code) => `https://aka.ms/${shortLinkName(code)}`;

const CREDENTIAL_RE = /^https:\/\/[^/]+\/credentials\/[^/?#]+$/;

/**
 * What a short link says, from the status and the Location header of its answer (the redirect is not followed):
 *   { address }     it opens a practice assessment, in the hub's form
 *   { none: true }  there is no such link (aka.ms sends an unknown name to a Bing page)
 *   { other }       it opens something else
 *   { unread }      the answer is no evidence; the reason
 */
export function readShortLink(status, location) {
  if (status === 404 || status === 410) return { none: true };
  if (!(status >= 300 && status < 400) || !location)
    return { unread: `status ${status ?? "network error"}` };
  let url;
  try {
    url = new URL(location, "https://aka.ms");
  } catch {
    return { unread: `status ${status} with an unusable address` };
  }
  if (/(^|\.)bing\.com$/i.test(url.hostname)) return { none: true };
  const asn = asnAddress(url.href);
  const address = asn ? CREDENTIAL_RE.test(asn) && asn : hubAddress(url.href);
  return address ? { address } : { other: url.href };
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
 *   extra    addresses of cards that the list does not have for this exam (a card marked as legacy does not count, nor
 *            one that Microsoft's short link for the exam opens: the list is edited by hand and lags behind)
 */
export function compareWithList(cards, addresses, shortAddress = null) {
  const onPage = new Set(cards.map((card) => practiceKey(card.href)));
  const onList = new Set(addresses.map(practiceKey));
  if (shortAddress) onList.add(practiceKey(shortAddress));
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

/** The list or the short links could not be read: the open findings stay, and it is said once, after `failureDays` days. */
function notRead(previous, reason, today, failureDays) {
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

/**
 * The next state of the comparison and what to report. Pure.
 *   previous     the tracker's `practiceList`: { findings: [{ code, missing, extra, since, reported? }],
 *                failedSince?, failureReported? }, or undefined when nothing was open
 *   listed       parsePracticeList(...), or null when the list could not be read (`reason` says why)
 *   pages        [{ code, practiceCards: [{ title, href }] }], the exam pages in code order
 *   known        Map code -> address that the exam's own Learn page already gave (reported on its own)
 *   short        Map code -> address that Microsoft's short link for the exam opens
 *   unread       Set of the codes whose short link could not be read: it might confirm an address the list lacks, so
 *                nothing new is concluded about one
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
  short = new Map(),
  unread = new Set(),
  today,
  failureDays = 5,
}) {
  if (!listed) return notRead(previous, reason, today, failureDays);
  const before = new Map((previous?.findings ?? []).map((f) => [f.code, f]));
  const findings = [];
  const alerts = [];
  for (const { code, practiceCards } of pages) {
    const found = compareWithList(
      practiceCards,
      listed.get(code) ?? [],
      short.get(code),
    );
    if (!found) continue;
    const old = before.get(code);
    if (unread.has(code)) {
      found.extra = found.extra.filter((a) => old?.extra.includes(a));
      if (!found.missing.length && !found.extra.length) continue;
    }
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

/**
 * The same for the short links: { state, alerts, elsewhere, unreadable }.
 *   previous     the tracker's `practiceShortLinks`: { findings: [{ code, address, since }], failedSince?,
 *                failureReported? }, or undefined when nothing was open
 *   links        Map code -> address the short link opens, or null when they could not be read (`reason` says why)
 *   unread       Set of the codes whose short link gave no evidence this time: an open finding stays
 *   listed       Microsoft's list (parsePracticeList), or null when it could not be read
 * Where the list names an assessment of the exam, the list counts: a short link can open a page of AI Skills Navigator
 * that shows no assessment (GH-100, opened signed in on 2026-12-30). `elsewhere` has the codes of those short links,
 * for the log. For any other exam an address the page lacks is reported at once and once, until the short link opens
 * another one; not while the list cannot be read, because it may name the exam.
 */
export function evaluateShortLinks({
  previous,
  links,
  reason = "",
  unread = new Set(),
  pages,
  listed,
  today,
  failureDays = 5,
}) {
  if (!links)
    return {
      ...notRead(previous, reason, today, failureDays),
      elsewhere: [],
    };
  const before = new Map((previous?.findings ?? []).map((f) => [f.code, f]));
  const findings = [];
  const alerts = [];
  const elsewhere = [];
  for (const { code, practiceCards } of pages) {
    const old = before.get(code);
    const address = links.get(code);
    if (!address) {
      if (old && unread.has(code)) findings.push(old);
      continue;
    }
    const key = practiceKey(address);
    const same = (other) => practiceKey(other) === key;
    if (practiceCards.some((card) => same(card.href))) continue;
    if (listed?.get(code)?.length) {
      if (!listed.get(code).some(same)) elsewhere.push(code);
      continue;
    }
    if (old && (!listed || same(old.address))) {
      findings.push(old);
      continue;
    }
    if (!listed) continue;
    findings.push({ code, address, since: today });
    alerts.push({
      code,
      address,
      alsoOn: pages
        .filter((page) => page.practiceCards.some((card) => same(card.href)))
        .map((page) => page.code),
    });
  }
  return {
    state: findings.length > 0 ? { findings } : null,
    alerts,
    elsewhere,
    unreadable: null,
  };
}
