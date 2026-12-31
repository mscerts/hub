// The date logic of the study guide change banner. Pure and dependency-free: the build uses it to decide
// what a page shows, and the banner's script uses it again in the visitor's browser, so "in 6 days"
// stays exact even when the page was built a day or more ago.

/** How long after a change takes effect the exam page keeps its banner (and the change page opens on "Changes"). */
export const GUIDE_CHANGE_RECENT_DAYS = 30;

const DAY_MS = 86400000;

// A guide states the day its skills count from ("YYYY-MM-DD") or, on some GitHub exams, only the month
// ("YYYY-MM"). A month counts from its 1st. Compared as text it comes before every day of that month and after
// every day of the month before, so `date > today` is right for both.

/** Whether a date is only a month. */
export const isMonth = (date) => /^\d{4}-\d{2}$/.test(date);

/** The first day a date stands for: the date itself, or the 1st of the month. */
export const firstDayOf = (date) => (isMonth(date) ? `${date}-01` : date);

/** Whether date `a` is earlier than date `b`. A month and a day in it are not: the month does not say which day. */
export const isEarlier = (a, b) =>
  isMonth(a) || isMonth(b) ? a.slice(0, 7) < b.slice(0, 7) : a < b;

/** Whole UTC days from `now` to the date `effective` (a day or a month); negative once it has passed. */
export function daysUntil(effective, now = new Date()) {
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  return Math.round(
    (Date.parse(`${firstDayOf(effective)}T00:00:00Z`) - today) / DAY_MS,
  );
}

/**
 * `upcoming` while the effective date is ahead, `recent` from the effective day on (day 0) for
 * `windowDays` days, otherwise null (nothing to show). `month: true` when the guide names only the month.
 */
export function guideChangeWhen(
  effective,
  now = new Date(),
  windowDays = GUIDE_CHANGE_RECENT_DAYS,
) {
  const days = daysUntil(effective, now);
  const month = isMonth(effective) ? { month: true } : {};
  if (days > 0) return { kind: "upcoming", days, ...month };
  if (-days < windowDays)
    return { kind: "recent", daysAgo: days === 0 ? 0 : -days, ...month }; // never -0
  return null;
}

const plural = (n) => `${n} day${n === 1 ? "" : "s"}`;

/**
 * The sentence the banner opens with, for a date label such as "November 16, 2026". `basis` says what the
 * date is: "effective" (the date the guide itself states) or "seen" (the day we saw the change, used when
 * Microsoft states no date). A month ("March 2027") gets no count of days, because nobody knows the day, and
 * neither does a `when` without one (`{ kind: "upcoming" }`), for a text that is read later than it is written.
 */
export function guideChangeSentence(when, dateLabel, basis = "effective") {
  if (when.month)
    return `The skills measured ${when.kind === "upcoming" ? "change" : "changed"} in ${dateLabel}.`;
  if (when.kind === "upcoming")
    return `The skills measured change on ${dateLabel}${when.days === undefined ? "" : ` (in ${plural(when.days)})`}.`;
  const ago =
    when.daysAgo === undefined ? "" : ` (${plural(when.daysAgo)} ago)`;
  if (basis === "seen") {
    if (when.daysAgo === 0)
      return `We saw the skills measured change today, ${dateLabel}.`;
    return `We saw the skills measured change on ${dateLabel}${ago}.`;
  }
  if (when.daysAgo === 0)
    return `The skills measured changed today, ${dateLabel}.`;
  return `The skills measured changed on ${dateLabel}${ago}.`;
}

/** The first words of the banner by the size of the change (`changeSize` in guide-changes/state.mjs). */
export const changeName = (size) =>
  ({
    minor: "MINOR CHANGE",
    moderate: "MODERATE CHANGE",
    major: "MAJOR CHANGE",
  })[size] ?? "STUDY GUIDE CHANGE";
