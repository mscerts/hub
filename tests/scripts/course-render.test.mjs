import assert from "node:assert/strict";
import test from "node:test";
import {
  diffTrees,
  treeFromCourseMdx,
} from "../../scripts/lib/course-guide.mjs";
import {
  hrefOf,
  learnHref,
  numberReview,
  renderCourse,
  reviewLabel,
} from "../../scripts/lib/course-render.mjs";
import { eachPick } from "../../scripts/lib/course-format.mjs";
import { exampleCourse, pick } from "./helpers/example-course.mjs";

test("learnHref gives a Learn address with the hub's tracking parameter and no locale", () => {
  assert.equal(
    learnHref("/azure/storage/blobs"),
    "https://learn.microsoft.com/azure/storage/blobs?WT.mc_id=studentamb_165290",
  );
});

test("a github pick is shown in the Documentation tab with its own address and no tracking parameter", () => {
  assert.equal(
    hrefOf({
      kind: "github",
      path: "/en/actions/concepts/runners/self-hosted-runners",
    }),
    "https://docs.github.com/en/actions/concepts/runners/self-hosted-runners",
  );
  assert.equal(
    hrefOf({
      kind: "github",
      path: "/well-architected/governance/recommendations/governing-agents",
    }),
    "https://learn.github.com/well-architected/governance/recommendations/governing-agents",
  );
  assert.equal(
    hrefOf({ kind: "docs", path: "/azure/storage/blobs" }),
    learnHref("/azure/storage/blobs"),
  );
  const { course } = exampleCourse();
  const task = course.domains[0].groups[0].tasks[0];
  task.picks = [
    {
      target: {
        kind: "github",
        path: "/en/actions/concepts/runners/self-hosted-runners",
      },
      title: "Self-hosted runners - GitHub Docs",
      class: "core",
      source: "P6",
      evidence: "You can host your own runners.",
      decision: { by: "maintainer", at: "2026-11-17" },
    },
  ];
  const page = renderCourse(course);
  assert.match(
    page,
    /<TabItem label="Documentation">\s*<CardGrid>\s*<LinkCard title="Self-hosted runners - GitHub Docs" href="https:\/\/docs\.github\.com\/en\/actions\/concepts\/runners\/self-hosted-runners" target="_blank"\/>/,
  );
  assert.ok(!/docs\.github\.com[^"]*WT\.mc_id/.test(page));
});

const manualPick = (extra = {}) => ({
  target: { kind: "postgresql", path: "/docs/current/ddl-partitioning.html" },
  title: "Table Partitioning - PostgreSQL documentation",
  class: "core",
  source: "P6",
  evidence: "Shows how partition bounds and pruning work.",
  decision: { by: "maintainer", at: "2026-12-23" },
  ...extra,
});

test("a page of the PostgreSQL manual is shown in the Documentation tab with its own address and no tracking parameter", () => {
  assert.equal(
    hrefOf(manualPick().target),
    "https://www.postgresql.org/docs/current/ddl-partitioning.html",
  );
  const { course } = exampleCourse();
  course.domains[0].groups[0].tasks[0].picks = [manualPick()];
  const page = renderCourse(course);
  assert.match(
    page,
    /<TabItem label="Documentation">\s*<CardGrid>\s*<LinkCard title="Table Partitioning - PostgreSQL documentation" href="https:\/\/www\.postgresql\.org\/docs\/current\/ddl-partitioning\.html" target="_blank"\/>/,
  );
  assert.ok(!/postgresql\.org[^"]*WT\.mc_id/.test(page));
});

/** The example course as the course of an exam that has only a blueprint survey. */
function surveyCourse() {
  const { course } = exampleCourse();
  course.code = "DP-9999";
  course.name = "Developing AI applications with PostgreSQL on Azure";
  course.inputs.survey = {
    source:
      "https://techcommunity.microsoft.com/discussions/skills-hub-discussions/an-exam/1",
    posted: "2026-12-22",
  };
  return course;
}

test("a course that follows a blueprint survey opens with a caution, and its texts name the survey, not a study guide", () => {
  const course = surveyCourse();
  const page = renderCourse(course, {
    examPage: "/certs/azure/dp-9999/",
    prepare: {
      title: "How to Prepare for Role-Based Exams",
      href: "/certs/prepare/role-based/",
    },
  });
  const [, caution, note] = page.match(
    /^:::caution\n([^\n]*)\n:::\n\n:::note\n([\s\S]*?)\n:::$/m,
  );
  assert.match(
    caution,
    /^Microsoft has not confirmed this exam and has not published a study guide for it\./,
  );
  assert.ok(
    caution.includes(
      "[blueprint survey](https://techcommunity.microsoft.com/discussions/skills-hub-discussions/an-exam/1?WT.mc_id=studentamb_165290) that Microsoft published on December 22, 2026",
    ),
    caution,
  );
  assert.match(note, /arranged by the skills in the survey\./);
  assert.match(
    note,
    /The course follows the approach of \[How to Prepare for Role-Based Exams\]\(\/certs\/prepare\/role-based\/\): work through it task by task/,
  );
  assert.match(
    note,
    /Videos and the other resources for the exam are on the \[DP-9999 Study Materials\]\(\/certs\/azure\/dp-9999\/\) page\./,
  );
  assert.match(
    page,
    /^description: "Follow a structured DP-9999 course organized by the skills of Microsoft's blueprint survey, with Microsoft Learn training and documentation\."$/m,
  );
  // nothing sends the reader to a study guide that does not exist
  assert.doesNotMatch(page, /study-guides\//);
  assert.doesNotMatch(page, /practice tests/);
  // a course that follows a study guide has no such caution
  assert.doesNotMatch(renderCourse(exampleCourse().course), /:::caution/);
});

test("the course of a blueprint survey links the hub's own study guide when there is one; no other course does", () => {
  const studyGuide = "/certs/studyguides/dp-9999/";
  assert.match(
    renderCourse(surveyCourse(), { studyGuide }),
    /arranged by the skills in the survey \(see our \[unofficial DP-9999 study guide\]\(\/certs\/studyguides\/dp-9999\/\)\)\./,
  );
  assert.doesNotMatch(renderCourse(surveyCourse()), /studyguides/);
  assert.doesNotMatch(
    renderCourse(exampleCourse().course, { studyGuide }),
    /studyguides/,
  );
});

test("the opening note names the PostgreSQL manual only when the course links pages of it", () => {
  const course = surveyCourse();
  assert.doesNotMatch(renderCourse(course), /PostgreSQL manual/);
  course.domains[0].groups[0].tasks[0].picks.push(manualPick());
  assert.match(
    renderCourse(course),
    /a collection of Microsoft Learn modules and documentation pages, and of pages of the PostgreSQL manual, arranged by/,
  );
});

test("a rendered page is an ordinary page: there are no draft pages", () => {
  const { course } = exampleCourse();
  assert.ok(!/draft:/.test(renderCourse(course)));
  assert.ok(!/draft:/.test(renderCourse(course, { draft: true })));
});

/** A review file marking the picks at `at` of the course (in the order eachPick lists them). */
function reviewOf(course, at, extra = {}) {
  const all = [...eachPick(course)];
  return {
    schemaVersion: 1,
    kind: "review",
    code: course.code,
    picks: at.map((i, n) => ({
      task: all[i].task.key,
      path: all[i].pick.target.path,
      title: all[i].pick.title,
      reasons:
        n % 2 === 0
          ? ["the judge is not sure (low confidence)"]
          : ["flagged: other-role, other-sub-product"],
      why: `The judge's reason ${n}.`,
      ...extra,
    })),
  };
}

test("the review copy marks the marked picks in orange with a number and the judge's reason, and nothing else changes", () => {
  const { course } = exampleCourse();
  const review = reviewOf(course, [0, 1, 2]);
  const plain = renderCourse(course);
  const page = renderCourse(course, { review });
  assert.match(
    page,
    /^---\ntitle: GH-900 Study Guide Course \(review copy\)\n/,
  );
  assert.ok(!/draft:/.test(page));
  assert.match(page, /:::caution\nThis is the review copy\./);
  assert.match(page, /The 3 orange cards/);
  const marked = page.split("\n").filter((l) => /tone="review"/.test(l));
  assert.equal(marked.length, 3);
  // every marked card keeps its title and address and says what is wrong
  assert.match(marked[0], /description="#1 Not sure\. The judge's reason 0\."/);
  assert.match(
    marked[1],
    /description="#2 Flagged as another job role · Flagged as another product area\./,
  );
  assert.match(marked[2], /description="#3 Not sure\./);
  for (const l of marked)
    assert.match(
      l,
      /^ +<LinkCard title="[^"]+" href="https:\/\/learn\.microsoft\.com\//,
    );
  // the unmarked cards are the cards of the normal page
  const unmarked = (text) =>
    text
      .split("\n")
      .filter((l) => /<LinkCard/.test(l) && !/tone="review"/.test(l));
  assert.deepEqual(
    unmarked(page),
    unmarked(plain).filter(
      (l) => !marked.some((m) => m.startsWith(l.replace(/\/>$/, ""))),
    ),
  );
  // without a review file there is no caution and no mark
  assert.ok(!/tone="review"|review copy/.test(plain));
});

test("the marks are numbered in the order the cards are on the page, and numberReview gives the same numbers", () => {
  const { course } = exampleCourse();
  const all = [...eachPick(course)];
  const review = reviewOf(course, all.map((_, i) => i).reverse());
  const numbered = numberReview(course, review);
  assert.equal(numbered.length, all.length);
  assert.deepEqual(
    numbered.map((m) => m.n),
    numbered.map((_, i) => i + 1),
  );
  const page = renderCourse(course, { review });
  const onPage = [...page.matchAll(/description="#(\d+) /g)].map((m) =>
    Number(m[1]),
  );
  assert.deepEqual(
    onPage,
    numbered.map((m) => m.n),
    "the numbers run down the page",
  );
  // the paths in the page order are the ones numberReview lists
  const hrefs = [
    ...page.matchAll(
      /href="https:\/\/learn\.microsoft\.com([^"?]+)\?[^"]*" target="_blank" tone="review"/g,
    ),
  ].map((m) => m[1]);
  assert.deepEqual(
    hrefs,
    numbered.map((m) => m.path),
  );
});

test("a mark whose pick is not in the course is left out, so a review file of another build is noticed by its length", () => {
  const { course } = exampleCourse();
  const review = reviewOf(course, [0]);
  review.picks.push({
    task: review.picks[0].task,
    path: "/azure/not-in-this-course",
    reasons: ["the judge is not sure (low confidence)"],
    why: "x",
  });
  assert.equal(numberReview(course, review).length, 1);
  assert.equal(numberReview(course, null).length, 0);
});

test("the label says why a card is marked", () => {
  assert.equal(
    reviewLabel(["the judge is not sure (low confidence)"]),
    "Not sure",
  );
  assert.equal(
    reviewLabel(["flagged: other-role"]),
    "Flagged as another job role",
  );
  assert.equal(
    reviewLabel([
      "the judge is not sure (low confidence)",
      "flagged: other-role, licensing-tier",
    ]),
    "Not sure · Flagged as another job role · Flagged as another licensing tier",
  );
});

test("a long exam name is left out of the description so it stays within the site's limit", () => {
  const { course } = exampleCourse();
  const long = {
    ...course,
    name: "Designing and Implementing Microsoft Agentic DevOps Solutions for Large Organizations",
  };
  const description = renderCourse(long).match(/^description: "(.*)"$/m)[1];
  assert.ok(description.length <= 170, `${description.length} characters`);
  assert.doesNotMatch(description, /Agentic/);
});

test("the page opens with frontmatter, the import and a note that cites the study guide and says where the hands-on pages are", () => {
  const { course } = exampleCourse();
  const page = renderCourse(course);
  const [frontmatter, rest] = page.split("---\nimport");
  assert.match(
    frontmatter,
    /^---\ntitle: GH-900 Study Guide Course\ndescription: "Follow a structured GH-900 course organized by study guide task, with Microsoft Learn training and documentation for GitHub Foundations\."\n/,
  );
  assert.match(
    rest,
    /^ \{ LinkCard, CardGrid, Tabs, TabItem \} from '@components\/docs';\n\n:::note\n/,
  );
  assert.match(
    page,
    /This course is a collection of Microsoft Learn modules and documentation pages, arranged by the skills measured in the \[official GH-900 study guide\]\(https:\/\/learn\.microsoft\.com\/credentials\/certifications\/resources\/study-guides\/gh-900\?WT\.mc_id=studentamb_165290\) \(January 2026 version\)\./,
  );
  assert.match(
    page,
    /Each task of the guide links to the Microsoft Learn training and the documentation that cover it\. Exercises, guided projects, tutorials and quickstarts are on the lab page, not here\.\n:::\n/,
  );
  assert.doesNotMatch(
    page,
    /How to Prepare|Study Materials/,
    "without the exam page the note has one paragraph",
  );
  assert.ok(page.endsWith("\n") && !page.endsWith("\n\n"));
});

test("the note names the How to Prepare page the course follows and links the exam page, when it is given them", () => {
  const { course } = exampleCourse();
  const page = renderCourse(course, {
    examPage: "/certs/github/gh-900/",
    prepare: {
      title: "How to Prepare for Fundamentals Exams",
      href: "/certs/prepare/fundamentals/",
    },
  });
  assert.match(
    page,
    /are on the lab page, not here\.\n\nThe course follows the approach of \[How to Prepare for Fundamentals Exams\]\(\/certs\/prepare\/fundamentals\/\): the study guide is the source of truth for what the exam covers, so work through it task by task, with the training to learn a topic and the documentation for the details and for hands-on work\. Videos, practice tests and the other resources for the exam are on the \[GH-900 Study Materials\]\(\/certs\/github\/gh-900\/\) page\.\n:::\n/,
  );
  // one of the two alone is one sentence
  const onlyExam = renderCourse(course, { examPage: "/certs/github/gh-900/" });
  assert.match(onlyExam, /\n\nVideos, practice tests and the other resources/);
  assert.doesNotMatch(onlyExam, /How to Prepare/);
});

test("the note links the lab page when it is given one", () => {
  const { course } = exampleCourse();
  assert.match(
    renderCourse(course, { labPage: "/certs/labs/github/gh-900/" }),
    /are on the \[GH-900 labs page\]\(\/certs\/labs\/github\/gh-900\/\), not here/,
  );
});

test("domains, groups and tasks become ##, ### and #### headings with the domain weight", () => {
  const { course } = exampleCourse();
  const page = renderCourse(course);
  assert.match(page, /^## Understand Git and GitHub basics \(25–30%\)$/m);
  assert.match(page, /^### Version control fundamentals$/m);
  assert.match(
    page,
    /^#### Describe the purpose and benefits of version control$/m,
  );
  const single = structuredClone(course);
  single.domains[0].weight = { min: 100, max: 100 };
  assert.match(
    renderCourse(single),
    /^## Understand Git and GitHub basics \(100%\)$/m,
  );
  single.domains[0].weight = null;
  assert.match(renderCourse(single), /^## Understand Git and GitHub basics$/m);
});

test("modules and units go to Learning, docs pages to Documentation, a supporting pick follows the core ones and, like every card, has no description; there is no third tab", () => {
  const { course } = exampleCourse();
  const page = renderCourse(course);
  // task 1: one module
  assert.match(
    page,
    /<TabItem label="Learning">\n    <CardGrid>\n      <LinkCard title="Introduction to GitHub" href="https:\/\/learn\.microsoft\.com\/training\/modules\/intro-to-github\?WT\.mc_id=studentamb_165290" target="_blank"\/>\n    <\/CardGrid>\n  <\/TabItem>\n<\/Tabs>/,
  );
  // task 2: docs only, so no Learning tab for it
  assert.match(
    page,
    /<TabItem label="Documentation">\n    <CardGrid>\n      <LinkCard title="What is GitHub\?" href="https:\/\/learn\.microsoft\.com\/azure\/github\/overview\?WT\.mc_id=studentamb_165290" target="_blank"\/>/,
  );
  // task 3: a module in Learning (a course has no unit cards: a module is placed once, as a module) and a supporting
  // doc in Documentation, without a description
  assert.match(
    page,
    /<LinkCard title="Git basics" href="https:\/\/learn\.microsoft\.com\/training\/modules\/git-basics\?WT\.mc_id=studentamb_165290" target="_blank"\/>/,
  );
  assert.ok(!page.includes("/2-what-is-git"), "no card of a unit");
  assert.match(
    page,
    /<TabItem label="Documentation">\n    <CardGrid>\n      <LinkCard title="About branches" href="[^"]+" target="_blank"\/>/,
  );
  // task 4: a supporting module is in Learning, without a description
  assert.match(
    page,
    /<TabItem label="Learning">\n    <CardGrid>\n      <LinkCard title="Advanced Git workflows" href="[^"]+" target="_blank"\/>/,
  );
  assert.ok(
    !page.includes("Related in practice"),
    "no tab of its own for supporting picks",
  );
  assert.deepEqual(
    [...new Set(page.match(/<TabItem label="[^"]+"/g))],
    ['<TabItem label="Learning"', '<TabItem label="Documentation"'],
  );
  // every card carries the tracking parameter
  for (const href of page.match(/href="[^"]+"/g))
    assert.match(href, /\?WT\.mc_id=studentamb_165290"$/, href);
});

test("a task with no pick says so instead of showing empty tabs; no tab is rendered empty", () => {
  const { course } = exampleCourse();
  const page = renderCourse(course);
  assert.match(
    page,
    /#### Explain the GitHub Flow for collaboration\n\n:::note\nWe have not picked a page for this task yet\.\n:::/,
  );
  assert.ok(!/<CardGrid>\s*<\/CardGrid>/.test(page));
  assert.ok(!/<TabItem label="[^"]+">\s*<\/TabItem>/.test(page));
});

test("text that MDX would read as code or markup is escaped, quotes in attributes are replaced", () => {
  const { course } = exampleCourse();
  const odd = structuredClone(course);
  odd.domains[0].groups[0].tasks[0].text = "Use {braces} and <tags>";
  odd.domains[0].groups[0].tasks[0].picks = [
    pick({
      title: 'The "quoted" title',
      target: { kind: "docs", path: "/azure/x" },
      source: "P2",
    }),
  ];
  const page = renderCourse(odd);
  assert.match(page, /^#### Use \\\{braces\\\} and \\<tags\\>$/m);
  assert.match(page, /<LinkCard title="The 'quoted' title"/);
  const supporting = structuredClone(course);
  supporting.domains[0].groups[0].tasks[0].picks = [
    pick({
      class: "supporting",
      relation: "operate",
      why: "x".repeat(400),
      evidence: "q",
      target: { kind: "docs", path: "/azure/y" },
      source: "P2",
    }),
  ];
  assert.ok(
    !/<LinkCard[^>]*description=/.test(renderCourse(supporting)),
    "no card has a description, whatever the pick's relation and reason",
  );
});

test("the rendered page has exactly the study guide's tree, even for headings with escaped characters", () => {
  const { course, guide } = exampleCourse();
  assert.deepEqual(
    diffTrees(guide, treeFromCourseMdx(renderCourse(course))).differences,
    [],
  );
  const odd = structuredClone(course);
  odd.domains[0].groups[0].tasks[0].text = "Use {braces} and <tags>";
  const guideWithOdd = structuredClone(guide);
  guideWithOdd.domains[0].groups[0].tasks[0].text = "Use {braces} and <tags>";
  assert.deepEqual(
    diffTrees(guideWithOdd, treeFromCourseMdx(renderCourse(odd))).differences,
    [],
  );
});

test("rendering is deterministic", () => {
  const { course } = exampleCourse();
  assert.equal(renderCourse(course), renderCourse(structuredClone(course)));
});

test("in a tab the core picks come before the supporting ones, whatever the order of the course file", () => {
  const { course } = exampleCourse();
  const task = course.domains[0].groups[0].tasks[0];
  task.picks = [
    pick({
      class: "supporting",
      relation: "operate",
      why: "Runs what the task sets up.",
      evidence: "q",
      target: { kind: "docs", path: "/azure/first" },
      title: "Supporting page",
      source: "P2",
      via: "/training/modules/intro-to-github",
    }),
    pick({
      target: { kind: "docs", path: "/azure/second" },
      title: "Core page",
      source: "P2",
      via: "/training/modules/intro-to-github",
    }),
  ];
  const page = renderCourse(course);
  assert.ok(page.indexOf("Core page") < page.indexOf("Supporting page"));
});

/** The first task of the example course with `core` core and `supporting` supporting pages of the documentation. */
function longTask(core, supporting) {
  const { course } = exampleCourse();
  const page = (kind, n, extra = {}) =>
    pick({
      target: { kind: "docs", path: `/azure/long/${kind}-${n}` },
      title: `${kind} page ${n}`,
      source: "P2",
      via: "/training/modules/intro-to-github",
      ...extra,
    });
  const task = course.domains[0].groups[0].tasks[0];
  task.picks = [
    ...Array.from({ length: core }, (_, i) => page("Core", i + 1)),
    ...Array.from({ length: supporting }, (_, i) =>
      page("Supporting", i + 1, {
        class: "supporting",
        relation: "operate",
        why: "Runs what the task sets up.",
        evidence: "q",
      }),
    ),
  ];
  return { course, task };
}
/** The titles of the cards of the long task: those in view, those behind "More pages", and what the button says. */
function cardsOf(page) {
  const [, before, button = "", after = ""] = page.match(
    /((?:Core|Supporting) page 1"[\s\S]*?)(?:<Dropdown title="([^"]+)"([\s\S]*?)<\/Dropdown>[\s\S]*?)?<\/TabItem>/,
  );
  const titles = (text) => text.match(/(?:Core|Supporting) page \d+(?=")/g);
  return { seen: titles(before) ?? [], button, folded: titles(after) ?? [] };
}

test("a task with more than 20 pages shows its core ones and keeps the supporting ones behind a button that counts them", () => {
  const page = renderCourse(longTask(6, 15).course);
  const { seen, button, folded } = cardsOf(page);
  assert.deepEqual(
    seen,
    [1, 2, 3, 4, 5, 6].map((n) => `Core page ${n}`),
  );
  assert.equal(button, "More pages (15)");
  assert.equal(folded.length, 15);
  assert.equal(folded[0], "Supporting page 1");
  assert.match(
    page,
    /^import \{ LinkCard, CardGrid, Dropdown, Tabs, TabItem \} from '@components\/docs';$/m,
  );
  // the button is in the tab of the pages it holds, after them, and the tab ends there
  assert.match(
    page,
    / {4}<\/CardGrid>\n {4}<Dropdown title="More pages \(15\)" description="Related steps and deeper details\. Read the pages above first\." icon="ph:books">\n {6}<CardGrid>\n {8}<LinkCard title="Supporting page 1"/,
  );
  assert.match(
    page,
    / {6}<\/CardGrid>\n {4}<\/Dropdown>\n {2}<\/TabItem>\n<\/Tabs>/,
  );
});

test("a task with 20 pages, or with only three supporting ones, shows them all", () => {
  for (const [core, supporting] of [
    [5, 15],
    [30, 3],
  ]) {
    const page = renderCourse(longTask(core, supporting).course);
    assert.equal(cardsOf(page).seen.length, core + supporting);
    assert.doesNotMatch(page, /Dropdown/);
  }
});

test("a long tab without a core page shows its first four pages", () => {
  const { seen, button } = cardsOf(renderCourse(longTask(0, 25).course));
  assert.deepEqual(
    seen,
    [1, 2, 3, 4].map((n) => `Supporting page ${n}`),
  );
  assert.equal(button, "More pages (21)");
});

test("what the page points to or counts is never behind the button: the page of another task's note, a marked card", () => {
  const { course, task } = longTask(6, 20);
  course.domains[0].groups[0].tasks[1].docOverlaps = [
    {
      path: "/azure/long/Supporting-9",
      title: "Supporting page 9",
      shownUnder: task.key,
    },
  ];
  const review = {
    picks: [
      {
        task: task.key,
        path: "/azure/long/Supporting-12",
        reasons: ["not sure"],
        why: "It may be too much.",
      },
    ],
  };
  const { seen, button, folded } = cardsOf(renderCourse(course, { review }));
  assert.deepEqual(seen.slice(6), ["Supporting page 9", "Supporting page 12"]);
  assert.equal(button, "More pages (18)");
  assert.equal(folded.length, 18);
});

test("the opening note says truthfully how many skill groups open with fundamentals", () => {
  const note = (share) => {
    const { course } = exampleCourse();
    const groups = course.domains.flatMap((d) => d.groups);
    const count = share(groups.length);
    for (const [i, group] of groups.entries())
      if (i < count)
        group.foundations = [
          pick({
            target: { kind: "docs", path: `/azure/idea-${i}` },
            class: "foundation",
            why: "It explains the idea.",
            evidence: "q",
          }),
        ];
    return renderCourse(course).match(/^:::note\n([^\n]*)$/m)[1];
  };
  assert.match(
    note((all) => all),
    / Each skill group opens with its fundamentals, the theory behind its tasks, to read before the tasks\./,
  );
  assert.match(
    note((all) => all - 1),
    / Most skill groups open with their fundamentals, the theory behind the tasks, to read before the tasks\./,
  );
  assert.match(
    note(() => 1),
    / Some skill groups open with their fundamentals, /,
  );
  assert.doesNotMatch(
    note(() => 0),
    /fundamentals/,
  );
});

test("a preview renders only the skill groups whose title contains the text, numbers its marks from 1 and says so", () => {
  const { course } = exampleCourse();
  const groups = course.domains.flatMap((d) => d.groups.map((g) => g.title));
  assert.ok(groups.length > 1, "the example has several skill groups");
  const only = groups[1];
  const rows = [...eachPick(course)];
  const review = {
    schemaVersion: 1,
    kind: "review",
    code: course.code,
    picks: rows.map(({ task, pick }) => ({
      task: task.key,
      path: pick.target.path,
      reasons: ["the judge is not sure (low confidence)"],
      why: "A reason.",
    })),
  };
  const page = renderCourse(course, { only, review });
  assert.match(page, /title: "GH-900 Study Guide Course: .+ \(review copy\)"/);
  assert.match(page, /preview of the skill groups whose title contains/);
  assert.ok(page.includes(`### ${only}`));
  for (const other of groups.filter((g) => g !== only && !only.includes(g)))
    assert.ok(!page.includes(`### ${other}`), other);
  // the marks of the shown group start at 1
  const numbers = [...page.matchAll(/description="#(\d+) /g)].map((m) =>
    Number(m[1]),
  );
  assert.deepEqual(
    numbers,
    numbers.map((_, i) => i + 1),
  );
  assert.equal(numberReview(course, review, { only }).length, numbers.length);
  assert.ok(numbers.length < rows.length, "fewer than the whole course");
  // no filter: the whole page, without the preview note
  assert.ok(!/preview of the skill groups/.test(renderCourse(course)));
  assert.ok(!/one skill group/.test(renderCourse(course)));
});

// ---- a task without a module of its own points to the module that also covers it (docs/courses.md)
const taskOf = (course, text) =>
  course.domains
    .flatMap((d) => d.groups.flatMap((g) => g.tasks))
    .find((t) => t.text === text);
const overlapOf = (course, text) => {
  const target = taskOf(course, text);
  const module = target.picks.find((p) => p.target.kind === "module");
  return {
    path: module.target.path,
    title: module.title,
    shownUnder: target.key,
  };
};

test("a task without a module of its own gets a note naming the module and linking the task it is listed under", () => {
  const { course } = exampleCourse();
  const task = taskOf(course, "Explain the GitHub Flow for collaboration");
  task.overlaps = [
    overlapOf(
      course,
      "Describe GitHub accounts, organizations, and enterprise options",
    ),
  ];
  const page = renderCourse(course);
  assert.match(
    page,
    /#### Explain the GitHub Flow for collaboration\n\n:::note\nThe Microsoft Learn module "[^"]+" also covers this task\. It is listed once, under \[Describe GitHub accounts, organizations, and enterprise options\]\(#describe-github-accounts-organizations-and-enterprise-options\)\.\n:::\n/,
  );
  assert.ok(
    !/Explain the GitHub Flow for collaboration\n\n:::note\nWe have not picked/.test(
      page,
    ),
    "the overlap note replaces the empty-task note",
  );
});

test("several modules make a list, and a module in another skill group names the group", () => {
  const { course } = exampleCourse();
  const task = taskOf(course, "Explain the GitHub Flow for collaboration");
  task.overlaps = [
    overlapOf(
      course,
      "Describe GitHub accounts, organizations, and enterprise options",
    ),
    overlapOf(course, "Describe the purpose and benefits of version control"),
  ];
  const page = renderCourse(course);
  assert.match(
    page,
    /These Microsoft Learn modules also cover this task\. Each is listed once, under the task named:\n\n- "[^"]+": under \[Describe GitHub accounts[^\]]*\]\(#[^)]+\)\n- "[^"]+": under \[Describe the purpose and benefits of version control\]\(#describe-the-purpose-and-benefits-of-version-control\) in the skill group Version control fundamentals\n:::/,
  );
});

test("the link follows the page's ids: a repeated heading gets -1, and a preview without the target links no task", () => {
  const { course } = exampleCourse();
  const target = taskOf(
    course,
    "Describe the purpose and benefits of version control",
  );
  const copy = structuredClone(
    taskOf(course, "Explain the GitHub Flow for collaboration"),
  );
  copy.key = `${copy.key}-copy`;
  copy.text = target.text;
  course.domains[0].groups[1].tasks.push(copy);
  taskOf(course, "Explain the GitHub Flow for collaboration").overlaps = [
    overlapOf(course, target.text),
  ];
  assert.match(
    renderCourse(course),
    /\(#describe-the-purpose-and-benefits-of-version-control\)/,
  );
  const preview = renderCourse(course, { only: "Working with GitHub" });
  assert.match(preview, /It is listed once, under another task\./);
});

test("a task with picks and a pointer shows the note above its tabs", () => {
  const { course } = exampleCourse();
  const task = taskOf(course, "Explain the difference between Git and GitHub");
  task.overlaps = [
    overlapOf(course, "Describe the purpose and benefits of version control"),
  ];
  const page = renderCourse(course);
  assert.match(
    page,
    /#### Explain the difference between Git and GitHub\n\n:::note\nThe Microsoft Learn module[^\n]*\n:::\n\n<Tabs>/,
  );
});

test("a task whose documentation was deduplicated onto a sibling task renders a docOverlaps note", () => {
  const { course } = exampleCourse();
  const target = taskOf(
    course,
    "Describe the purpose and benefits of version control",
  );
  const task = taskOf(course, "Explain the difference between Git and GitHub");
  task.picks = task.picks.filter((p) => p.target.kind === "module");
  task.docOverlaps = [
    {
      path: "/azure/github/version-control",
      title: "About version control",
      shownUnder: target.key,
    },
  ];
  const page = renderCourse(course);
  assert.match(
    page,
    /The Microsoft Learn documentation page "About version control" also covers this task\. It is listed once, under \[Describe the purpose and benefits of version control\]\(#describe-the-purpose-and-benefits-of-version-control\)\./,
  );
});

test("the note of a task whose documentation is listed elsewhere says whose pages they are", () => {
  const noteWith = (...pages) => {
    const { course } = exampleCourse();
    const target = taskOf(
      course,
      "Describe the purpose and benefits of version control",
    );
    const task = taskOf(
      course,
      "Explain the difference between Git and GitHub",
    );
    task.picks = [];
    task.docOverlaps = pages.map(([path, title]) => ({
      path,
      title,
      shownUnder: target.key,
    }));
    return renderCourse(course);
  };
  const learn = ["/azure/github/version-control", "About version control"];
  const manual = ["/docs/current/ddl-partitioning.html", "Table Partitioning"];
  const github = ["/en/get-started/git", "About Git"];
  assert.match(
    noteWith(manual),
    /The PostgreSQL manual page "Table Partitioning" also covers this task\. It is listed once,/,
  );
  assert.match(noteWith(github), /The GitHub page "About Git" also covers/);
  assert.match(
    noteWith(learn, [learn[0] + "-2", "More about it"]),
    /These Microsoft Learn documentation pages also cover this task\./,
  );
  assert.match(
    noteWith(learn, manual),
    /These documentation pages also cover this task\./,
  );
});
