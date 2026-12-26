import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import {
  renderCourseSingle,
  renderCourseVersions,
} from "../../scripts/lib/course-render.mjs";
import { versionLabels, versionMarks } from "../../scripts/lib/course-next.mjs";
import { daysUntil } from "../../src/utils/guide-change-date.mjs";
import {
  serializeEntry,
  serializeMdx,
} from "../../src/utils/markdown/serializeMdx.ts";
import { docsCollection } from "./helpers/docs-collection.mjs";
import { exampleCourse } from "./helpers/example-course.mjs";

/** The course in force and an upcoming course of the example exam: one task reworded, one added, one gone, one card new. */
function versions() {
  const { course } = exampleCourse();
  const next = structuredClone(course);
  const tasks = (c) =>
    c.domains.flatMap((d) => d.groups.flatMap((g) => g.tasks));
  tasks(next)[0].text = `${tasks(next)[0].text} and its history`;
  tasks(next)[2].picks.push({
    target: { kind: "docs", path: "/azure/github/new-page" },
    title: "A page only the upcoming course has",
    class: "core",
    source: "P4",
    decision: { by: "auto", at: "2026-11-01" },
  });
  const group = next.domains[0].groups[0];
  group.tasks.push({
    key: `${group.tasks[0].key}-added`,
    text: "A brand new skill",
    picks: [],
  });
  return { course, next };
}

/** The page with two versions, as the renderer writes it, for the effective day `effective`. */
function page(effective) {
  const { course, next } = versions();
  const marks = versionMarks({ current: course, next });
  const raw = renderCourseVersions(course, next, {
    marks,
    effective,
    labels: versionLabels({ effective, counts: marks.counts }),
  });
  return raw.replace(/^---[\s\S]*?---\n/, "");
}

