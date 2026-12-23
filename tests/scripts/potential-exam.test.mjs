// The page of an exam Microsoft is only considering: the POTENTIAL badge ("Potential Exam Treatment" in
// AGENTS.md). Offline; reads the repository, and passes when no exam carries the badge.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { followsSurvey } from "../../scripts/course-cards.mjs";
import {
  SURVEYS_DIR,
  parsedGuide,
  readSurveys,
} from "../../scripts/course-source.mjs";
import { validateCourse } from "../../scripts/lib/course-format.mjs";
import {
  changePath,
  examPages,
} from "../../scripts/study-guide-changes-cards.mjs";
import {
  NEW_BADGE_SKEW_DAYS,
  examStatuses,
} from "../../src/data_files/exam-status.mjs";
import { examEvents } from "../../src/utils/rss-updates.mjs";
import { cardsFor } from "../../src/utils/social/cards.mjs";

const root = resolve(import.meta.dirname, "../..");
const potential = Object.entries(examStatuses).flatMap(([area, exams]) =>
  Object.keys(exams)
    .filter((code) => exams[code].text === "POTENTIAL")
    .map((code) => ({ area, code })),
);

/** What is wrong with the page of a potential exam; an empty list when it follows the rules. */
function problemsOf(code, source) {
  const text = source
    .replace(/\r\n/g, "\n")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  const top = text.slice(0, text.indexOf("<Card "));
  const [first, second] = [
    ...top.matchAll(/^:::(\w+)[^\n]*\n([\s\S]*?)^:::[ \t]*$/gm),
  ].map(([, kind, body]) => ({ kind, body }));
  const problems = [];
  if (
    first?.kind !== "caution" ||
    !/Microsoft has not confirmed this exam/.test(first.body)
  ) {
    problems.push("no :::caution on top that Microsoft has not confirmed it");
  } else if (
    !/\]\(https:\/\/techcommunity\.microsoft\.com\/\S+\?WT\.mc_id=studentamb_165290\)/.test(
      first.body,
    )
  ) {
    problems.push("the :::caution does not link Microsoft's post");
  }
  // Certification exams have three digits: four are the code of the blueprint survey.
  if (
    /-\d{4}$/.test(code) &&
    (second?.kind !== "note" ||
      !/probably not the real exam code/.test(second.body))
  ) {
    problems.push("no :::note after it that the code is probably not real");
  }
  for (const [what, link] of [
    ["an exam card", `title="Exam ${code}`],
    // the hub's own course ("<CODE> Study Guide Course") may exist: it follows the survey, see below
    ["a study guide card", `title="${code} Study Guide"`],
    ["a Study Guide Changes link", changePath(code)],
    ["a labs link", `/${code.toLowerCase()}/" description="Collection of lab`],
    ["the beta text", "This is a beta exam"],
  ]) {
    if (text.includes(link)) problems.push(`${what}, but nothing is published`);
  }
  return problems;
}

test("the page of every potential exam says on top that nothing is confirmed, explains a four-digit code, and has no card for what does not exist", () => {
  for (const { area, code } of potential) {
    const file = join(root, "src/content/docs", area, `${code}.mdx`);
    assert.deepEqual(problemsOf(code, readFileSync(file, "utf8")), [], code);
  }
});

test("the rules catch what they are for", () => {
  const caution =
    ":::caution\nMicrosoft has not confirmed this exam. It is [considering it](https://techcommunity.microsoft.com/discussions/a/b/1?WT.mc_id=studentamb_165290).\n:::\n";
  const note = ":::note\nDP-9999 is probably not the real exam code.\n:::\n";
  const card = '<Card title="Get Started" icon="star">\n</Card>\n';
  assert.deepEqual(problemsOf("DP-9999", caution + note + card), []);
  // three digits may be the real code, so there is nothing to explain
  assert.deepEqual(problemsOf("DP-999", caution + card), []);
  // the hub's own course is not a study guide
  const course =
    '<LinkCard title="DP-999 Study Guide Course" href="/certs/courses/dp-999/"/>\n';
  assert.deepEqual(problemsOf("DP-999", caution + card + course), []);
  const count = (code, source) => problemsOf(code, source).length;
  assert.equal(count("DP-9999", note + caution + card), 2, "wrong order");
  assert.equal(count("DP-9999", caution + card + note), 1, "note too low");
  assert.equal(
    count("DP-999", caution.replace("?WT.mc_id=studentamb_165290", "") + card),
    1,
    "no tracking parameter",
  );
  for (const extra of [
    '<LinkCard title="Exam DP-999: X" href="https://learn.microsoft.com/x"/>',
    '<LinkCard title="DP-999 Study Guide" href="https://learn.microsoft.com/x"/>',
    '<LinkCard title="Changes" href="/certs/changelog/dp-999/"/>',
    '<LinkCard title="Exam Labs" href="/certs/labs/azure/dp-999/" description="Collection of lab exercises"/>',
    "This is a beta exam.",
  ]) {
    assert.equal(count("DP-999", caution + card + extra), 1, extra);
  }
});

