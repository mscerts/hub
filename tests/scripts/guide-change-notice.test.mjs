import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import test from "node:test";
import { readHistory } from "../../scripts/lib/guide-history.mjs";
import { upcomingCourseReady } from "../../src/utils/guide-changes/course-link.mjs";
import {
  changeMarkdown,
  changeWords,
  changedTo,
  courseView,
} from "../../src/utils/guide-changes/notice.mjs";
import { versionState } from "../../src/utils/guide-changes/state.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const dataFiles = join(ROOT, "src", "data_files");

const banner = {
  kind: "upcoming",
  days: 16,
  effective: "2027-01-11",
  basis: "effective",
  summary: "Microsoft made small changes.",
  size: "minor",
};

test("the words of a change hold before the day and after it, until the site stops telling of it", () => {
  assert.deepEqual(changeWords(banner), {
    date: "2027-01-11",
    firstDay: "2027-01-11",
    lastDay: "2027-02-09",
    before: "The skills measured change on January 11, 2027.",
    after: "The skills measured changed on January 11, 2027.",
    summary: "Microsoft made small changes.",
  });
  // a guide that names only the month counts from its 1st
  const month = changeWords({ ...banner, effective: "2027-03" });
  assert.equal(month.date, "2027-03");
  assert.equal(month.firstDay, "2027-03-01");
  assert.equal(month.lastDay, "2027-03-30");
  assert.equal(month.before, "The skills measured change in March 2027.");
  assert.equal(month.after, "The skills measured changed in March 2027.");
  // a version that was announced and replaced is only of interest before the day
  const replaced = changeWords({ ...banner, dateNote: "It was replaced." });
  assert.equal(
    replaced.before,
    "The skills measured change on January 11, 2027. It was replaced.",
  );
  assert.equal(replaced.after, changeWords(banner).after);
  assert.equal(
    changeWords({ ...banner, kind: "recent", basis: "seen" }).after,
    "We saw the skills measured change on January 11, 2027.",
  );
});

test("the box of a Markdown copy has the banner's words and links, and no count of days", () => {
  const href = "/certs/changelog/ab-100/";
  assert.equal(
    changeMarkdown({
      state: banner,
      href,
      courseHref: "/certs/courses/ab-100/",
      courseLabel: "See the course with the new wording",
    }),
    [
      "> **MINOR CHANGE · UPCOMING:**",
      ">",
      "> The skills measured change on January 11, 2027. Microsoft made small changes.",
      ">",
      "> [See what changed](/certs/changelog/ab-100/)",
      ">",
      "> [See the course with the new wording](/certs/courses/ab-100/)",
      "",
    ].join("\n"),
  );
  // a change of a few reworded tasks names them
  const reworded = [
    {
      old: "Implement device-enforced restrictions",
      new: "Implement app-enforced restrictions",
    },
    { old: "Plan RISE", new: "Plan RISE with SAP" },
  ];
  assert.deepEqual(changeWords({ ...banner, reworded }).reworded, reworded);
  assert.match(
    changeMarkdown({ state: { ...banner, reworded }, href }),
    /made small changes\.\n>\n> \* "Implement device-enforced restrictions" is now "Implement app-enforced restrictions"\n> \* "Plan RISE" is now "Plan RISE with SAP"\n>\n> \[See what changed\]/,
  );
  const course = changeMarkdown({
    state: { ...banner, kind: "recent", daysAgo: 3, size: null },
    href,
    note: "with tabs",
    textNote: "without tabs",
    textHref: "/certs/courses/ab-100/#upcoming",
  });
  assert.match(
    course,
    /^> \*\*STUDY GUIDE CHANGE · RECENT:\*\*\n>\n> The skills measured changed on January 11, 2027\. Microsoft made small changes\.\n>\n> without tabs\n/,
  );
  assert.match(
    course,
    /\[Open the Upcoming tab of the course page\]\(\/certs\/courses\/ab-100\/#upcoming\)\n$/,
  );
  assert.doesNotMatch(course, /with tabs|days? ago|undefined/);
  // a page without a change has no box
  assert.equal(changeMarkdown(null), "");
  assert.equal(changeMarkdown({ href, state: null }), "");
});

test("a course's text knows whether its page has two tabs, one course or no other version", () => {
  const read = (file) =>
    existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
  const pages = join(ROOT, "src", "content", "docs", "courses");
  const now = new Date();
  for (const file of readdirSync(pages)) {
    const code = file.match(/^([a-z]{2,3}-\d{3})\.mdx$/)?.[1].toUpperCase();
    if (!code) continue;
    const history = readHistory(join(dataFiles, "study-guide-history"), code);
    const versions = history && versionState(history, now);
    if (!versions?.banner) continue;
    const [course, next, previous] = ["", ".next", ".previous"].map((which) =>
      read(join(dataFiles, "courses", `${code}${which}.json`)),
    );
    const to = changedTo(versions);
    // a course that waits for its next version is not the one its page was made from
    if (next && !upcomingCourseReady(next, to)) continue;
    const tag = readFileSync(join(pages, file), "utf8").match(
      /<CourseVersions\b[^>]*>/,
    )?.[0];
    const shown = !tag ? "none" : /\bsingle\b/.test(tag) ? "single" : "tabs";
    assert.equal(courseView(to, { course, next, previous }), shown, code);
  }
});
