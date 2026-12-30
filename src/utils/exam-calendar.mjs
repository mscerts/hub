// The calendar of exam dates (/news/calendar.ics): when an exam retires, when the skills of an exam change and when a
// voucher offer ends, as all-day entries for a calendar app that subscribes to it. Pure: src/utils/news.ts passes the
// data in, tests/scripts/exam-calendar.test.mjs checks the file.
import { firstDayOf, isMonth } from "./guide-change-date.mjs";
import { onDate } from "./guide-changes/state.mjs";
import { examPages, isoDay } from "./rss-updates.mjs";

const DAY_MS = 86400000;

/** How long an entry stays in the file after its day. */
export const PAST_DAYS = 180;

/** Every calendar app shows this name for the subscription. */
export const CALENDAR_NAME = "Microsoft exam dates (MSFTHub)";

/**
 * One day in the calendar. The `id` stays the same when the text changes, so that a calendar app replaces the entry
 * instead of adding a second one; `link` is a path of the site.
 * @typedef {{ id: string, day: string, title: string, text: string, link: string }} CalendarEntry
 */

/**
 * The entries from half a year ago on, oldest first:
 * - the retirements of `retiringExams` (src/data_files/retiring-exams.json);
 * - the study guide changes of `changeLog(code, now)` (guide-changes/state.mjs), on the day the skills change. A
 *   change that Microsoft moved or took back before its day is not in that log, so it leaves the calendar as well;
 * - the last day of an offer, when its voucher page states one (`voucherEnds`).
 * @returns {CalendarEntry[]}
 */
export function calendarEntries({
  retiringExams,
  changeLog,
  vouchers,
  docsIds,
  archiveIds,
  now = new Date(),
}) {
  const pages = examPages(docsIds, archiveIds);
  /** @type {CalendarEntry[]} */
  const entries = [];

  for (const { code, name, retirementDate, replacementCode } of retiringExams ??
    [])
    entries.push({
      id: `retirement-${code}`,
      day: retirementDate,
      title: `Exam ${code} retires`,
      text: `Microsoft retires Exam ${code}${name ? `: ${name}` : ""}.${replacementCode ? ` Its replacement is Exam ${replacementCode}.` : ""}`,
      link: pages.get(code) ?? "/certs/",
    });

  for (const [code, page] of pages)
    for (const { kind, date, summary, dateNote } of changeLog?.(code, now) ??
      [])
      if (kind !== "withdrawn" && summary)
        entries.push({
          id: `study-guide-${code}-${date}`,
          day: firstDayOf(date),
          title: `Exam ${code}: study guide changes${isMonth(date) ? ` ${onDate(date)}` : ""}`,
          text: [dateNote, summary].filter(Boolean).join(" "),
          // a retired exam has no change page
          link: page.startsWith("/certs/archive/")
            ? page
            : `/certs/changelog/${code.toLowerCase()}/`,
        });

  for (const { id, data } of vouchers ?? [])
    if (data?.voucherEnds && data.voucherCategory && data.draft !== true)
      entries.push({
        id: id.replace("/", "-"),
        day: new Date(data.voucherEnds).toISOString().slice(0, 10),
        title: `Last day of the offer: ${data.title}`,
        text: data.description ?? "",
        link: `/certs/${id}/`,
      });

  const oldest = now.getTime() - PAST_DAYS * DAY_MS;
  // a change that was announced and has taken effect is in the log twice, with the same day
  return [...new Map(entries.map((entry) => [entry.id, entry])).values()]
    .filter(({ day }) => (isoDay(day) ?? 0) >= oldest)
    .sort((a, b) => (a.day + a.id < b.day + b.id ? -1 : 1));
}

const escapeText = (text) =>
  text.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");

/** A line has at most 75 octets. A longer one goes on in the next line, after a space. */
function fold(line) {
  const parts = [];
  let part = "";
  for (const char of line) {
    if (Buffer.byteLength(part + char) > 75) {
      parts.push(part);
      part = " ";
    }
    part += char;
  }
  return [...parts, part].join("\r\n");
}

const compactDay = (time) =>
  new Date(time).toISOString().slice(0, 10).replaceAll("-", "");

/** The file (RFC 5545), written on the day of `now`. */
export function calendarFile(entries, { siteUrl, now = new Date() }) {
  const events = entries.flatMap(({ id, day, title, text, link }) => {
    const { href, hostname } = new URL(link, siteUrl);
    return [
      "BEGIN:VEVENT",
      `UID:${id.toLowerCase()}@${hostname}`,
      `DTSTAMP:${compactDay(now)}T000000Z`,
      `DTSTART;VALUE=DATE:${compactDay(isoDay(day))}`,
      // the day after the last one
      `DTEND;VALUE=DATE:${compactDay(isoDay(day) + DAY_MS)}`,
      `SUMMARY:${escapeText(title)}`,
      // Google Calendar shows no URL field, so the link is in the text as well
      `DESCRIPTION:${escapeText(`${text}\n\n${href}`.trim())}`,
      `URL:${href}`,
      // the reader is not busy on that day
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    ];
  });
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MSFTHub//Exam dates//EN",
    `NAME:${escapeText(CALENDAR_NAME)}`,
    `X-WR-CALNAME:${escapeText(CALENDAR_NAME)}`,
    // apps that follow it ask for the file once a day
    "REFRESH-INTERVAL;VALUE=DURATION:P1D",
    "X-PUBLISHED-TTL:P1D",
    ...events,
    "END:VCALENDAR",
  ]
    .map((line) => `${fold(line)}\r\n`)
    .join("");
}