/** The start of a course page, before its first heading. */
const openingOf = (code) =>
  readFileSync(
    join(root, `src/content/docs/courses/${code.toLowerCase()}.mdx`),
    "utf8",
  ).split(/^## /m)[0];

test("the course of a potential exam follows a blueprint survey and says on top that nothing is confirmed", () => {
  for (const { code } of potential) {
    if (!existsSync(join(root, "src/data_files/courses", `${code}.json`)))
      continue;
    assert.equal(followsSurvey(code, root), true, code);
    assert.match(
      openingOf(code),
      /^:::caution\nMicrosoft has not confirmed this exam/m,
      code,
    );
  }
});

test("every blueprint survey belongs to a potential exam, names the post its page links, and is what the course is built on", () => {
  for (const outline of readSurveys(
    join(root, "src/data_files", SURVEYS_DIR),
  )) {
    const { code } = outline;
    const exam = potential.find((e) => e.code === code);
    assert.ok(
      exam,
      `${code} is not a potential exam (any more): build its course from the study guide and delete the outline`,
    );
    const page = readFileSync(
      join(root, "src/content/docs", exam.area, `${code}.mdx`),
      "utf8",
    );
    assert.ok(page.includes(`${outline.survey.source}?`), `${code}: the post`);
    const since = examStatuses[exam.area][code].since;
    assert.equal(outline.survey.posted, since, `${code}: the day of the post`);
    assert.ok(
      page.includes(`examName: "${outline.name}"`),
      `${code}: the name`,
    );

    const guide = parsedGuide(outline);
    assert.equal(guide.ok, true, `${code}: the outline does not parse`);
    const file = join(root, "src/data_files/courses", `${code}.json`);
    if (!existsSync(file)) continue;
    const course = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(course.inputs.guideHash, guide.hash, `${code}: rebuild it`);
    assert.deepEqual(course.inputs.survey, outline.survey, code);
    assert.deepEqual(validateCourse(course, { guide }).errors, [], code);
  }
});

test("every potential exam is on the News page, under the day its own page gives", () => {
  // `since` is the maintainer's calendar day, which can be ahead of the UTC day
  const now = new Date(Date.now() + NEW_BADGE_SKEW_DAYS * 86_400_000);
  for (const { area, code } of potential) {
    const id = `${area}/${code.toLowerCase()}`;
    const events = examEvents({
      statuses: { [area]: { [code]: examStatuses[area][code] } },
      docsIds: [id],
      now,
    });
    assert.equal(events.length, 1, `${code}: since is not a real past day`);
    assert.equal(events[0].link, `/certs/${id}/`);
    const day = events[0].pubDate.toLocaleDateString("en-US", {
      dateStyle: "long",
      timeZone: "UTC",
    });
    const file = join(root, "src/content/docs", area, `${code}.mdx`);
    const caution = readFileSync(file, "utf8").match(/^:::caution\n(.*)$/m)[1];
    assert.ok(
      caution.includes(`On ${day}, Microsoft said`),
      `${code}: its since is ${day}, but its page gives another day`,
    );
  }
});

test("a potential exam has no study guide, so no Study Guide Changes card, page or button is made for it", () => {
  const withGuide = examPages(root);
  for (const { area, code } of potential) {
    assert.equal(withGuide.has(code), false, `${code}: would get a card`);
    const id = `${area}/${code.toLowerCase()}`;
    const cards = cardsFor({
      docs: [{ id, data: { examName: "An Exam" } }],
      archive: [],
      blog: [],
    });
    const card = cards.get(`/certs/${id}/`);
    assert.equal(card.label, "POTENTIAL / Study Materials");
    assert.deepEqual(card.links, [["Study materials", `/certs/${id}/`]]);
    assert.equal(cards.has(changePath(code)), false);
  }
  const route = readFileSync(
    join(root, "src/pages/certs/changelog/[code].astro"),
    "utf8",
  );
  assert.match(route, /if \(!code \|\| isPotentialExam\(code\)\) return \[\];/);
});
