import assert from "node:assert/strict";
import test from "node:test";
import { courseHeadings } from "../../src/utils/guide-changes/course-headings.mjs";

const tabs = (effective) => `
<CourseVersions ${effective ? `effective="${effective}" currentLabel="Current" upcomingLabel="Upcoming"` : 'currentLabel="Current" previousLabel="Previous"'}>

<div slot="current">

<h2 id="current-plan-and-configure-50-55">Plan and configure (50–55%)</h2>

<h4 id="current-select-a-model">Select a model <ins class="course-ins">x</ins> <span class="course-mark course-mark--added">New from December 18, 2026</span></h4>

</div>

<div slot="${effective ? "upcoming" : "previous"}">

<h2 id="${effective ? "upcoming" : "previous"}-plan-and-configure-50-55">Plan and configure (50–55%)</h2>

</div>

</CourseVersions>
`;

test("courseHeadings: the table of contents of a page with tabs lists the first tab, without the marks", () => {
  const list = courseHeadings(
    tabs("2027-01-11"),
    new Date("2026-12-19T00:00:00Z"),
  );
  assert.deepEqual(
    list.map((h) => [h.depth, h.slug, h.text]),
    [
      [2, "current-plan-and-configure-50-55", "Plan and configure (50–55%)"],
      [4, "current-select-a-model", "Select a model x"],
    ],
  );
  // a page with a previous course lists the course in force, which is the first tab
  assert.ok(
    courseHeadings(tabs(null)).every((h) => h.slug.startsWith("current-")),
  );
});

test("courseHeadings: from the effective day the upcoming course is the page, and the list follows it", () => {
  const list = courseHeadings(
    tabs("2027-01-11"),
    new Date("2027-01-11T08:00:00Z"),
  );
  assert.deepEqual(
    list.map((h) => h.slug),
    ["upcoming-plan-and-configure-50-55"],
  );
});

test("courseHeadings: a page of reworded tasks keeps its own ids, and an ordinary page has no list of its own", () => {
  const single = `<CourseVersions single>\n\n<h2 id="plan-and-configure">Plan &amp; configure</h2>\n\n<h4 id="a-task">A task <span class="course-mark course-mark--neutral">Reworded from January 11, 2027</span></h4>\n\n</CourseVersions>`;
  assert.deepEqual(
    courseHeadings(single).map((h) => [h.slug, h.text]),
    [
      ["plan-and-configure", "Plan & configure"],
      ["a-task", "A task"],
    ],
  );
  // markdown headings are Astro's to list
  assert.equal(courseHeadings("## A heading\n\ntext"), null);
  assert.equal(courseHeadings(undefined), null);
});
