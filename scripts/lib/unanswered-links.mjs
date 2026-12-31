/**
 * The links that never give the external link check a clear answer: the website refuses the check, asks for a pause,
 * reports a server error or takes too long. lychee calls that a warning, so a page that is gone would never be noticed.
 *
 * The tracker remembers since when a link has been without a clear answer: { firstSeen, reason, opened? }. On its
 * tenth day a link goes into one running issue, to be opened by hand. A person who closes that issue has opened its
 * links (`opened`), and each of them is asked about again half a year later. One clear answer in between is as good as
 * a visit: the count starts again.
 */

import { closedByHand, keepListIssue } from "./list-issue.mjs";

export const UNANSWERED_ISSUE_TITLE = "Link Checker: links to open by hand";
/** A link is listed on this day without a clear answer, the first one included: ten daily runs in a row. */
export const UNANSWERED_DAYS = 10;
/** How long a link that a person has opened is left alone. */
export const OPEN_AGAIN_DAYS = 180;

const MAX_ROWS = 80;
const MAX_FILES = 3;

const daysBetween = (from, to) =>
  (Date.parse(to) - Date.parse(from)) / 86_400_000;

const isDue = ({ firstSeen, opened }, today) =>
  opened
    ? daysBetween(opened, today) >= OPEN_AGAIN_DAYS
    : daysBetween(firstSeen, today) >= UNANSWERED_DAYS - 1;

/**
 * The records after a run. `results` are the links of the run that did not answer fine (collectResults); a "warning"
 * is no clear answer. A record keeps its first day and reason, so a link that stays silent changes nothing in the
 * tracker. One that got a clear answer, or left the site, is forgotten, unless a person opened it lately.
 */
export function advanceUnanswered(previous, results, today) {
  const next = {};
  for (const [url, record] of Object.entries(previous))
    if (record.opened && !isDue(record, today)) next[url] = record;
  for (const { url, kind, reason } of results.values())
    if (kind === "warning")
      next[url] ??= previous[url] ?? { firstSeen: today, reason };
  return next;
}

/** The links that have to be opened by hand, by address: [{ url, firstSeen, reason, opened? }]. */
export const dueLinks = (records, today) =>
  Object.entries(records)
    .filter(([, record]) => isDue(record, today))
    .map(([url, record]) => ({ url, ...record }))
    .sort((a, b) => (a.url < b.url ? -1 : 1));

/** A link to click on, without the characters that would end it or the table cell. */
const linkCell = (url) =>
  `<${url.replace(/[`|<>\s]/g, (sign) => encodeURIComponent(sign))}>`;

/**
 * The issue text. `placesOf(url)` gives the files that contain the link, or the built pages when no file has it as
 * written: names without line numbers, so that an edit elsewhere in a file does not change the text.
 */
export function buildUnansweredBody(links, placesOf) {
  const rows = links.slice(0, MAX_ROWS).map((link) => {
    const places = placesOf(link.url);
    const more = places.length - MAX_FILES;
    const names = places.slice(0, MAX_FILES).map((place) => `\`${place}\``);
    const since = link.opened
      ? `${link.firstSeen}, opened by hand on ${link.opened}`
      : link.firstSeen;
    return `| ${linkCell(link.url)} | ${link.reason} | ${since} | ${names.join(", ")}${more > 0 ? ` and ${more} more` : ""} |`;
  });
  return [
    `The daily link check has had no clear answer from these links for ${UNANSWERED_DAYS} days or longer: the website refuses the check, asks for a pause, reports a server error or takes too long. The check only calls that a warning, so it would not notice when such a page is gone.`,
    "",
    "| Link | Answer | Since | Where |",
    "| --- | --- | --- | --- |",
    ...rows,
    ...(links.length > rows.length
      ? ["", `And ${links.length - rows.length} more.`]
      : []),
    "",
    "### What to do",
    "",
    "1. Open each link in a private window.",
    "2. If a page is gone, treat its link like a dead one: use the verified new address, or remove the card and anything on the page that depends on it. Never guess an address.",
    `3. When the others work, close this issue. The check then leaves them alone for ${OPEN_AGAIN_DAYS} days before it asks again; a link that is new to the list gets a new issue.`,
    "",
    "If nearly every link of one website is here, that website has started to refuse the check: give it a slower pace in `lychee-external.toml` (`[hosts]`).",
  ].join("\n");
}

/**
 * Brings the issue in line with the records and returns { records, due, note }: the records to keep (with the day on
 * which a person opened the links), the links that are on the list now, and what was done.
 */
export function keepUnansweredIssue({
  gh,
  enabled,
  label,
  look,
  records,
  today,
  placesOf,
}) {
  const next = { ...records };
  const title = UNANSWERED_ISSUE_TITLE;
  let due = dueLinks(next, today);
  if (enabled && due.length) {
    const closed = closedByHand(gh, { title, label, today });
    for (const { url } of closed ? due : [])
      if (closed.body.includes(linkCell(url)))
        next[url] = { ...next[url], opened: closed.closedAt.slice(0, 10) };
    due = dueLinks(next, today);
  }
  const body = due.length ? buildUnansweredBody(due, placesOf) : "";
  const result = (note) => ({ records: next, due, body, note });
  if (!enabled) return result("not touched");
  try {
    return result(
      keepListIssue({
        gh,
        title,
        label,
        look,
        body,
        changed: `The list changed in the link check of ${today}.`,
        empty: `Every link of the list has given a clear answer or left the site by the link check of ${today}.`,
        today,
      }),
    );
  } catch (err) {
    // a list that cannot be raised fails the run, which comes back to it; an old issue that stays open does not
    if (due.length) throw err;
    return result(`not closed, the next run tries again (${err.message})`);
  }
}
