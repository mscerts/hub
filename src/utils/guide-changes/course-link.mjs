// The link from an exam page's study guide banner to the course page of the exam while a change is upcoming
// (docs/course-next.md). Pure: guide-change.mjs loads the upcoming courses at build time and passes one here.
import { onDate, prettyDate, untilDate } from "./state.mjs";

const capital = (text) => text[0].toUpperCase() + text.slice(1);

/** Whether an upcoming course has nothing left to build or confirm. */
export function upcomingCourseComplete(next) {
  const pending = next?.pending;
  return (
    !pending ||
    ["added", "confirm", "foundations"].every(
      (key) => (pending[key] ?? []).length === 0,
    )
  );
}

/**
 * Whether an upcoming course is ready for the change to the guide version `to`: it is complete, and it was made for
 * that version and not for one that Microsoft has replaced since.
 */
export function upcomingCourseReady(next, to) {
  return Boolean(
    next &&
    upcomingCourseComplete(next) &&
    (next.inputs?.guideVersion?.n ?? 0) >= (to?.n ?? Infinity),
  );
}

/**
 * The address of the upcoming tab of the exam's course page, or undefined: only while the banner says the change
 * is upcoming (from the effective day the page is the new course alone) and only when the upcoming course is ready
 * for the version `to` (the page has the tab then; the tab link `#upcoming` opens it).
 */
export function upcomingCourseHref(code, state, next, to) {
  if (state?.kind !== "upcoming" || !upcomingCourseReady(next, to))
    return undefined;
  return `/certs/courses/${code.toLowerCase()}/#upcoming`;
}

/** The code of a course page from its docs entry id ("courses/ab-410" -> "AB-410"); null for anything else, a review copy included. */
export function courseCodeOfEntry(id) {
  const match = String(id).match(/^courses\/([a-z]{2,3}-\d{2,4})$/);
  return match ? match[1].toUpperCase() : null;
}

/**
 * What a course page's banner adds about the course itself, from the version the page is about (`to`, the
 * banner's newer version), the course in force and the upcoming course. Two sentences: `now` for the day the
 * page was built and `after` for the day the change takes effect (the banner's script swaps them, so a page
 * built the day before still says the right thing). A course names the guide version it follows
 * (`inputs.guideVersion.n`); from the effective day the page shows the upcoming course alone, when there is a
 * complete one (docs/course-next.md). undefined when the course does not name its version. `view` is what the
 * page shows: "tabs" (two versions that differ in more than wording), "single" (one course, only the wording
 * differs) or "none" (no earlier version to compare with). The note tells a reader which tab is theirs. `text: true`
 * is for a copy of the page without tabs (the Markdown copy, the MCP server), which holds the course in force only:
 * its note says which course it is and where the other one is.
 */
export function courseNote(
  state,
  to,
  course,
  next,
  view = "tabs",
  { text = false } = {},
) {
  const followed = course?.inputs?.guideVersion?.n;
  if (!state || !Number.isInteger(to?.n) || !Number.isInteger(followed))
    return undefined;
  const upcomingReady = upcomingCourseReady(next, to);
  const updated = followed >= to.n;
  const { effective } = state;
  const day = effective ? prettyDate(effective) : "the effective day";
  const on = effective ? onDate(effective) : "on the effective day";
  const until = effective ? untilDate(effective) : "until the day before";
  const follows =
    view === "single"
      ? "This course follows the new skills; only the wording of some tasks changed."
      : "This course follows the new skills.";
  const older = text
    ? `The course for the skills measured ${until} is on the Previous tab of the course page.`
    : `The Previous tab is the course for the skills measured ${until}.`;
  const after =
    updated || upcomingReady
      ? view === "tabs"
        ? `${follows} ${older}`
        : follows
      : "This course has not been updated for the new skills yet.";
  if (state.kind !== "upcoming") return { now: after, after };
  const now = updated
    ? after
    : upcomingReady
      ? view === "single"
        ? "The course below already uses the new wording, and its modules and documentation pages are the same as before."
        : text
          ? `This is the course for the skills measured ${until}. The course for the new skills is on the Upcoming tab of the course page.`
          : `Taking the exam before ${day}? Use the Current tab. ${capital(on)} or later? Use the Upcoming tab.`
      : "This course follows the current skills and will be updated for the new ones.";
  return { now, after };
}
