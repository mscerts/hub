import courseChanges from "../data_files/course-changes.json";
import {
  contentChangeSentence,
  courseContentChanges,
} from "./guide-changes/course-content.mjs";
import { studyGuideHistory } from "./guide-changes/load.mjs";
import { firstRecorded, versionState } from "./guide-changes/state.mjs";
import { GUIDE_CHANGE_RECENT_DAYS } from "./guide-change-date.mjs";
import { changePath, examCodeOfEntry } from "./guide-changes/codes.mjs";
import {
  versionMarks,
  versionsDiffer,
} from "../../scripts/lib/course-next.mjs";
import {
  courseNote,
  upcomingCourseHref,
  upcomingCourseReady,
} from "./guide-changes/course-link.mjs";

// The upcoming courses (src/data_files/courses/<CODE>.next.json), loaded for the build like the histories.
const upcomingCourses = import.meta.glob(
  "/src/data_files/courses/*.next.json",
  {
    eager: true,
    import: "default",
  },
);
const upcomingCourse = (code) =>
  Object.values(upcomingCourses).find((course) => course?.code === code);

// The courses in force, loaded for the build the same way (the upcoming files sit beside them).
const courseFiles = import.meta.glob("/src/data_files/courses/*.json", {
  eager: true,
  import: "default",
});
// The previous courses (src/data_files/courses/<CODE>.previous.json): the course a promoted upcoming course replaced.
const previousCourses = import.meta.glob(
  "/src/data_files/courses/*.previous.json",
  { eager: true, import: "default" },
);
const previousCourse = (code) =>
  Object.values(previousCourses).find((course) => course?.code === code);

const courseInForce = (code) =>
  Object.entries(courseFiles).find(
    ([path, course]) =>
      !path.endsWith(".next.json") &&
      !path.endsWith(".previous.json") &&
      course?.code === code,
  )?.[1];

export { GUIDE_CHANGE_RECENT_DAYS, changePath, examCodeOfEntry };

/** The version a change leads to, as the courses name it (`inputs.guideVersion`): under its first number. */
const changedTo = ({ versions, pair }) =>
  pair ? firstRecorded(versions, pair.to) : undefined;

/**
 * What an exam page needs: the link to the change page and, while a change is upcoming or recent, the
 * banner (and, while the change is upcoming and its upcoming course is complete, the link to that course's tab).
 * null when the exam has no history. The banner's text is built when the site is built; its
 * script recomputes the day count in the visitor's browser (docs/study-guide-changes.md).
 */
export function guideChangeFor(code, now = new Date()) {
  const history = studyGuideHistory(code);
  if (!history) return null;
  const versions = versionState(history, now);
  const state = versions.banner;
  const next = upcomingCourse(code);
  const to = changedTo(versions);
  let courseHref = upcomingCourseHref(code, state, next, to);
  let courseLabel;
  // a course whose guide only reworded tasks is one course with no Upcoming tab to open
  if (
    courseHref &&
    courseView(code, to, courseInForce(code), next) === "single"
  ) {
    courseHref = courseHref.replace("#upcoming", "");
    courseLabel = "See the course with the new wording";
  }
  return {
    href: changePath(code),
    state,
    courseHref,
    courseLabel,
    firstSeen: versions.upcoming?.firstSeen,
    withdrawn: withdrawnChange(versions),
  };
}

/**
 * The announced change Microsoft took back before its day came, `{ asOf, seen }` (the day it was announced for and
 * the day we saw that it was gone), while the skills measured are the ones of before; else undefined. The News page
 * says so, because it had announced the change.
 */
function withdrawnChange({ announced, kind, pair }) {
  return kind === "none" && announced?.change === "withdrawn"
    ? { asOf: announced.asOf, seen: pair.to.firstSeen }
    : undefined;
}

/**
 * What a course page needs: the same banner as the exam page, with the link to the change page and a line about
 * the course itself (which skills it follows, and what changes on the day: `note` for the day the page was
 * built, `noteAfter` for the banner's script to swap in once the change has taken effect). The upcoming tab
 * link is left out: the reader is on the course page already.
 */
export function guideChangeForCourse(code, now = new Date()) {
  const history = studyGuideHistory(code);
  if (!history) return null;
  const versions = versionState(history, now);
  if (!versions.banner) return null;
  const course = courseInForce(code);
  const next = upcomingCourse(code);
  const to = changedTo(versions);
  const view = courseView(code, to, course, next);
  const notes = courseNote(versions.banner, to, course, next, view);
  // a course whose pages did not change has nothing to count: the note already says so
  const content =
    view === "single" ? {} : courseContentSentences(code, to, course, next);
  const join = (a, b) => (a && b ? `${a} ${b}` : a);
  return {
    href: changePath(code),
    state: versions.banner,
    note: join(notes?.now, content.now),
    noteAfter: join(notes?.after, content.after),
  };
}

/** What the Study Guide Changes page needs: the banner's text alone (the page is the link's target). */
export function guideChangeForChangesPage(code, now = new Date()) {
  const state = studyGuideHistory(code)
    ? versionState(studyGuideHistory(code), now).banner
    : null;
  return state ? { state } : null;
}

/**
 * What the page of a course shows for this change: "tabs" when the two versions of the course differ in more than
 * wording, "single" when only wording differs (the page is one course with the reworded tasks marked) and "none"
 * when there is no earlier version to compare with. Decided the way scripts/course-file.mjs decides it when it
 * renders the page, from the same two courses.
 */
function courseView(code, to, course, next) {
  if (upcomingCourseReady(next, to))
    return versionsDiffer(versionMarks({ current: course, next }))
      ? "tabs"
      : "single";
  const previous = previousCourse(code);
  const before = previous?.inputs?.guideVersion?.n;
  const followed = course?.inputs?.guideVersion?.n;
  if (!previous || !(before < followed)) return "none";
  return versionsDiffer(versionMarks({ current: previous, next: course }))
    ? "tabs"
    : "single";
}

/**
 * What the change did to the content of the course, in words, for the banner of a course page: the modules and
 * documentation pages the course gained and lost. While the upcoming course is complete it is worked out from the
 * two courses; once it has taken over, from what course-promote.mjs recorded (src/data_files/course-changes.json,
 * by the guide version the course follows). `now` is for the day the page was built, `after` for the day the change
 * takes effect, when the page shows the upcoming course alone.
 */
function courseContentSentences(code, to, course, next) {
  if (upcomingCourseReady(next, to)) {
    const changes = courseContentChanges(course, next);
    return {
      now: contentChangeSentence(changes, "upcoming"),
      after: contentChangeSentence(changes, "now"),
    };
  }
  const recorded = Object.entries(courseChanges[code] ?? {}).find(
    ([n]) => Number(n) >= to?.n,
  )?.[1];
  const followed = course?.inputs?.guideVersion?.n;
  if (!recorded || !(followed >= to?.n)) return {};
  const sentence = contentChangeSentence(recorded, "now");
  return { now: sentence, after: sentence };
}
