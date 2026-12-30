import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  channels,
  officialVideos,
  discoveries,
  withNotices,
} from "../../scripts/lib/official-news.mjs";
import { dedupeArticles } from "../../scripts/lib/cert-news.mjs";
import {
  credentialEvents,
  guideChangeEvents,
} from "../../src/utils/rss-updates.mjs";

const day = "2026-12-21";
const exams = new Set(["AZ-104", "AB-210", "MB-500"]);
const baseline = {
  day,
  skills: { active: [], new: [], retiring: [] },
  courses: { courses: [] },
  content: {
    courses: [],
    practiceAssessments: [{ code: "AZ-104", state: "unknown" }],
  },
  retirements: { exams: [] },
  assessmentCards: new Set(),
};

test("official video imports are restricted and repeated artifacts collapse", () => {
  const video = {
    id: "abcdefghijk",
    published: day + "T00:00:00Z",
    title: "AZ-104 exam prep",
  };
  for (const [channelId, publisher] of channels) {
    const feed = {
      channelId,
      videos: [
        video,
        ...[
          "AZ-104 episode 1",
          "AI-3025 course",
          "AZ-123 exam",
          "Azure update",
          "AWS certification",
        ].map((title) => ({ ...video, title })),
        { ...video, published: "2027-01-01" },
        { ...video, id: "bad" },
      ],
    };
    const items = officialVideos(
      [feed, feed, { ...feed, channelId: "other" }],
      day,
      exams,
    );
    assert.equal(items.length, 2);
    assert.equal(items[0].publisher, publisher);
    assert.equal(dedupeArticles(items).length, 1);
  }
});

test("only changes with evidence generate notices, dated when reported", () => {
  const after = structuredClone(baseline);
  const code = "AZ-104";
  after.content.courses.push({ code });
  after.courses.courses.push({
    code,
    key: "az-104t00",
    title: "Azure Administrator",
    url: "/training/courses/az-104t00",
    kind: "exam",
    state: "active",
  });
  after.skills.new.push({
    name: "Test skill",
    url: "https://learn.microsoft.com/credentials/applied-skills/test/",
  });
  // the record goes once the exam page links the assessment
  after.content.practiceAssessments = [];
  after.assessmentCards = new Set([code]);
  after.retirements.exams.push({
    area: "azure",
    code,
    retirementDate: "2027-01-01",
  });
  assert.deepEqual(discoveries(after, after, day, exams), []);
  const notices = discoveries(baseline, after, day, exams);
  assert.equal(notices.length, 4);
  assert.equal(notices[3].title, "Exam AZ-104 retires on January 1, 2027");
  assert.deepEqual(
    credentialEvents(notices, new Date(day)).map((e) => e.category),
    ["Certification news", "Resources", "Resources", "Exams"],
  );
  assert.equal(credentialEvents(notices, new Date("2026-12-20")).length, 0);
  after.content.courses[0].availableOn = "2027-06-01";
  after.assessmentCards = new Set();
  after.skills.new[0].retirementDate = "2027-01-01";
  const changes = discoveries(baseline, after, day, exams);
  assert.equal(changes.length, 2);
  assert.equal(
    changes[0].title,
    "Applied Skills: Test skill retires on January 1, 2027",
  );
});

test("a retirement that Microsoft moves takes the place of the older notice", () => {
  const url = "https://learn.microsoft.com/credentials/applied-skills/test/";
  const on = (retirementDate) => ({
    ...structuredClone(baseline),
    skills: {
      active: [],
      new: [],
      retiring: [{ name: "Test skill", url, retirementDate }],
    },
    retirements: { exams: [{ area: "azure", code: "AZ-104", retirementDate }] },
  });
  const first = discoveries(baseline, on("2027-02-01"), day, exams);
  assert.deepEqual(
    first.map(({ title }) => title),
    [
      "Applied Skills: Test skill retires on February 1, 2027",
      "Exam AZ-104 retires on February 1, 2027",
    ],
  );
  const other = [
    { ...first[1], id: "retirement:MB-500:2027-02-01" },
    { ...first[1], id: "assessment:AZ-104" },
  ];
  const later = "2026-12-28";
  const moved = discoveries(on("2027-02-01"), on("2027-05-31"), later, exams);
  const notices = withNotices(moved, [...first, ...other]);
  assert.deepEqual(
    notices.map(({ date, title }) => `${date} ${title}`).slice(0, 2),
    [
      "2026-12-28 Applied Skills: Test skill now retires on May 31, 2027",
      "2026-12-28 Exam AZ-104 now retires on May 31, 2027",
    ],
  );
  assert.deepEqual(notices.slice(2), other, "the rest stays");
  assert.deepEqual(withNotices([], first), first);
});

