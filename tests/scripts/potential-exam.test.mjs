// The pages of an exam Microsoft is only considering: the POTENTIAL badge ("Potential Exam Treatment" in
// docs/pages/potential-and-at-risk-exams.md), the exam page, the hub's own study guide and the course. Offline; reads the repository, and passes when
// no exam carries the badge.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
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
    // the hub's own course ("<CODE> Study Guide Course") and study guide ("<CODE> Study Guide (Unofficial)") may
    // exist: they follow the survey, see below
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
  // the hub's own course and study guide do not pass for Microsoft's study guide
  const own =
    '<LinkCard title="DP-999 Study Guide (Unofficial)" href="/certs/studyguides/dp-999/"/>\n' +
    '<LinkCard title="DP-999 Study Guide Course" href="/certs/courses/dp-999/"/>\n';
  assert.deepEqual(problemsOf("DP-999", caution + card + own), []);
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

const TRACKING = "?WT.mc_id=studentamb_165290";
const studyGuides = join(root, "src/content/docs/studyguides");
const surveys = readSurveys(join(root, "src/data_files", SURVEYS_DIR));

/**
 * What is wrong with the hub's own study guide of a potential exam; an empty list when it is right. `outline` is the
 * outline of the blueprint survey it shows, `links` the pages it has to name.
 */
function studyGuideProblems(source, { code, survey, lines }, links = []) {
  const [, frontmatter, body] = source.match(
    /^---\n([\s\S]*?)\n---\n([\s\S]*)$/,
  );
  const problems = [];
  if (
    !frontmatter.split("\n").includes(`title: ${code} Study Guide (Unofficial)`)
  )
    problems.push("the title does not say that it is unofficial");
  const caution = body.match(/^:::caution\n([^\n]*)\n:::\n/)?.[1] ?? "";
  if (
    !/^This is not Microsoft's study guide\. Microsoft has not confirmed this exam/.test(
      caution,
    )
  )
    problems.push("no :::caution on top that it is not Microsoft's");
  else if (!caution.includes(`](${survey.source}${TRACKING})`))
    problems.push("the :::caution does not link Microsoft's post");
  const skills = body
    .slice(
      body.indexOf("## Skills measured"),
      body.indexOf("## Study resources"),
    )
    .split("\n")
    .filter(Boolean);
  if (skills.join("\n") !== lines.join("\n")) {
    const at = lines.findIndex((line, i) => line !== skills[i]);
    problems.push(
      `not the survey's words: "${skills[at] ?? skills.at(-1)}" instead of "${lines[at] ?? "the end"}"`,
    );
  }
  for (const link of links)
    if (!body.includes(`](${link})`)) problems.push(`no link to ${link}`);
  return problems;
}

test("the hub's own study guide of a potential exam says that it is unofficial and lists the survey's skills word for word", () => {
  const codes = existsSync(studyGuides)
    ? readdirSync(studyGuides).map((name) => name.replace(".mdx", ""))
    : [];
  for (const slug of codes) {
    const outline = surveys.find((s) => s.code.toLowerCase() === slug);
    assert.ok(
      outline,
      `${slug} has no blueprint survey (any more): delete the page and redirect it to the exam page`,
    );
    const { area } = potential.find((e) => e.code === outline.code);
    const source = readFileSync(join(studyGuides, `${slug}.mdx`), "utf8");
    const links = [`/certs/${area}/${slug}/`];
    if (existsSync(join(root, "src/content/docs/courses", `${slug}.mdx`)))
      links.push(`/certs/courses/${slug}/`);
    assert.deepEqual(studyGuideProblems(source, outline, links), [], slug);
    const page = readFileSync(
      join(root, "src/content/docs", area, `${outline.code}.mdx`),
      "utf8",
    );
    assert.ok(
      page
        .split("<Tabs>")[0]
        .includes(
          `<LinkCard title="${outline.code} Study Guide (Unofficial)" href="/certs/studyguides/${slug}/"`,
        ),
      `${slug}: the Get Started card of the exam page does not link it`,
    );
  }
});

test("the rules of the hub's own study guide catch what they are for", () => {
  const outline = {
    code: "DP-9999",
    survey: { source: "https://techcommunity.microsoft.com/discussions/a/b/1" },
    lines: ["## Skills measured", "### Area", "#### Group", "- One", "- Two"],
  };
  const good = `---
title: DP-9999 Study Guide (Unofficial)
---
:::caution
This is not Microsoft's study guide. Microsoft has not confirmed this exam. See its [survey](${outline.survey.source}${TRACKING}).
:::

## Skills measured

### Area

#### Group

- One
- Two

## Study resources

[Exam](/certs/azure/dp-9999/)
`;
  const problems = (source) =>
    studyGuideProblems(source, outline, ["/certs/azure/dp-9999/"]);
  assert.deepEqual(problems(good), []);
  for (const [what, source] of [
    ["passes for official", good.replace(" (Unofficial)", "")],
    ["no caution", good.replace(":::caution", ":::note")],
    ["no post", good.replace(TRACKING, "")],
    ["a skill reworded", good.replace("- One", "- 1")],
    ["a skill missing", good.replace("- Two\n", "")],
    ["a skill added", good.replace("- Two\n", "- Two\n- Three\n")],
    ["no exam page", good.replace("/certs/azure/", "/")],
  ])
    assert.equal(problems(source).length, 1, what);
});

test("every blueprint survey belongs to a potential exam, names the post its page links, and is what the course is built on", () => {
  for (const outline of surveys) {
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
