// The banner of a study guide change in plain text, for the two places that hand a page on without its look: the
// Markdown copies (src/pages/certs/[...slug].md.ts) and the MCP server (mcp-worker/scripts/bundle.ts). Both are
// written before the day they are read, so the sentences name the date and leave out the count of days. Pure: the
// callers read the history and the courses. Runbook: docs/study-guide-changes.md.
import {
  versionMarks,
  versionsDiffer,
} from "../../../scripts/lib/course-next.mjs";
import {
  GUIDE_CHANGE_RECENT_DAYS,
  changeName,
  firstDayOf,
  guideChangeSentence,
  isMonth,
} from "../guide-change-date.mjs";
import { upcomingCourseReady } from "./course-link.mjs";
import { firstRecorded, prettyDate } from "./state.mjs";

/** The version a change leads to, as the courses name it (`inputs.guideVersion`): under its first number. */
export const changedTo = ({ versions, pair }) =>
  pair ? firstRecorded(versions, pair.to) : undefined;

/**
 * What the page of a course shows for the change to the version `to`: "tabs" when the two versions of the course
 * differ in more than wording, "single" when only wording differs (the page is one course with the reworded tasks
 * marked) and "none" when there is no earlier version to compare with. Decided the way scripts/course-file.mjs
 * decides it when it renders the page, from the same courses: the one in force, the upcoming and the previous one.
 */
export function courseView(to, { course, next, previous }) {
  if (upcomingCourseReady(next, to))
    return versionsDiffer(versionMarks({ current: course, next }))
      ? "tabs"
      : "single";
  const before = previous?.inputs?.guideVersion?.n;
  const followed = course?.inputs?.guideVersion?.n;
  if (!previous || !(before < followed)) return "none";
  return versionsDiffer(versionMarks({ current: previous, next: course }))
    ? "tabs"
    : "single";
}

/**
 * The words of a banner (`versionState(...).banner`) without its count of days: `before` for a reader before the
 * day (or month) `date`, `after` from that day on, `summary` what Microsoft changed, `reworded` the old and new
 * words of the tasks when only a few were reworded. `firstDay` and `lastDay` are the days from which `after` holds
 * and until which the site tells of the change.
 */
export function changeWords(banner) {
  const { effective: date, basis, dateNote, summary, reworded } = banner;
  const firstDay = firstDayOf(date);
  const sentence = (kind) =>
    guideChangeSentence(
      { kind, month: isMonth(date) },
      prettyDate(date),
      basis,
    );
  return {
    date,
    firstDay,
    lastDay: new Date(
      Date.parse(`${firstDay}T00:00:00Z`) +
        (GUIDE_CHANGE_RECENT_DAYS - 1) * 86400000,
    )
      .toISOString()
      .slice(0, 10),
    before: [sentence("upcoming"), dateNote].filter(Boolean).join(" "),
    after: sentence("recent"),
    summary,
    ...(reworded ? { reworded } : {}),
  };
}

/**
 * The banner of a page as the box at the top of its Markdown copy; "" for a page without one. `change` is what the
 * page itself gets (guideChangeFor and guideChangeForCourse in ../guide-change.mjs).
 */
export function changeMarkdown(change) {
  if (!change?.state) return "";
  const { state, href, courseHref, courseLabel, textNote, textHref } = change;
  const upcoming = state.kind === "upcoming";
  const words = changeWords(state);
  return [
    `**${changeName(state.size)} · ${upcoming ? "UPCOMING" : "RECENT"}:**`,
    `${upcoming ? words.before : words.after} ${words.summary}`,
    words.reworded
      ?.map((task) => `* "${task.old}" is now "${task.new}"`)
      .join("\n> "),
    textNote,
    `[See what changed](${href})`,
    courseHref && `[${courseLabel}](${courseHref})`,
    textHref && `[Open the Upcoming tab of the course page](${textHref})`,
  ]
    .filter(Boolean)
    .map((paragraph) => `> ${paragraph}\n`)
    .join(">\n");
}