test("a practice assessment is announced when our exam page links it, wherever Microsoft has it", () => {
  const before = structuredClone(baseline);
  // Learn's exam page has linked it for a while (state "link"), or it is on AI Skills Navigator
  before.content.practiceAssessments = [
    { code: "AB-210", state: "link", assessmentId: "7", url: "https://x/" },
    { code: "AZ-104", state: "unknown" },
    { code: "AZ-999", state: "unknown" }, // no exam page of ours
  ];
  const found = (cards, from = before) =>
    discoveries(
      from,
      { ...structuredClone(before), assessmentCards: new Set(cards) },
      day,
      exams,
    );
  assert.deepEqual(found([]), [], "nobody has checked it yet");
  assert.deepEqual(found(["AB-210", "AZ-999"]), [
    {
      id: "assessment:AB-210",
      date: day,
      title: "Exam AB-210: the free practice assessment is available",
      url: "/certs/aibusiness/ab-210/",
      category: "Resources",
    },
  ]);
  // the page had the card at the last comparison, or the exam was not waiting for one: a page
  // added for an older exam (MB-500) comes with an assessment that has long existed
  const known = { ...before, assessmentCards: new Set(["AB-210"]) };
  assert.deepEqual(found(["AB-210"], known), []);
  assert.deepEqual(found(["MB-500"]), []);
});

test("only a course that Microsoft has just added is new, not one the hub begins to follow", () => {
  const course = {
    key: "mb-500t00",
    code: "MB-500",
    title: "Develop Finance and Operations Apps with Dynamics 365",
    url: "/training/courses/mb-500t00",
    kind: "exam",
    state: "active",
    firstSeen: "2026-10-21",
  };
  const snapshot = (courses, content) => ({
    ...structuredClone(baseline),
    courses: { courses },
    content: { courses: content, practiceAssessments: [] },
  });
  const added = (before, after) =>
    discoveries(before, after, day, exams).map(({ title }) => title);
  const now = snapshot([course], [{ code: "MB-500" }]);
  const title = [`MB-500 course available: ${course.title}`];
  assert.deepEqual(added(snapshot([], []), now), title, "not in the catalog");
  assert.deepEqual(added(now, now), []);
  // In the catalog for months, as the course of an exam without a page; and the two
  // trackers see the new page on different days, with a comparison in between.
  const before = [{ ...course, state: "no-page" }, course];
  for (const old of before)
    assert.deepEqual(added(snapshot([old], []), now), [], old.state);
  // the same for a course that is itself new: it is news on the day both know it
  const fresh = { firstSeen: "2026-12-14" };
  const both = snapshot([{ ...course, ...fresh }], [{ code: "MB-500" }]);
  for (const old of before)
    assert.deepEqual(
      added(snapshot([{ ...old, ...fresh }], []), both),
      title,
      old.state,
    );
  // announced for a day that has come since the last comparison (the day before was the last one)
  const announced = (availableOn) =>
    snapshot([course], [{ code: "MB-500", availableOn }]);
  assert.deepEqual(
    added({ ...announced("2026-12-21"), day: "2026-12-20" }, now),
    title,
  );
  assert.deepEqual(
    added({ ...announced("2026-12-18"), day: "2026-12-20" }, now),
    [],
    "it had opened before",
  );
});

test("upcoming guide uses the actual discovery day", () => {
  const events = guideChangeEvents({
    docsIds: ["azure/az-104"],
    now: new Date(day),
    changeLog: () => [
      {
        kind: "announced",
        date: "2027-01-05",
        seen: day,
        summary: "Objectives changed.",
      },
    ],
  });
  assert.equal(events[0].pubDate.toISOString().slice(0, 10), day);
  assert.match(events[0].title, /January 5, 2027/);
});

test("collection is main-only and cannot push or deploy", () => {
  const workflow = readFileSync(
    new URL("../../.github/workflows/official-news.yml", import.meta.url),
    "utf8",
  );
  assert.match(workflow, /github.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /actions\/upload-artifact@/);
  assert.doesNotMatch(workflow, /contents: write|git push/);
});
