// What the News page shows: the chosen topics and exam, in the address of the page and on the device, and which entries
// are new since the last visit. Pure, for the page's script (src/pages/news/index.astro) and the tests.
import { topics } from "./news-topics.mjs";

/** Stands for the reader's saved exams where a choice otherwise has the code of one exam. */
export const SAVED = "saved";

/**
 * `exam` is a code in small letters, SAVED, or "" for all of them.
 * @typedef {{ topics: string[], exam: string }} NewsChoice
 */

/**
 * A choice from an address or from the device: the topics in the order of the page, without the unknown ones.
 * @param {any} wanted
 * @returns {NewsChoice}
 */
export function cleanChoice(wanted) {
  const slugs = Array.isArray(wanted?.topics) ? wanted.topics : [];
  const exam = String(wanted?.exam ?? "").toLowerCase();
  return {
    topics: topics.map(({ slug }) => slug).filter((slug) => slugs.includes(slug)),
    exam: exam === SAVED || /^[a-z]{2,3}-\d{3,4}$/.test(exam) ? exam : "",
  };
}

/** The choice in an address ("/news/?topics=beta,exams", "/news/?exam=az-104"), or null when the address has none. */
export function choiceInAddress(href) {
  const { searchParams } = new URL(href);
  const choice = cleanChoice({
    topics: (searchParams.get("topics") ?? "").toLowerCase().split(","),
    exam: searchParams.get("exam"),
  });
  return choice.topics.length || choice.exam ? choice : null;
}

/** The same address with this choice, so that a copy of it opens the same view. The rest of the address stays. */
export function addressOf(href, choice) {
  const url = new URL(href);
  const { topics: slugs, exam } = cleanChoice(choice);
  url.searchParams.delete("topics");
  url.searchParams.delete("exam");
  // URLSearchParams would write the comma as %2C
  url.search = [
    url.search.slice(1),
    slugs.length && `topics=${slugs.join(",")}`,
    exam && `exam=${exam}`,
  ]
    .filter(Boolean)
    .join("&");
  return url.href;
}

/** Opening the page again within this time is still the same visit: the marks stay after a reload or a way back. */
export const VISIT_MS = 30 * 60 * 1000;

const isIds = (value) =>
  Array.isArray(value) && value.every((id) => typeof id === "string");

/**
 * Which entries are new since the last visit. The device keeps the ids of the entries it has seen, because the day of
 * an entry says when something happened and not when the page began to list it. `stored` is the record of the last
 * time; anything unreadable counts as a first visit, on which nothing is new.
 * @param {any} stored
 * @param {string[]} ids the entries of the page
 * @param {number} now
 * @returns {{ fresh: Set<string>, since: number | null, record: { at: number, since: number | null, known: string[], seen: string[] } }}
 */
export function newSince(stored, ids, now) {
  const first = !isIds(stored?.known) || !isIds(stored?.seen) || !(stored.at <= now);
  const sameVisit = !first && now - stored.at < VISIT_MS;
  const known = first ? ids : sameVisit ? stored.known : stored.seen;
  const since = first ? null : sameVisit ? (stored.since ?? null) : stored.at;
  const seen = new Set(known);
  return {
    fresh: new Set(ids.filter((id) => !seen.has(id))),
    since,
    record: { at: now, since, known, seen: ids },
  };
}

/** A short id for an entry (FNV-1a of its GUID), so that the device does not have to keep whole GUIDs. */
export function entryId(guid) {
  let hash = 0x811c9dc5;
  for (const char of String(guid)) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}
