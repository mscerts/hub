import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, test } from "node:test";
import { versionState } from "../../src/utils/guide-changes/state.mjs";
import {
  attrVal,
  buildDocs,
  cleanDocBody,
  examLifecycle,
  expandMeasureUpCard,
  extractLinks,
  skillsChangeOf,
  unwrapActiveCourseVersion,
} from "../scripts/bundle.ts";
import { skillsChange, skillsChangeOn } from "../src/skills-change.ts";
import { examTools } from "../src/tools/exams.ts";
import {
  blogTools,
  courseTools,
  guideTools,
  labTools,
  voucherTools,
} from "../src/tools/rest.ts";
import type { ContentBundle, DocPage } from "../src/types.ts";

function parseResult(result: { content: { text: string }[]; isError?: boolean }) {
  assert.notEqual(result.isError, true, result.content[0]?.text);
  return JSON.parse(result.content[0]?.text ?? "null") as unknown;
}

describe("bundle extraction helpers", () => {
  test("preserves apostrophes and HTML entities in LinkCard attributes", () => {
    assert.equal(
      attrVal(
        `title="John Christopher's Course on Udemy" href="https://example.com"`,
        "title",
      ),
      "John Christopher's Course on Udemy",
    );
    assert.equal(
      attrVal(`title="Exam &quot;Beta&quot; &amp; Prep"`, "title"),
      'Exam "Beta" & Prep',
    );
  });

  test("writes the products of a bare MeasureUp card into the page, like a page that spells them out", () => {
    const bare = "<MeasureUpCard />\n";
    const links = extractLinks(bare, "2026-11-26", "AZ-104");
    assert.deepEqual(
      links.map((link) => [link.title, link.tab]),
      [
        ["MeasureUp Assessment", "MeasureUp"],
        ["MeasureUp Practice Test", "MeasureUp"],
      ],
    );
    for (const link of links)
      assert.match(link.href, /^https:\/\/www\.measureup\.com\/.+#u44$/);
    assert.equal(extractLinks(bare, "2026-11-26").length, 0);
    assert.equal(expandMeasureUpCard(bare), bare);
  });

  test("writes the retirement banner out: date, certification, replacement and the announcement", () => {
    const mdx = `
import RetirementBanner from '@components/RetirementBanner.astro';

<RetirementBanner
  retireDate="February 1, 2027"
  certRetires={true}
  certificationName="Microsoft Certified: Old Expert"
  replacementCode="ZZ-999"
  replacementName="Agents -> Production"
  replacementArea="azure"
  replacementCertification="Microsoft Certified: New Expert"
>

[Read the announcement](https://techcommunity.microsoft.com/blog/x).

</RetirementBanner>

Text after it.
`;
    const body = cleanDocBody(mdx, "2027-02-01");
    assert.match(body, /^> \*\*CAUTION:\*\*$/m);
    assert.match(
      body,
      /Microsoft Certified: Old Expert, are being retired on February 1, 2027\./,
    );
    assert.ok(
      body.includes(
        "> It will be replaced by [ZZ-999: Agents -> Production](/certs/azure/zz-999/).",
      ),
      body,
    );
    assert.match(body, /leads to the new Microsoft Certified: New Expert/);
    assert.match(body, /do so before February 1, 2027/);
    assert.match(body, /> \[Read the announcement\]\(https:/);
    assert.match(body, /^Text after it\.$/m);
    assert.doesNotMatch(body, /RetirementBanner|:::/);
    assert.match(
      cleanDocBody(mdx, "2027-02-02"),
      /were retired on February 1, 2027\./,
    );
    // self-closing, and an exam whose certification stays
    assert.match(
      cleanDocBody(
        '<RetirementBanner retireDate="March 1, 2027" certRetires={false} />',
        "2027-01-01",
      ),
      /The exam is being retired on March 1, 2027\. The certification will remain/,
    );
  });

  test("names the badge, the retirement date and the replacement of an exam", () => {
    const statuses = {
      azure: {
        "AZ-1": { text: "RETIRING" },
        "AZ-2": { text: "AT RISK" },
        "AZ-3": { text: "BETA" },
      },
    };
    const retiring = [
      { code: "AZ-1", retirementDate: "2027-02-01", replacementCode: "AZ-3" },
    ];
    const of = (code?: string) =>
      examLifecycle(code, "2026-12-25", statuses, retiring);
    assert.deepEqual(of("AZ-1"), {
      status: "Retiring",
      retirementDate: "2027-02-01",
      replacedBy: "AZ-3",
    });
    assert.deepEqual(of("AZ-2"), { status: "At risk" });
    assert.deepEqual(of("AZ-3"), { status: "Beta" });
    assert.deepEqual(of("AZ-104"), {});
    assert.deepEqual(of(undefined), {});
  });

  test("every exam page of the hub with a badge has its status in the bundle, and only exam pages have one", () => {
    const docs = buildDocs("2026-12-25");
    const withStatus = docs.filter((doc) => doc.status);
    assert.ok(withStatus.length > 0);
    for (const doc of withStatus)
      assert.match(doc.slug, /^[a-z0-9]+\/[a-z]{2,3}-\d{3,4}$/);
    for (const doc of docs.filter((d) => d.status === "Retiring")) {
      assert.match(doc.retirementDate ?? "", /^\d{4}-\d{2}-\d{2}$/, doc.slug);
      assert.match(doc.body, /being retired on|were retired on|was retired on/, doc.slug);
    }
  });

  test("tells of a change to the skills on the exam page and on the page of its course", () => {
    const guide = (asOf: string, firstSeen: string, n: number, task: string) => ({
      n,
      asOf,
      firstSeen,
      lines: [
        "## Skills measured",
        "### Audience profile",
        "You know Azure.",
        "### Skills at a glance",
        "- Plan (100%)",
        "### Plan (100%)",
        "#### Prepare",
        "- Create a resource group",
        "- Tag a resource",
        `- ${task}`,
      ],
    });
    const files: Record<string, unknown> = {
      "study-guide-history/AZ-104.json": {
        code: "AZ-104",
        versions: [
          guide("2026-10-01", "2026-10-15", 1, "Lock a resource"),
          guide("2027-01-11", "2026-12-20", 2, "Move a subscription"),
        ],
      },
      "courses/AZ-104.json": { inputs: { guideVersion: { n: 1 } } },
    };
    const of = (slug: string, today = "2026-12-26") =>
      skillsChangeOf(slug, today, (...names: string[]) => files[names.join("/")])
        .skillsChange;
    const change = of("azure/az-104");
    assert.equal(change?.date, "2027-01-11");
    assert.equal(
      change?.before,
      "The skills measured change on January 11, 2027.",
    );
    assert.match(change?.summary ?? "", /^Microsoft .*added 1 task/);
    assert.equal(change?.path, "/certs/changelog/az-104/");
    assert.equal(change?.course, undefined);
    assert.equal(
      of("courses/az-104")?.course,
      "This course follows the current skills and will be updated for the new ones.",
    );
    // no change known, another page of the exam, and a month after the day
    assert.equal(of("azure/az-400"), undefined);
    assert.equal(of("labs/azure/az-104"), undefined);
    assert.ok(of("azure/az-104", "2027-02-09"));
    assert.equal(of("azure/az-104", "2027-02-10"), undefined);
  });

  test("the hub's own exam and course pages get the change their study guides announce", () => {
    const today = new Date().toISOString().slice(0, 10);
    const docs = buildDocs(today);
    const histories = new URL(
      "../../src/data_files/study-guide-history/",
      import.meta.url,
    );
    const told = new Map(
      fs.readdirSync(histories).map((file) => [
        file.slice(0, -".json".length).toLowerCase(),
        versionState(
          JSON.parse(fs.readFileSync(new URL(file, histories), "utf8")),
          new Date(`${today}T00:00:00Z`),
        ).banner?.effective,
      ]),
    );
    let checked = 0;
    for (const doc of docs) {
      const [folder, code = ""] = doc.slug.split("/");
      const page = folder !== "labs" && /^[a-z]{2,3}-\d{3}$/.test(code);
      const date = page ? told.get(code) : undefined;
      assert.equal(doc.skillsChange?.date, date, doc.slug);
      if (date) checked++;
      // only the page of a course says which skills it follows
      if (doc.skillsChange && folder !== "courses")
        assert.equal(doc.skillsChange.course, undefined, doc.slug);
    }
    assert.equal(
      checked > 0,
      [...told.values()].some(Boolean),
      "a study guide changes, and no page says so",
    );
  });

  test("ignores commented-out tabs/cards and groups post-Tabs MeasureUp links separately", () => {
    const mdx = `
import { Tabs, TabItem, LinkCard } from '@components/docs';

{/*
<TabItem label="Applied Skills">
  <LinkCard title="Commented Skill" href="https://example.com/commented" />
</TabItem>
*/}

<LinkCard title="Study Guide" href="https://learn.microsoft.com/guide" />

<Tabs>
  <TabItem label="Paid">
    <LinkCard title="John Christopher's Course on Udemy" href="https://udemy.example/course" />
  </TabItem>
  <TabItem label="Misc">
    <LinkCard title="Community Repo" href="https://github.com/example/repo" />
  </TabItem>
</Tabs>

<MeasureUpCard>
  <CardGrid slot="products">
    <LinkCard title="MeasureUp Practice Test" href="https://www.measureup.com/test#u44" />
  </CardGrid>
</MeasureUpCard>
`;
    const links = extractLinks(mdx);
    assert.deepEqual(links, [
      {
        title: "Study Guide",
        href: "https://learn.microsoft.com/guide",
      },
      {
        title: "John Christopher's Course on Udemy",
        href: "https://udemy.example/course",
        tab: "Paid",
      },
      {
        title: "Community Repo",
        href: "https://github.com/example/repo",
        tab: "Misc",
      },
      {
        title: "MeasureUp Practice Test",
        href: "https://www.measureup.com/test#u44",
        tab: "MeasureUp",
      },
    ]);

    const body = cleanDocBody(`${mdx}\n:::note\nImportant detail.\n:::`);
    assert.doesNotMatch(body, /\{\/\*|Commented Skill|:::/);
    assert.match(body, /> \*\*NOTE:\*\*\n> Important detail\./);
  });

  test("keeps the title and the text of a dropdown", () => {
    const body = cleanDocBody(`
<Dropdown
  title="Online exam rules"
  description="One screen -> no second one."
  icon="ph:webcam"
>

- **No VPN.** See [the rules](https://example.com/rules).

</Dropdown>

Text after it.
`);
    assert.equal(
      body,
      [
        "### Online exam rules",
        "One screen -> no second one.",
        "- **No VPN.** See [the rules](https://example.com/rules).",
        "Text after it.",
      ].join("\n\n"),
    );
  });

  test("selects only the active CourseVersions slot and converts HTML headings", () => {
    const mdx = `
<CourseVersions effective="2027-01-11" currentLabel="Current" upcomingLabel="Upcoming">
<div slot="intro">:::caution\nChanging soon\n:::</div>
<div slot="current">
<div class="course-legend">:::note\nLegend\n:::</div>
<h2 id="current-domain">Current Domain <span class="course-mark">Leaves</span></h2>
<LinkCard title="Current Module" href="https://learn.microsoft.com/current" />
</div>
<div slot="upcoming">
<div class="course-legend">:::note\nUpcoming legend\n:::</div>
<h2 id="upcoming-domain">Upcoming Domain</h2>
<LinkCard title="Upcoming Module" href="https://learn.microsoft.com/upcoming" />
</div>
</CourseVersions>
`;
    assert.deepEqual(extractLinks(mdx, "2026-11-18"), [
      { title: "Current Module", href: "https://learn.microsoft.com/current" },
    ]);
    assert.deepEqual(extractLinks(mdx, "2027-01-11"), [
      { title: "Upcoming Module", href: "https://learn.microsoft.com/upcoming" },
    ]);
    const currentBody = cleanDocBody(unwrapActiveCourseVersion(mdx, "2026-11-18"));
    assert.match(currentBody, /## Current Domain/);
    assert.doesNotMatch(currentBody, /Upcoming Domain|Leaves|Legend/);
  });

  test("keeps the whole course of a page whose versions differ only in wording, without the marks", () => {
    const mdx = `
<CourseVersions single>
<div class="course-legend">
<p>Tasks marked are new wording.</p>
</div>
<h2 id="a-domain">A Domain</h2>
<h4 id="a-task">Configure alerts <span class="course-mark course-mark--neutral">Reworded from January 19, 2027</span><span class="course-was">Was: Configure alert notifications</span></h4>
<LinkCard title="A Module" href="https://learn.microsoft.com/module" />
</CourseVersions>
`;
    assert.deepEqual(extractLinks(mdx, "2026-12-22"), [
      { title: "A Module", href: "https://learn.microsoft.com/module" },
    ]);
    const body = cleanDocBody(mdx, "2026-12-22");
    assert.match(body, /^## A Domain$/m);
    assert.match(body, /^#### Configure alerts$/m);
    assert.doesNotMatch(body, /Was:|Reworded|Tasks marked/);
  });
});

describe("MCP content tools", () => {
  const sampleBundle: ContentBundle = {
    generatedAt: "2026-11-18T00:00:00.000Z",
    contentTrust: "untrusted",
    docs: [
      {
        slug: "azure/az-104",
        title: "AZ-104 Study Materials",
        examName: "Microsoft Azure Administrator",
        description: "Study materials for AZ-104.",
        category: "azure",
        links: [
          {
            title: "Microsoft Learn",
            href: "https://learn.microsoft.com/training/courses/az-104t00?WT.mc_id=studentamb_165290",
            tab: "Text",
          },
        ],
        body: "Overview",
      },
      {
        slug: "vouchers/studentdiscount",
        title: "Student Exam Discount",
        description: "Academic discounts.",
        category: "vouchers",
        voucherCategory: "Special",
        links: [],
        body: "Verify academic status.",
      },
      {
        slug: "vouchers/virtualtrainingdays",
        title: "Virtual Training Days",
        description: "Paused voucher page without voucherCategory.",
        category: "vouchers",
        links: [],
        body: "Paused.",
      },
      {
        slug: "guide/schedulingexam",
        title: "Scheduling an Exam",
        description: "How to schedule.",
        category: "guide",
        links: [],
        body: "Steps.",
      },
      {
        slug: "prepare/role-based",
        title: "How to Prepare for Role-Based Exams",
        description: "Role-based exam readiness.",
        category: "prepare",
        links: [],
        body: "Readiness.",
      },
      {
        slug: "labs/azure/az-104",
        title: "AZ-104 Hands-on Labs",
        description: "Practical AZ-104 labs.",
        category: "labs",
        links: [
          {
            title: "Manage Entra ID",
            href: "https://learn.microsoft.com/training/modules/example",
            tab: "Microsoft Learn",
          },
        ],
        body: "Lab notes.",
      },
      {
        slug: "labs/labtemplate",
        title: "Lab Template",
        category: "labs",
        links: [],
        body: "Template",
      },
      {
        slug: "courses/az-104",
        title: "AZ-104 Study Guide Course",
        description: "Structured AZ-104 course.",
        category: "courses",
        links: [
          {
            title: "Understand Entra ID",
            href: "https://learn.microsoft.com/training/modules/understand-aad",
            tab: "Learning",
          },
        ],
        body: "## Manage Azure identities",
      },
    ],
    blog: [
      {
        slug: "new-site-and-changes",
        title: "New Site",
        description: "Site launch",
        pubDate: "2026-01-01",
        authors: [{ name: "Maintainer" }],
        tags: ["news"],
        readTime: 3,
        body: "Post body",
      },
    ],
  };

  test("searches examName and returns canonical /certs/ URLs", async () => {
    const tools = examTools(sampleBundle);
    const search = tools.find((t) => t.definition.name === "msfthub_search_exams")!;
    const matches = parseResult(
      await search.handler({ query: "Azure Administrator" }),
    ) as Array<{ slug: string; examName?: string; url: string }>;
    assert.equal(matches.length, 1);
    assert.equal(matches[0]?.examName, "Microsoft Azure Administrator");
    assert.equal(matches[0]?.url, "https://msfthub.com/certs/azure/az-104/");
  });

  test("says on the day of the question whether a change of the skills is still ahead", async () => {
    const doc: DocPage = {
      ...sampleBundle.docs[0]!,
      skillsChange: {
        date: "2027-01-11",
        firstDay: "2027-01-11",
        lastDay: "2027-02-09",
        before: "They change on January 11, 2027.",
        after: "They changed on January 11, 2027.",
        summary: "One task is new.",
        path: "/certs/changelog/az-104/",
      },
    };
    assert.deepEqual(skillsChange(doc, "2027-01-10"), {
      skillsChange: {
        date: "2027-01-11",
        text: "They change on January 11, 2027. One task is new.",
        url: "https://msfthub.com/certs/changelog/az-104/",
      },
    });
    assert.deepEqual(skillsChangeOn(doc, "2027-01-10"), {
      skillsChangeOn: "2027-01-11",
    });
    for (const day of ["2027-01-11", "2027-02-09"]) {
      assert.equal(
        skillsChange(doc, day).skillsChange?.text,
        "They changed on January 11, 2027. One task is new.",
      );
      assert.deepEqual(skillsChangeOn(doc, day), {});
    }
    assert.deepEqual(skillsChange(doc, "2027-02-10"), {});
    assert.deepEqual(skillsChange(sampleBundle.docs[0]!, "2027-01-10"), {});

    // the answers have it: the whole change for one exam or course, its day in a list
    const ahead = {
      ...doc.skillsChange!,
      date: "2999-01-11",
      firstDay: "2999-01-11",
      lastDay: "2999-02-09",
    };
    const bundle: ContentBundle = {
      ...sampleBundle,
      docs: sampleBundle.docs.map((d) =>
        d.slug === "azure/az-104"
          ? { ...d, skillsChange: ahead }
          : d.slug === "courses/az-104"
            ? { ...d, skillsChange: { ...ahead, course: "The old skills." } }
            : d,
      ),
    };
    const ask = async (name: string, args: Record<string, unknown>) =>
      parseResult(
        await [...examTools(bundle), ...courseTools(bundle)]
          .find((tool) => tool.definition.name === name)!
          .handler(args),
      ) as Record<string, any>;
    const exam = await ask("msfthub_get_exam", { slug: "AZ-104" });
    assert.match(exam["skillsChange"].text, /^They change on .* One task is new\.$/);
    const course = await ask("msfthub_get_course", { exam: "AZ-104" });
    assert.equal(course["skillsChange"].course, "The old skills.");
    const list = await ask("msfthub_list_exams", {});
    assert.equal(list[0].skillsChangeOn, "2999-01-11");
    assert.equal(list[0].skillsChange, undefined);
    const found = await ask("msfthub_search_exams", { query: "AZ-104" });
    assert.equal(found[0].skillsChangeOn, "2999-01-11");
  });

  test("excludes paused/unlisted vouchers lacking voucherCategory", async () => {
    const tools = voucherTools(sampleBundle);
    const list = tools.find((t) => t.definition.name === "msfthub_list_vouchers")!;
    const get = tools.find((t) => t.definition.name === "msfthub_get_voucher")!;
    const items = parseResult(await list.handler({})) as Array<{
      slug: string;
      url: string;
    }>;
    assert.deepEqual(items.map((i) => i.slug), ["vouchers/studentdiscount"]);
    assert.equal(items[0]?.url, "https://msfthub.com/certs/vouchers/studentdiscount/");

    const paused = await get.handler({ slug: "virtualtrainingdays" });
    assert.equal(paused.isError, true);
  });

  test("includes both guide and prepare pages in guideTools", async () => {
    const tools = guideTools(sampleBundle);
    const list = tools.find((t) => t.definition.name === "msfthub_list_guides")!;
    const items = parseResult(await list.handler({})) as Array<{ slug: string }>;
    assert.deepEqual(
      items.map((i) => i.slug),
      ["guide/schedulingexam", "prepare/role-based"],
    );
  });

  test("matches lab pages by exact exam code without substring false positives", async () => {
    const [getLabs] = labTools(sampleBundle);
    assert.ok(getLabs);

    for (const bad of ["azure", "lab", "labtemplate"]) {
      const res = await getLabs.handler({ exam: bad });
      assert.equal(res.isError, true, `expected '${bad}' not to match`);
    }

    for (const valid of ["AZ-104", "az104", "labs/azure/az-104"]) {
      const found = parseResult(await getLabs.handler({ exam: valid })) as {
        url: string;
        labsByCategory: Record<string, unknown[]>;
      };
      assert.equal(found.url, "https://msfthub.com/certs/labs/azure/az-104/");
      assert.equal(found.labsByCategory["Microsoft Learn"]?.length, 1);
    }
  });

  test("lists and retrieves Study Guide Courses and canonical blog URLs", async () => {
    const cTools = courseTools(sampleBundle);
    const listCourses = cTools.find(
      (t) => t.definition.name === "msfthub_list_courses",
    )!;
    const getCourse = cTools.find(
      (t) => t.definition.name === "msfthub_get_course",
    )!;

    const listed = parseResult(
      await listCourses.handler({ category: "azure" }),
    ) as Array<{ exam: string; url: string; resourceCount: number }>;
    assert.equal(listed.length, 1);
    assert.equal(listed[0]?.exam, "AZ-104");
    assert.equal(listed[0]?.url, "https://msfthub.com/certs/courses/az-104/");
    assert.equal(listed[0]?.resourceCount, 1);

    const course = parseResult(await getCourse.handler({ exam: "AZ-104" })) as {
      exam: string;
      resources: Record<string, unknown[]>;
    };
    assert.equal(course.exam, "AZ-104");
    assert.equal(course.resources["Learning"]?.length, 1);

    const [listBlog] = blogTools(sampleBundle);
    const posts = parseResult(await listBlog!.handler({})) as Array<{
      url: string;
    }>;
    assert.equal(posts[0]?.url, "https://msfthub.com/news/new-site-and-changes/");
  });
});
