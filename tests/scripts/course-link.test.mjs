import assert from "node:assert/strict";
import test from "node:test";
import {
  courseCodeOfEntry,
  courseNote,
  upcomingCourseComplete,
  upcomingCourseHref,
} from "../../src/utils/guide-changes/course-link.mjs";

const upcoming = { kind: "upcoming" };

test("a complete upcoming course counts as complete; anything left to build or confirm does not", () => {
  assert.equal(upcomingCourseComplete({}), true);
  assert.equal(upcomingCourseComplete({ pending: {} }), true);
  assert.equal(
    upcomingCourseComplete({ pending: { added: [], confirm: [] } }),
    true,
  );
  for (const key of ["added", "confirm", "foundations"])
    assert.equal(
      upcomingCourseComplete({ pending: { [key]: ["x"] } }),
      false,
      key,
    );
  assert.equal(
    upcomingCourseComplete(undefined),
    true,
    "no pending list at all",
  );
});

const course = (n) => ({ inputs: { guideVersion: { n } } });
const complete = (n) => ({ inputs: { guideVersion: { n } }, pending: {} });
const to = { n: 3 };

test("the banner links the upcoming tab only while the change is upcoming and the upcoming course is ready for it", () => {
  const href = (state, next) => upcomingCourseHref("DP-700", state, next, to);
  assert.equal(href(upcoming, complete(3)), "/certs/courses/dp-700/#upcoming");
  // no upcoming course, or one with things left: no link
  assert.equal(href(upcoming, undefined), undefined);
  assert.equal(
    href(upcoming, { ...course(3), pending: { added: ["a"] } }),
    undefined,
  );
  // made for a version that Microsoft has replaced since: its tab is not the course for the upcoming skills
  assert.equal(href(upcoming, complete(2)), undefined);
  // from the effective day the course page is the new course alone: no tab to link
  assert.equal(href({ kind: "recent" }, complete(3)), undefined);
  assert.equal(href(null, complete(3)), undefined);
});

test("a course page's banner says which skills the course follows, and what changes on the day", () => {
  assert.equal(courseCodeOfEntry("courses/ab-410"), "AB-410");
  assert.equal(courseCodeOfEntry("courses/ab-410-review"), null);
  assert.equal(courseCodeOfEntry("azure/az-104"), null);
  // upcoming, upcoming course complete: the tab, then the new course alone on the day
  // (the note says which tab is whose: the day, and the day before, come from the banner)
  const dated = { ...upcoming, effective: "2026-12-01" };
  assert.deepEqual(courseNote(dated, to, course(2), complete(3)), {
    now: "Taking the exam before December 1, 2026? Use the Current tab. On December 1, 2026 or later? Use the Upcoming tab.",
    after:
      "This course follows the new skills. The Previous tab is the course for the skills measured until November 30, 2026.",
  });
  // a guide that names only the month: no day, and no day before
  assert.deepEqual(
    courseNote(
      { ...upcoming, effective: "2027-03" },
      to,
      course(2),
      complete(3),
    ),
    {
      now: "Taking the exam before March 2027? Use the Current tab. In March 2027 or later? Use the Upcoming tab.",
      after:
        "This course follows the new skills. The Previous tab is the course for the skills measured before March 2027.",
    },
  );
  // only the wording differs: one course, no tabs to choose between
  assert.deepEqual(courseNote(dated, to, course(2), complete(3), "single"), {
    now: "The course below already uses the new wording, and its modules and documentation pages are the same as before.",
    after:
      "This course follows the new skills; only the wording of some tasks changed.",
  });
  // a copy without tabs holds the course in force: which one it is, and where the other one is
  const text = { text: true };
  assert.equal(
    courseNote(dated, to, course(2), complete(3), "tabs", text).now,
    "This is the course for the skills measured until November 30, 2026. The course for the new skills is on the Upcoming tab of the course page.",
  );
  assert.equal(
    courseNote(
      { kind: "recent", effective: "2026-12-01" },
      to,
      course(3),
      undefined,
      "tabs",
      text,
    ).now,
    "This course follows the new skills. The course for the skills measured until November 30, 2026 is on the Previous tab of the course page.",
  );
  for (const view of ["single", "none"])
    assert.deepEqual(
      courseNote(dated, to, course(3), undefined, view, text),
      courseNote(dated, to, course(3), undefined, view),
      `${view}: no tabs to name, the same words`,
    );
  // upcoming, nothing built yet: it will be updated, and on the day it has not been
  assert.deepEqual(courseNote(upcoming, to, course(2), undefined), {
    now: "This course follows the current skills and will be updated for the new ones.",
    after: "This course has not been updated for the new skills yet.",
  });
  // an upcoming course with things left to confirm is not shown, so it does not count
  assert.equal(
    courseNote(upcoming, to, course(2), {
      ...complete(3),
      pending: { added: ["a"] },
    }).after,
    "This course has not been updated for the new skills yet.",
  );
  // recent: promoted (the course names the new version), or not
  const recent = { kind: "recent" };
  assert.deepEqual(courseNote(recent, to, course(3), undefined, "none"), {
    now: "This course follows the new skills.",
    after: "This course follows the new skills.",
  });
  assert.equal(
    courseNote(recent, to, course(2), undefined).now,
    "This course has not been updated for the new skills yet.",
  );
  // a course that names no version says nothing rather than guessing
  assert.equal(courseNote(recent, to, {}, undefined), undefined);
  assert.equal(courseNote(null, to, course(3), undefined), undefined);
});
