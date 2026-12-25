import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  channels,
  officialVideos,
  discoveries,
} from "../../scripts/lib/official-news.mjs";
import { dedupeArticles } from "../../scripts/lib/cert-news.mjs";
import {
  credentialEvents,
  guideChangeEvents,
} from "../../src/utils/rss-updates.mjs";

const day = "2026-12-21";
const exams = new Set(["AZ-104"]);
const baseline = {
  day,
  skills: { active: [], new: [], retiring: [] },
  courses: { courses: [] },
  content: { courses: [], practiceAssessments: [] },
  retirements: { exams: [] },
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
  after.content.practiceAssessments.push({
    code,
    state: "link",
    assessmentId: "42",
    url: "https://learn.microsoft.com/credentials/certifications/exams/az-104/practice/assessment?assessmentId=42",
  });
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
  after.content.practiceAssessments[0].state = "unknown";
  after.skills.new[0].retirementDate = "2027-01-01";
  const changes = discoveries(baseline, after, day, exams);
  assert.equal(changes.length, 2);
  assert.equal(
    changes[0].title,
    "Applied Skills: Test skill retires on January 1, 2027",
  );
});

test("upcoming guide uses the actual discovery day", () => {
  const events = guideChangeEvents({
    docsIds: ["azure/az-104"],
    now: new Date(day),
    guideChange: () => ({
      firstSeen: day,
      state: {
        kind: "upcoming",
        effective: "2027-01-05",
        summary: "Objectives changed.",
      },
    }),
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
