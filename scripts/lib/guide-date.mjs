/**
 * The date a study guide states for its skills measured, read from a heading. Microsoft writes the day ("Skills
 * measured as of October 14, 2026") or, on some GitHub exams, only the month ("as of July 2026"). There is one
 * reader for the version history (guide-history.mjs) and the courses (course-guide.mjs).
 *
 * A date is "YYYY-MM-DD", or "YYYY-MM" when the guide names only the month. How a month is compared and shown is in
 * src/utils/guide-change-date.mjs. Pure; the rules are in docs/study-guide-changes.md ("The date of a version").
 */
const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/** "October", "Oct" or "Sept" -> 1 to 12; any other word -> 0. */
function monthNumber(word) {
  const name = word.toLowerCase();
  if (name.length < 3) return 0;
  return MONTHS.findIndex((month) => month.startsWith(name)) + 1;
}

/** The words a date follows. "Prior to" is not one of them: that is the date of the version after it. */
const LEAD =
  /\b(?:as of|from|since|starting|beginning|effective)(?:\s+(?:as of|from|on))?\s+/gi;

/** How the date is written: ISO, "October 14, 2026", "14 October 2026" and "October 2026", also with "Oct". */
const FORMS = [
  [/^(\d{4})-(\d{2})-(\d{2})(?!\d)/, (m) => [m[1], Number(m[2]), Number(m[3])]],
  [
    /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?!\d)/i,
    (m) => [m[3], monthNumber(m[1]), Number(m[2])],
  ],
  [
    /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?,?\s+(\d{4})(?!\d)/i,
    (m) => [m[3], monthNumber(m[2]), Number(m[1])],
  ],
  [/^([a-z]+)\.?,?\s+(\d{4})(?!\d)/i, (m) => [m[2], monthNumber(m[1]), null]],
];

/** "2026-10-14" or "2026-10" for a date that exists, else null. */
function isoOf([year, month, day]) {
  if (month < 1 || month > 12) return null;
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  if (day === null) return prefix;
  const date = new Date(Date.UTC(Number(year), month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? date.toISOString().slice(0, 10)
    : null;
}

/**
 * The date in the text of a heading, `{ text, iso }` (`text` as Microsoft wrote it), or null when it states none
 * that can be read.
 */
export function statedDate(heading) {
  const words = String(heading).replace(/\s+/g, " ");
  for (const lead of words.matchAll(LEAD)) {
    const rest = words.slice(lead.index + lead[0].length);
    for (const [form, parts] of FORMS) {
      const match = rest.match(form);
      const iso = match && isoOf(parts(match));
      if (iso) return { text: match[0], iso };
    }
  }
  return null;
}

/** Whether a heading names a year although no date can be read from it: Microsoft wrote it in a new way. */
export const hasUnreadDate = (heading) =>
  /\b20\d{2}\b/.test(heading) &&
  !/\bprior to\b/i.test(heading) &&
  !statedDate(heading);