test("the Markdown copy of a page with two versions is the course in force until the effective day", async () => {
  const copy = await serializeMdx(page("2999-01-01"));
  // the headings are Markdown headings again, and the courses' own words are there
  assert.match(copy, /^##? .+$/m);
  assert.match(
    copy,
    /^#### Describe the purpose and benefits of version control$/m,
  );
  // the upcoming course, the marks, the notes about the marks and the component itself are not
  assert.doesNotMatch(copy, /and its history/);
  assert.doesNotMatch(copy, /A brand new skill/);
  assert.doesNotMatch(copy, /A page only the upcoming course has/);
  assert.doesNotMatch(
    copy,
    /CourseVersions|course-legend|<h\d|slot=|course-mark|Leaves|New from/,
  );
  // nor the other version's wording, which the page shows under a reworded task
  assert.doesNotMatch(copy, /Now: /);
});

test("from the effective day the copy is the upcoming course, without badges", async () => {
  const copy = await serializeMdx(page("2000-01-01"));
  assert.match(
    copy,
    /^#### Describe the purpose and benefits of version control and its history$/m,
  );
  assert.match(copy, /^#### A brand new skill$/m);
  assert.match(copy, /A page only the upcoming course has/);
  assert.doesNotMatch(
    copy,
    /Describe the purpose and benefits of version control$/m,
  );
  assert.doesNotMatch(
    copy,
    /CourseVersions|course-legend|<h\d|slot=|course-mark|Reworded|New from/,
  );
  assert.doesNotMatch(copy, /Was: /);
});

test("a page whose versions differ only in wording is copied whole, with the newer wording and without its marks", async () => {
  const { course } = exampleCourse();
  const next = structuredClone(course);
  const [first] = next.domains[0].groups[0].tasks;
  first.text = `${first.text} and its history`;
  const { upcoming, counts } = versionMarks({ current: course, next });
  const page = renderCourseSingle(next, {
    side: upcoming,
    labels: versionLabels({ effective: "2999-01-01", counts }),
  });
  assert.match(page, /<CourseVersions single>/);
  assert.match(page, /course-mark[^>]*>Reworded from .*course-was[^>]*>Was: /);
  const copy = await serializeMdx(page.replace(/^---[\s\S]*?---\n/, ""));
  const tasks = next.domains.flatMap((d) => d.groups.flatMap((g) => g.tasks));
  assert.equal(copy.match(/^#### /gm)?.length, tasks.length);
  assert.match(
    copy,
    /^#### Describe the purpose and benefits of version control and its history$/m,
  );
  assert.match(copy, /^### \[Introduction to GitHub\]\(https:/m);
  assert.doesNotMatch(
    copy,
    /CourseVersions|course-legend|<h\d|course-mark|Reworded|Was: /,
  );
});

test("the Markdown copy of every course page with marks has each task of the course it shows", async () => {
  const root = resolve(import.meta.dirname, "../..");
  const pages = join(root, "src/content/docs/courses");
  const read = (name) => {
    const file = join(root, "src/data_files/courses", `${name}.json`);
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
  };
  let seen = 0;
  for (const name of readdirSync(pages).filter((f) => f.endsWith(".mdx"))) {
    const page = readFileSync(join(pages, name), "utf8");
    const tag = /<CourseVersions\b[^>]*>/.exec(page)?.[0];
    if (!tag) continue;
    seen += 1;
    const code = name.slice(0, -4).toUpperCase();
    const effective = /\beffective="([^"]+)"/.exec(tag)?.[1];
    const newer =
      / single\b/.test(tag) || (effective && daysUntil(effective) <= 0);
    const course = (newer && read(`${code}.next`)) || read(code);
    const copy = await serializeMdx(page.replace(/^---[\s\S]*?---\n/, ""));
    // a task is a heading of the fourth level, and so is the fundamentals part of a skill group
    const headings = [...copy.matchAll(/^#### (.*)$/gm)]
      .map((m) => m[1].replace(/\\([^a-z\d\s])/gi, "$1"))
      .filter((text) => text !== "Fundamentals");
    assert.deepEqual(
      headings,
      course.domains.flatMap((d) =>
        d.groups.flatMap((g) => g.tasks.map((t) => t.text)),
      ),
      name,
    );
  }
  assert.ok(seen > 0, "no course page has marks: this test checks nothing");
});

test("a page without versions is serialized as before: components are unwrapped, tabs become headings", async () => {
  const copy = await serializeMdx(
    [
      "import { LinkCard, Tabs, TabItem } from '@components/docs';",
      "",
      "## A heading",
      "",
      "<Tabs>",
      '  <TabItem label="Learning">',
      '    <LinkCard title="A card" href="https://example.com/a" description="About it"/>',
      "  </TabItem>",
      "</Tabs>",
      "",
    ].join("\n"),
  );
  assert.match(copy, /^## A heading$/m);
  assert.match(copy, /^### Learning$/m);
  assert.match(copy, /^### \[A card\]\(https:\/\/example\.com\/a\)$/m);
  assert.match(copy, /About it/);
  assert.doesNotMatch(copy, /<|import/);
});

test("RetirementBanner and MeasureUpCard retain their dates, replacement links and discount info in Markdown", async () => {
  const copy = await serializeMdx(
    [
      "import { CardGrid, LinkCard } from '@components/docs';",
      "import MeasureUpCard from '@components/MeasureUpCard.astro';",
      "import RetirementBanner from '@components/RetirementBanner.astro';",
      "",
      "<RetirementBanner",
      '  retireDate="February 1, 2099"',
      "  certRetires={true}",
      '  certificationName="Microsoft Certified: DevOps Engineer Expert"',
      '  replacementCode="AZ-401"',
      '  replacementName="Agentic DevOps"',
      '  replacementArea="azure"',
      ">",
      "",
      "Announcement link.",
      "",
      "</RetirementBanner>",
      "",
      "<MeasureUpCard>",
      '  <CardGrid slot="products">',
      '    <LinkCard title="MeasureUp Practice Test" href="https://www.measureup.com/az-400.html#u44" />',
      "  </CardGrid>",
      "",
      ":::note[Predecessor material]",
      "Material is from AZ-400.",
      ":::",
      "</MeasureUpCard>",
      "",
    ].join("\n"),
  );
  assert.match(copy, /CAUTION:/);
  assert.match(copy, /February 1, 2099/);
  assert.match(copy, /\[AZ-401: Agentic DevOps\]\(\/certs\/azure\/az-401\/\)/);
  assert.match(copy, /Announcement link\./);
  assert.match(copy, /^### MeasureUp Practice Tests$/m);
  assert.match(
    copy,
    /^### \[MeasureUp Practice Test\]\(https:\/\/www\.measureup\.com\/az-400\.html#u44\)$/m,
  );
  assert.match(copy, /\*\*MSFTHUB\*\*/);
  assert.match(copy, /\*\*Predecessor material:\*\*/);
  assert.match(copy, /Material is from AZ-400\./);
  assert.doesNotMatch(copy, /<|import/);
});

test("the text behind a dropdown is in the Markdown copy, under its title", async () => {
  const copy = await serializeMdx(
    [
      "import { Dropdown, Tabs, TabItem } from '@components/docs';",
      "",
      "<Tabs>",
      '  <TabItem label="Onsite">',
      '<Dropdown title="Test center rules" description="What to bring." icon="ph:building">',
      "",
      "- **Arrive early.** Or [lose the fee](https://example.com/fee).",
      "",
      "</Dropdown>",
      "  </TabItem>",
      "</Tabs>",
      "",
    ].join("\n"),
  );
  assert.match(
    copy,
    /^### Test center rules\n\nWhat to bring\.\n\n[-*] \*\*Arrive early\.\*\* Or \[lose the fee\]\(https:\/\/example\.com\/fee\)\.$/m,
  );
  assert.doesNotMatch(copy, /<|import|ph:building/);
});

test("real docs pages serialize cleanly without leaking JSX components or raw ::: callout fences", async () => {
  const root = resolve(import.meta.dirname, "../..");
  // The pages of retiring exams, which show a RetirementBanner. They are looked
  // up, not named: the archive moves such a page away once its exam has retired.
  const docs = "src/content/docs";
  const retiring = readdirSync(join(root, docs), { recursive: true })
    .map((name) => `${docs}/${String(name).replaceAll("\\", "/")}`)
    .filter(
      (rel) =>
        rel.endsWith(".mdx") &&
        readFileSync(join(root, rel), "utf8").includes("<RetirementBanner"),
    );
  for (const rel of [
    "src/content/docs/prepare/studymaterials.mdx",
    "src/content/docs/guide/schedulingexam.mdx",
    "src/content/docs/azure/AZ-104.mdx",
    "src/content/docs/azure/AZ-401.mdx",
    "src/content/docs/courses/ab-731.mdx",
    ...retiring,
  ]) {
    const raw = readFileSync(join(root, rel), "utf8").replace(
      /^---[\s\S]*?---\r?\n/,
      "",
    );
    const md = await serializeMdx(raw);
    const withoutFences = md.replace(/^```[\s\S]*?^```/gm, "");
    assert.doesNotMatch(
      withoutFences,
      /<(?:Aside|BetaBanner|RetirementBanner|MeasureUpCard|RelatedCerts|Dropdown|LinkCard|LinkButton|CardGrid|Card|Tabs|TabItem|Steps)\b/,
      rel,
    );
    assert.doesNotMatch(
      withoutFences,
      /^:::(?:note|tip|caution|danger)\b/m,
      rel,
    );
  }
});

test("the lists of the voucher page and the lab page are written out in their copies", async () => {
  const docs = [
    {
      id: "vouchers/replay",
      data: {
        title: "Replay bundles",
        description: "Two attempts in one bundle.",
        voucherCategory: "Special",
        voucherEnds: new Date("2999-03-01"),
      },
    },
    {
      id: "vouchers/campaign",
      data: {
        title: "Campaign",
        voucherCategory: "Special",
        voucherStarts: new Date("2999-01-05"),
      },
    },
    { id: "azure/az-104", data: { title: "AZ-104", examName: "Azure Admin" } },
    { id: "labs/azure/az-104", data: { title: "AZ-104 Hands-on Labs" } },
  ];
  const copy = await serializeMdx(
    [
      "import { Tabs, TabItem } from '@components/docs';",
      "import VoucherList from '../../components/VoucherList.astro';",
      "",
      "## Special Exam Vouchers",
      "",
      '<VoucherList category="Special" />',
      "",
      "## 50% Exam Vouchers",
      "",
      '<VoucherList category="50%" />',
      "",
      "<Tabs>",
      '  <TabItem label="Azure">',
      '    <LabList category="azure" />',
      "  </TabItem>",
      "</Tabs>",
      "",
    ].join("\n"),
    { docs },
  );
  assert.equal(
    copy,
    [
      "## Special Exam Vouchers",
      "",
      "* [Campaign](/certs/vouchers/campaign/) (Upcoming; Starts Jan 5, 2999)",
      "* [Replay bundles](/certs/vouchers/replay/): Two attempts in one bundle. (Deadline: Mar 1, 2999)",
      "",
      "## 50% Exam Vouchers",
      "",
      "No vouchers currently available in this category.",
      "",
      "### Azure",
      "",
      "* [AZ-104: Azure Admin](/certs/labs/azure/az-104/)",
      "",
    ].join("\n"),
  );
});

test("a box that the page shows above its content stands between the front matter and the text", async () => {
  const entry = { id: "azure/az-104", data: { title: "T" }, body: "Text.\n" };
  assert.equal(
    await serializeEntry(entry, [], "> Box.\n"),
    '---\ntitle: "T"\n---\n> Box.\n\nText.\n',
  );
  assert.equal(await serializeEntry(entry), '---\ntitle: "T"\n---\nText.\n');
});

test("a component the copy knows nothing about stops the build, with the page and the component in the message", async () => {
  await assert.rejects(
    serializeEntry({
      id: "guide/new",
      data: {},
      body: "<NewWidget kind='x' />",
    }),
    /Markdown copy of guide\/new would leave out <NewWidget>/,
  );
  await assert.rejects(
    serializeEntry({
      id: "vouchers",
      data: {},
      body: '<VoucherList category="100%" />',
    }),
    /Markdown copy of vouchers needs the docs collection for <VoucherList>/,
  );
});

test("every page of the site has a copy, and those of the voucher and lab pages list what the pages list", async () => {
  const docs = docsCollection("docs");
  const archive = docsCollection("archive");
  assert.ok(docs.length > 150 && archive.length > 20);
  const copies = new Map();
  for (const entry of [...docs, ...archive])
    copies.set(entry.id, await serializeEntry(entry, docs));

  const listed = (id) => [
    ...copies.get(id).matchAll(/^\* \[.+?\]\((\/certs\/[^)]+)\)/gm),
  ];
  const vouchers = docs.filter((doc) => doc.data.voucherCategory);
  assert.deepEqual(
    listed("vouchers")
      .map((m) => m[1])
      .sort(),
    vouchers.map((doc) => `/certs/${doc.id}/`).sort(),
  );
  const labs = docs.filter((doc) =>
    /^labs\/\w+\/[a-z]{2,3}-\d{3}$/.test(doc.id),
  );
  assert.ok(labs.length > 40);
  assert.deepEqual(
    listed("labs")
      .map((m) => m[1])
      .sort(),
    labs.map((doc) => `/certs/${doc.id}/`).sort(),
  );
});
