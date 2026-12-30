export const examStatuses = {
  azure: {
    "AI-300": { text: "NEW", variant: "success", since: "2026-09-24" },
    "AI-500": { text: "NEW", variant: "success", since: "2026-09-30" },
    "AZ-400": { text: "RETIRING", variant: "danger" },
    "AZ-401": {
      text: "NEW",
      variant: "success",
      since: "2026-12-28",
      leftBeta: true,
      betaResultsOut: "2026-12-30",
    },
    "AZ-800": { text: "RETIRED", variant: "note" },
    "AZ-801": { text: "RETIRED", variant: "note" },
    "AZ-802": { text: "NEW", variant: "success", since: "2026-09-24" },
    "DP-800": { text: "NEW", variant: "success", since: "2026-09-24" },
    "DP-1000": { text: "POTENTIAL", variant: "note", since: "2026-12-22" },
  },
  github: {
    "GH-600": { text: "NEW", variant: "success", since: "2026-09-24" },
    "GH-700": { text: "BETA", variant: "tip" },
  },
  aibusiness: {
    "AB-330": { text: "BETA", variant: "tip" },
    "AB-400": { text: "NEW", variant: "success", since: "2026-10-16" },
    "AB-620": { text: "NEW", variant: "success", since: "2026-09-24" },
    "AB-650": { text: "NEW", variant: "success", since: "2026-10-31" },
  },
  microsoft365: {
    "MS-102": { text: "RETIRED", variant: "note" },
  },
  office: {},
  security: {
    "SC-500": { text: "NEW", variant: "success", since: "2026-09-24" },
  },
  power: {},
  dynamics: {
    "MB-330": { text: "RETIRING", variant: "danger" },
  },
};

// Statuses describe the current exam lifecycle state. Add an exam here when
// Microsoft confirms that it has moved from beta to general availability.
// RETIRING becomes RETIRED once the retirement date in retiring-exams.json has
// passed (the same cut-off as the RetirementBanner: the date is before today,
// UTC); the tracker entry stays as history.
//
// POTENTIAL is an exam Microsoft says it is considering and has not confirmed
// ("Potential Exam Treatment" in docs/pages/potential-and-at-risk-exams.md). It carries `since`, the day Microsoft
// said so: the News page and the feeds publish the exam under that day, and the
// badge does not expire. UPCOMING is only for an exam that Microsoft has confirmed.
//
// NEW replaces BETA for the first NEW_BADGE_DAYS days of a generally available
// exam. It carries `since`, the day the hub recorded the exam as GA (the day
// the beta monitor flagged it, or the day BETA was removed; this is not
// necessarily Microsoft's launch day), and it expires by itself: the site
// shows it through `visibleExamStatuses`, which leaves it out from the 90th
// day on, at the next build. The entry can stay in this file afterwards or be
// deleted; nothing needs to remove it.
//
// `leftBeta: true` on a NEW exam says that it came out of beta on its `since`
// day. For the next 10 business days its page then tells the people who took it
// during the beta when to expect their result (src/utils/beta-results.mjs).
// When Microsoft has released the results, add the day as `betaResultsOut`: the
// page then says that they are out, and the News page announces it. When
// Microsoft announced another time for an exam's results, `betaResultWeeks: 8`
// says so (GH-700, "approximately eight weeks after the beta period concludes").
export const NEW_BADGE_DAYS = 90;

const DAY_MS = 86_400_000;

/** The UTC midnight of a YYYY-MM-DD string that is a real day, else null. */
function utcDay(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const time = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== iso
    ? null
    : time;
}

/** Today as a UTC day, from a Date or a YYYY-MM-DD string (a bad string is an error, not "never"). */
function todayDay(today) {
  const day =
    today instanceof Date
      ? Date.UTC(
          today.getUTCFullYear(),
          today.getUTCMonth(),
          today.getUTCDate(),
        )
      : utcDay(today);
  if (day === null) throw new Error(`Not a date: ${String(today)}`);
  return day;
}

/**
 * A maintainer writes `since` as their own calendar day and the checks count in
 * UTC, so a `since` up to this many days ahead of the UTC day still counts as
 * today (for someone in UTC+2 the day starts two hours before UTC's does).
 */
export const NEW_BADGE_SKEW_DAYS = 1;

/**
 * Whether a status is shown today. Every status is, except NEW: it needs a real
 * `since` day and is shown while fewer than NEW_BADGE_DAYS days have passed
 * since it (the day itself is day 0). A NEW without a valid `since`, or dated
 * more than NEW_BADGE_SKEW_DAYS ahead of the UTC day, is not shown.
 */
export function isExamStatusVisible(status, today = new Date()) {
  if (status?.text !== "NEW") return true;
  const since = utcDay(status.since);
  if (since === null) return false;
  const age = Math.round((todayDay(today) - since) / DAY_MS);
  return age >= -NEW_BADGE_SKEW_DAYS && age < NEW_BADGE_DAYS;
}

/**
 * Whether the hub marks an exam POTENTIAL. Such an exam has no study guide yet,
 * so its page has neither a Study Guide card nor a Study Guide Changes card, and
 * no Study Guide Changes page is built for it (docs/study-guide-changes.md).
 */
export function isPotentialExam(code) {
  return Object.values(examStatuses).some(
    (exams) => exams[code]?.text === "POTENTIAL",
  );
}

/**
 * examStatuses as the site shows them: expired and invalid NEW entries left
 * out, and `since` dropped, so a badge is just { text, variant }. The tests pass
 * a list of their own, so that no exam's real status is written into a test.
 */
export function visibleExamStatuses(
  today = new Date(),
  statuses = examStatuses,
) {
  return Object.fromEntries(
    Object.entries(statuses).map(([area, exams]) => [
      area,
      Object.fromEntries(
        Object.entries(exams)
          .filter(([, status]) => isExamStatusVisible(status, today))
          .map(([code, { text, variant }]) => [code, { text, variant }]),
      ),
    ]),
  );
}

/**
 * How long a retired exam stays in the landing page's "Recent status changes"
 * list: counted from its retirement date (day 0, when the exam is still
 * RETIRING), so the last day listed is the date + 89. The RETIRED badge itself
 * stays in the sidebar and on the page for good.
 */
export const RETIRED_LISTED_DAYS = 90;

/**
 * visibleExamStatuses as the landing page's "Recent status changes" list shows
 * them: a RETIRED exam is only listed for RETIRED_LISTED_DAYS days after its
 * retirement date. `retirementDates` maps an exam code to the retirementDate
 * (YYYY-MM-DD) of its retiring-exams.json entry; a RETIRED exam without a real
 * date there, or whose date is still ahead, is left out of the list (the
 * Retiring Exam Monitor reports a RETIRED badge without a tracker entry).
 */
export function recentExamStatuses(
  retirementDates,
  today = new Date(),
  statuses = examStatuses,
) {
  const now = todayDay(today);
  return Object.fromEntries(
    Object.entries(visibleExamStatuses(today, statuses)).map(
      ([area, exams]) => [
        area,
        Object.fromEntries(
          Object.entries(exams).filter(([code, status]) => {
            if (status.text !== "RETIRED") return true;
            const retired = utcDay(retirementDates?.[code]);
            if (retired === null) return false;
            const age = Math.round((now - retired) / DAY_MS);
            return age >= 0 && age < RETIRED_LISTED_DAYS;
          }),
        ),
      ],
    ),
  );
}

export const examStatusNames = {
  NEW: "New",
  BETA: "Beta",
  GA: "Generally Available",
  AT_RISK: "At risk",
  RETIRING: "Retiring",
  RETIRED: "Retired",
  UPCOMING: "Upcoming",
  POTENTIAL: "Potential",
};

export const examStatusStyles = {
  NEW: "bg-green-100 text-green-800 dark:bg-green-400/15 dark:text-green-300",
  BETA: "bg-[#fae8ff] text-[#86198f] dark:bg-[#d946ef]/15 dark:text-[#f0abfc]",
  GA: "bg-green-100 text-green-800 dark:bg-green-400/15 dark:text-green-300",
  AT_RISK:
    "bg-amber-100 text-amber-950 dark:bg-amber-400/15 dark:text-amber-300",
  RETIRING: "bg-red-100 text-red-800 dark:bg-red-400/15 dark:text-red-300",
  RETIRED: "bg-gray-100 text-gray-700 dark:bg-[#64748b]/15 dark:text-[#cbd5e1]",
  UPCOMING: "bg-blue-100 text-blue-800 dark:bg-blue-400/15 dark:text-blue-300",
  POTENTIAL:
    "bg-[#ede9fe] text-[#5b21b6] dark:bg-[#8b5cf6]/15 dark:text-[#c4b5fd]",
};

export const voucherBadgeStyles = {
  "100%":
    "bg-[#fae8ff] text-[#86198f] dark:bg-[#d946ef]/15 dark:text-[#f0abfc]",
  "50%":
    "bg-orange-100 text-orange-800 dark:bg-orange-400/15 dark:text-orange-300",
  Special: "bg-blue-100 text-blue-800 dark:bg-blue-400/15 dark:text-blue-300",
};
