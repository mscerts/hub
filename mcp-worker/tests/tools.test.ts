import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, test } from "node:test";
import { betaResultsNote } from "../../src/utils/beta-results.mjs";
import { versionState } from "../../src/utils/guide-changes/state.mjs";
import {
  buildPages,
  examLifecycle,
  skillsChangeOf,
} from "../scripts/bundle.ts";
import { cutCourse } from "../scripts/course.ts";
import {
  closedOffers,
  firstParagraph,
  formerExams,
  movedExams,
} from "../scripts/former.ts";
import { MAX_AREA, findSections } from "../src/course-sections.ts";
import { linkTitles } from "../src/markdown.ts";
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

/** What the server says about the hub's own pages, on the day the test runs. */
const today = new Date().toISOString().slice(0, 10);
const pagesOfToday = buildPages(today);

describe("the pages of the hub on the server", () => {
  test("a page is the text of its Markdown copy, with whole addresses and every link under its heading", async () => {
    const hub = await pagesOfToday;
    const hubPage = (slug: string) =>
      hub.docs.find((doc) => doc.slug === slug)!;
    assert.ok(hub.docs.length > 150);
    for (const { slug, body, areas = [] } of hub.docs) {
      const texts = [
        body,
        ...areas.flatMap((area) => area.groups.map((group) => group.content)),
      ];
      for (const text of texts) {
        assert.doesNotMatch(text, /\]\(\//, `${slug}: an address without the site`);
        assert.doesNotMatch(
          text,
          /<\/?(?:[A-Z][a-z]\w+|div|h[1-6]|img|p|span)[\s>/]|^import |^:::/m,
          `${slug}: a tag is left`,
        );
      }
    }
    const exam = hubPage("azure/az-305").body;
    const [start = "", text = ""] = exam.split(/^#### Text$/m);
    assert.match(
      start,
      /^\* Prerequisite: \[AZ-104: .+\]\(https:\/\/msfthub\.com\/certs\/azure\/az-104\/\)$/m,
    );
    assert.match(text, /^\n+\* \[Microsoft Learn\]\(https:\/\/learn\.microsoft\.com\//);
    assert.match(exam, /MSFTHUB\*\*/);
    // the tabs of a guide are its headings
    assert.match(hubPage("guide/partneremployees").body, /^#+ Enterprise$/m);
    // the products of a bare MeasureUp card come from the monitor's list
    assert.match(
      hubPage("azure/az-104").body,
      /^\* \[MeasureUp Practice Test\]\(https:\/\/www\.measureup\.com\/.+#u44\)$/m,
    );
  });

  test("a course is cut into its skill areas and groups, and nothing of it gets lost", async () => {
    const hub = await pagesOfToday;
    const courses = hub.docs.filter((doc) => doc.category === "courses");
    assert.ok(courses.length > 40);
    for (const { slug, body, areas = [] } of courses) {
      assert.ok(areas.length > 1, slug);
      assert.match(body, /^## Audience profile$/m, slug);
      assert.doesNotMatch(body, /^#### /m, slug);
      for (const { title, groups } of areas) {
        // a blueprint survey (DP-1000) names no shares of the exam
        if (slug !== "courses/dp-1000")
          assert.match(title, /\(\d+[–-]\d+%\)$/, slug);
        assert.ok(groups.length > 0, `${slug}: ${title}`);
        for (const group of groups) {
          assert.ok(group.skills.length > 0, `${slug}: ${group.title}`);
          assert.ok(!group.skills.includes("Fundamentals"));
          assert.equal(group.resources, linkTitles(group.content).length);
        }
      }
    }
    const resources = courses
      .flatMap((course) => course.areas ?? [])
      .flatMap((area) => area.groups)
      .reduce((sum, group) => sum + group.resources, 0);
    assert.ok(resources > 10_000, `${resources} links`);
  });

  test("an exam in the archive, a renamed one and one in Microsoft's table get a short answer", async () => {
    const hub = await pagesOfToday;
    const former = new Map(hub.formerExams.map((exam) => [exam.exam, exam]));
    assert.deepEqual(
      hub.formerExams.filter(({ exam }) =>
        hub.docs.some((doc) => doc.slug.endsWith(`/${exam.toLowerCase()}`)),
      ),
      [],
    );
    for (const exam of hub.formerExams) {
      assert.ok(exam.about.length > 20 && exam.about.length < 1500, exam.exam);
      assert.doesNotMatch(exam.about, /\]\(\/|\n/, exam.exam);
      if (exam.status === "Retired")
        assert.match(exam.retirementDate ?? "", /^\d{4}-\d{2}-\d{2}$/, exam.exam);
    }
    const ms102 = former.get("MS-102")!;
    assert.equal(ms102.status, "Retired");
    assert.equal(ms102.retirementDate, "2026-11-30");
    assert.equal(ms102.replacedBy, "AB-650");
    assert.match(ms102.about, /replaced by \[AB-650: /);
    assert.equal(
      ms102.url,
      "https://msfthub.com/certs/archive/microsoft365/ms-102/",
    );
    assert.equal(
      ms102.labsUrl,
      "https://msfthub.com/certs/archive/labs/microsoft365/ms-102/",
    );
    const pl400 = former.get("PL-400")!;
    assert.equal(pl400.replacedBy, "AB-400");
    assert.match(pl400.about, /^AB-400 is the updated version of exam PL-400/);
    assert.equal(pl400.url, "https://msfthub.com/certs/aibusiness/ab-400/");
    // an exam that we never had a page for, from Microsoft's table
    assert.equal(former.get("MB-910")?.about, "We have no page for this exam.");
    assert.equal(former.get("MB-910")?.url, undefined);
  });

  test("an offer that is paused or has expired says so, and is not among the vouchers", async () => {
    const hub = await pagesOfToday;
    assert.ok(hub.closedOffers.length > 5);
    const open = new Set(
      hub.docs.filter((doc) => doc.voucherCategory).map((doc) => doc.slug),
    );
    for (const { slug, about, status, url } of hub.closedOffers) {
      assert.ok(!open.has(slug), slug);
      assert.equal(status, "Not available now");
      assert.ok(about.length > 40, `${slug}: ${about}`);
      assert.match(url, /^https:\/\/msfthub\.com\/certs\/(?:archive\/)?vouchers\//);
    }
  });

  test("the page of an exam that has just left beta opens with the note for the people who took the beta", async () => {
    const { docs } = await pagesOfToday;
    const day = new Date(`${today}T00:00:00Z`);
    for (const { slug, body } of docs) {
      const code = slug.split("/")[1]?.toUpperCase();
      const isExam = /^(?:aibusiness|azure|dynamics|github|microsoft365|office|power|security)\//.test(slug);
      const note = isExam ? betaResultsNote(code, day) : null;
      if (note) assert.ok(body.includes(note[0]!.text), `${slug}: no note for the beta takers`);
      else assert.doesNotMatch(body, /your result will take (?:up to|about)/, slug);
    }
  });

  test("an exam comes with its certification, level, exam time and validity, as its page shows them", async () => {
    const hub = await pagesOfToday;
    const get = examTools({
      ...hub,
      blog: [],
      generatedAt: today,
      contentTrust: "untrusted",
    }).find((tool) => tool.definition.name === "msfthub_get_exam")!;
    const facts = async (slug: string) => {
      const exam = parseResult(await get.handler({ slug })) as Record<string, string>;
      return [exam["certification"], exam["level"], exam["examTime"], exam["validity"]];
    };
    assert.deepEqual(await facts("AZ-104"), [
      "Microsoft Certified: Azure Administrator Associate",
      "Intermediate",
      "100 minutes (+20 minutes if you get labs)",
      "1 year, free online renewal",
    ]);
    assert.deepEqual((await facts("AZ-900")).slice(2), ["45 minutes", "Does not expire"]);
    assert.equal((await facts("AZ-305"))[2], "100 minutes");
    // an exam that Microsoft only considers leads to no certification yet
    assert.deepEqual(await facts("DP-1000"), Array(4).fill(undefined));
  });
});

describe("what became of an exam or an offer", () => {
  const page = (slug: string, body: string, description = "") => ({
    slug,
    title: slug,
    description,
    body,
  });

  test("the first paragraph is the one below the headings and the mark of a box", () => {
    assert.equal(
      firstParagraph("## Retirement\n\nIt retired\non **May 1**.\n\nMore."),
      "It retired on **May 1**.",
    );
    assert.equal(
      firstParagraph("> **CAUTION:**\n>\n> The offer has ended.\n>\n> More.\n\n## Steps"),
      "The offer has ended.",
    );
    assert.equal(firstParagraph("## Only a heading\n"), "");
  });

  test("a redirect from one exam to another is a renamed exam, and other redirects are not", () => {
    const config = `redirects: {
      "/power/pl-400/": "/certs/aibusiness/ab-400/",
      "/certs/power/pl-400/": "/certs/aibusiness/ab-400/",
      "/certs/labs/power/pl-400/": "/certs/labs/aibusiness/ab-400/",
      "/certs/azure/az-800/": "/certs/archive/azure/az-800/",
      "/certs/power/pl-100/": "/certs/",
      "/certs/azure/az-104.md": "/certs/azure/az-104/",
    }`;
    assert.deepEqual([...movedExams(config)], [["PL-400", "aibusiness/ab-400"]]);
  });

  test("the date comes from Microsoft's table, our tracker or the archived page, the successor from the tracker or the redirect", () => {
    const former = formerExams({
      docs: [
        page("azure/ai-300", "> **NOTE:**\n>\n> A new exam."),
        page("aibusiness/ab-400", "> **NOTE:**\n>\n> AB-400 was PL-400."),
        page("azure/zz-900", "Still here."),
      ],
      archive: [
        page("azure/zz-100", "It retired.", "Old, retired June 30, 2026."),
        page("azure/zz-200", "It was replaced by ZZ-201."),
        page("azure/zz-300", "Only a listing."),
        page("labs/azure/zz-200", "Labs."),
        page("vouchers/zz300beta", "An offer."),
      ],
      moved: new Map([
        ["PL-400", "aibusiness/ab-400"],
        ["DP-100", "azure/ai-300"],
      ]),
      retiredRows: [
        { kind: "exam", status: "retired", code: "PL-400", name: "Old", date: "2026-10-30" },
        { kind: "exam", status: "retired", code: "ZZ-900", date: "2026-01-01" },
        { kind: "exam", status: "scheduled", code: "ZZ-901", date: "2027-01-01" },
        { kind: "certification", status: "retired", name: "Old" },
      ],
      retiringExams: [
        { code: "ZZ-200", retirementDate: "2026-09-30", replacementCode: "ZZ-201" },
      ],
    });
    assert.deepEqual(former, [
      {
        exam: "DP-100",
        status: "No longer listed",
        replacedBy: "AI-300",
        about:
          "We have no page for this exam any more. Its former address leads to AI-300.",
        url: "https://msfthub.com/certs/azure/ai-300/",
      },
      {
        exam: "PL-400",
        certification: "Old",
        status: "Retired",
        retirementDate: "2026-10-30",
        replacedBy: "AB-400",
        about: "AB-400 was PL-400.",
        url: "https://msfthub.com/certs/aibusiness/ab-400/",
      },
      {
        exam: "ZZ-100",
        description: "Old, retired June 30, 2026.",
        status: "Retired",
        retirementDate: "2026-06-30",
        about: "It retired.",
        url: "https://msfthub.com/certs/archive/azure/zz-100/",
      },
      {
        exam: "ZZ-200",
        status: "Retired",
        retirementDate: "2026-09-30",
        replacedBy: "ZZ-201",
        about: "It was replaced by ZZ-201.",
        url: "https://msfthub.com/certs/archive/azure/zz-200/",
        labsUrl: "https://msfthub.com/certs/archive/labs/azure/zz-200/",
      },
      {
        exam: "ZZ-300",
        status: "No longer listed",
        about: "Only a listing.",
        url: "https://msfthub.com/certs/archive/azure/zz-300/",
      },
    ]);
  });

  test("only voucher pages are offers", () => {
    assert.deepEqual(
      closedOffers(
        [page("vouchers/paused", "Paused."), page("guide/overview", "Text.")],
        [page("vouchers/over", "Over."), page("azure/zz-100", "Retired.")],
      ).map(({ slug, about, url }) => [slug, about, url]),
      [
        ["vouchers/paused", "Paused.", "https://msfthub.com/certs/vouchers/paused/"],
        ["vouchers/over", "Over.", "https://msfthub.com/certs/archive/vouchers/over/"],
      ],
    );
  });
});

const link = (title: string) => `* [${title}](https://example.com/)`;
const COURSE = [
  "> **NOTE:**",
  ">",
  "> How it works.",
  "",
  "## Audience profile",
  "",
  "You know Azure.",
  "",
  "### You should know",
  "",
  link("PowerShell"),
  "",
  "## Manage identities (20–25%)",
  "",
  "### Manage users",
  "",
  "#### Fundamentals",
  "",
  link("What is Entra ID?"),
  "",
  "#### Create users in C\\#",
  "",
  "##### Learning",
  "",
  link("Create users"),
  link("Users \\[preview\\]"),
  "",
  "### Manage access",
  "",
  "#### Assign roles",
  "",
  "No page is picked for this skill yet.",
  "",
  "## Implement storage (15–20%)",
  "",
  "### Configure storage accounts",
  "",
  "#### Create storage accounts",
  "",
  link("Storage account overview"),
  "",
  "#### Manage access keys",
  "",
  link("Storage account keys"),
].join("\n");

describe("the sections of a course", () => {
  const { opening, areas } = cutCourse(COURSE);
  const found = (wanted: string) =>
    findSections(areas, wanted).map(({ section }) => section);

  test("the opening is everything above the first skill area", () => {
    assert.match(opening, /^> \*\*NOTE:\*\*/);
    assert.match(opening, /\[PowerShell\]\(https:\/\/example\.com\/\)$/);
    assert.deepEqual(
      areas.map(({ title, groups }) => [
        title,
        ...groups.map((group) => [group.title, group.skills, group.resources]),
      ]),
      [
        [
          "Manage identities (20–25%)",
          ["Manage users", ["Create users in C#"], 3],
          ["Manage access", ["Assign roles"], 0],
        ],
        [
          "Implement storage (15–20%)",
          ["Configure storage accounts", ["Create storage accounts", "Manage access keys"], 2],
        ],
      ],
    );
    assert.equal(
      [
        opening,
        ...areas.flatMap(({ title, groups }) => [
          `## ${title}`,
          ...groups.map((group) => group.content),
        ]),
      ].join("\n\n"),
      COURSE,
    );
    // a text without skills stays in one piece
    assert.deepEqual(cutCourse("## A\n\nText."), { opening: "## A\n\nText.", areas: [] });
  });

  test("a section is found by its number, its title, a skill or words of one", () => {
    assert.deepEqual(found("1.2"), ["1.2"]);
    assert.deepEqual(found(" 2. "), ["2"]);
    assert.deepEqual(found("implement storage"), ["2"]);
    assert.deepEqual(found("Implement storage (15-20%)"), ["2"]);
    assert.deepEqual(found("Assign roles"), ["1.2"]);
    assert.deepEqual(found("create users in c#"), ["1.1"]);
    assert.deepEqual(found("access keys"), ["2.1"]);
    // two groups have the word, and no part of another word counts
    assert.deepEqual(found("access"), ["1.2", "2.1"]);
    assert.deepEqual(found("acc"), []);
    for (const wrong of ["3", "1.9", "", "?", "quantum"])
      assert.deepEqual(found(wrong), [], wrong);
  });
});

describe("the lifecycle of an exam", () => {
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

  test("every exam page of the hub with a badge has its status in the bundle, and only exam pages have one", async () => {
    const { docs } = await buildPages("2026-12-25");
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

  test("the hub's own exam and course pages get the change their study guides announce", async () => {
    const { docs } = await pagesOfToday;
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
        body: "### Get Started\n\n#### Text\n\n* [Microsoft Learn](https://learn.microsoft.com/training/courses/az-104t00?WT.mc_id=studentamb_165290)",
      },
      {
        slug: "vouchers/studentdiscount",
        title: "Student Exam Discount",
        description: "Academic discounts.",
        category: "vouchers",
        voucherCategory: "Special",
        body: "Verify academic status.",
      },
      {
        slug: "vouchers/virtualtrainingdays",
        title: "Virtual Training Days",
        description: "Paused voucher page without voucherCategory.",
        category: "vouchers",
        body: "Paused.",
      },
      {
        slug: "guide/schedulingexam",
        title: "Scheduling an Exam",
        description: "How to schedule.",
        category: "guide",
        body: "Steps.",
      },
      {
        slug: "prepare/role-based",
        title: "How to Prepare for Role-Based Exams",
        description: "Role-based exam readiness.",
        category: "prepare",
        body: "Readiness.",
      },
      {
        slug: "labs/azure/az-104",
        title: "AZ-104 Hands-on Labs",
        description: "Practical AZ-104 labs.",
        category: "labs",
        body: "### Microsoft Learn\n\n* [Manage Entra ID](https://learn.microsoft.com/training/modules/example)",
      },
      {
        slug: "labs/labtemplate",
        title: "Lab Template",
        category: "labs",
        body: "Template",
      },
      {
        slug: "courses/az-104",
        title: "AZ-104 Study Guide Course",
        description: "Structured AZ-104 course.",
        category: "courses",
        body: cutCourse(COURSE).opening,
        areas: cutCourse(COURSE).areas,
      },
    ],
    formerExams: [
      {
        exam: "MS-102",
        status: "Retired",
        retirementDate: "2026-11-30",
        replacedBy: "AB-650",
        about: "It was replaced by AB-650.",
        url: "https://msfthub.com/certs/archive/microsoft365/ms-102/",
      },
    ],
    closedOffers: [
      {
        slug: "vouchers/virtualtrainingdays",
        title: "Virtual Training Days",
        status: "Not available now",
        about: "Paused.",
        url: "https://msfthub.com/certs/vouchers/virtualtrainingdays/",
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
    const reworded = [{ old: "Lock a resource", new: "Lock resources" }];
    assert.deepEqual(
      skillsChange(
        { ...doc, skillsChange: { ...doc.skillsChange!, reworded } },
        "2027-01-10",
      ).skillsChange?.reworded,
      reworded,
    );
    for (const day of ["2027-01-11", "2027-02-09"]) {
      assert.equal(
        skillsChange(doc, day).skillsChange?.text,
        "They changed on January 11, 2027. One task is new.",
      );
      assert.equal("reworded" in skillsChange(doc, day).skillsChange!, false);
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

    // asked for by name, a paused offer says that it is one
    const paused = parseResult(
      await get.handler({ slug: "virtualtrainingdays" }),
    ) as { status: string; about: string; content?: string };
    assert.equal(paused.status, "Not available now");
    assert.equal(paused.about, "Paused.");
    assert.equal(paused.content, undefined);
    const unknown = await get.handler({ slug: "no-such-offer" });
    assert.equal(unknown.isError, true);
  });

  test("answers for an exam that has no page any more, whichever tool is asked", async () => {
    const tools = [
      ...examTools(sampleBundle),
      ...labTools(sampleBundle),
      ...courseTools(sampleBundle),
    ];
    const ask = (name: string, args: Record<string, unknown>) =>
      tools.find((tool) => tool.definition.name === name)!.handler(args);
    const [former] = sampleBundle.formerExams;
    for (const code of ["MS-102", "ms102", "microsoft365/ms-102"])
      assert.deepEqual(
        parseResult(await ask("msfthub_get_exam", { slug: code })),
        former,
      );
    assert.deepEqual(
      parseResult(await ask("msfthub_get_exam_labs", { exam: "MS-102" })),
      former,
    );
    assert.deepEqual(
      parseResult(await ask("msfthub_get_course", { exam: "MS-102" })),
      former,
    );
    // the search has it first, and the list of exams does not have it
    const found = parseResult(
      await ask("msfthub_search_exams", { query: "ms 102 administrator" }),
    ) as { exam?: string; slug?: string }[];
    assert.equal(found[0]?.exam, "MS-102");
    assert.equal(found[1]?.slug, "azure/az-104");
    const listed = parseResult(await ask("msfthub_list_exams", {})) as unknown[];
    assert.equal(listed.length, 1);
    for (const [name, args] of [
      ["msfthub_get_exam", { slug: "ZZ-999" }],
      ["msfthub_get_exam_labs", { exam: "ZZ-999" }],
      ["msfthub_get_course", { exam: "" }],
    ] as const)
      assert.equal((await ask(name, args)).isError, true, name);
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
        content: string;
      };
      assert.equal(found.url, "https://msfthub.com/certs/labs/azure/az-104/");
      assert.match(found.content, /^### Microsoft Learn\n\n\* \[Manage Entra ID\]/);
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
    assert.equal(listed[0]?.resourceCount, 5);

    // without a section the outline, with a number or words the links of that part
    const course = async (section?: string) =>
      parseResult(
        await getCourse.handler({ exam: "AZ-104", ...(section ? { section } : {}) }),
      ) as Record<string, any>;
    const outline = await course();
    assert.equal(outline["title"], "AZ-104 Study Guide Course");
    assert.match(outline["content"], /^## Audience profile$/m);
    assert.deepEqual(outline["outline"][0], {
      section: "1",
      title: "Manage identities (20–25%)",
      groups: [
        { section: "1.1", title: "Manage users", resources: 3, skills: ["Create users in C#"] },
        { section: "1.2", title: "Manage access", resources: 0, skills: ["Assign roles"] },
      ],
    });
    assert.doesNotMatch(JSON.stringify(outline), /Storage account overview/);

    const group = await course("2.1");
    assert.equal(group["exam"], "AZ-104");
    assert.equal(group["url"], "https://msfthub.com/certs/courses/az-104/");
    assert.equal(group["area"], "Implement storage (15–20%)");
    assert.match(
      group["content"],
      /#### Create storage accounts\n\n\* \[Storage account overview\][^#]+#### Manage access keys\n\n\* \[Storage account keys\]/,
    );
    assert.deepEqual(await course("manage access keys"), group);
    const area = await course("1");
    assert.match(area["content"], /^## Manage identities[^]+### Manage users[^]+### Manage access/);
    const several = await course("access");
    assert.equal(several["content"], undefined);
    assert.deepEqual(
      several["sections"].map(({ section }: { section: string }) => section),
      ["1.2", "2.1"],
    );
    const unknown = await getCourse.handler({ exam: "AZ-104", section: "9.9" });
    assert.equal(unknown.isError, true);
    assert.match(unknown.content[0]!.text, /1\.1 Manage users; 1\.2 Manage access; 2\.1 /);
  });

  test("a skill area that is too long for one answer is answered with its groups", async () => {
    const long = {
      ...sampleBundle,
      docs: sampleBundle.docs.map((doc) =>
        doc.areas
          ? {
              ...doc,
              areas: doc.areas.map((area) => ({
                ...area,
                groups: area.groups.map((group) => ({
                  ...group,
                  content: group.content.padEnd(MAX_AREA, "."),
                })),
              })),
            }
          : doc,
      ),
    };
    const getCourse = courseTools(long)[1]!;
    const area = parseResult(
      await getCourse.handler({ exam: "AZ-104", section: "1" }),
    ) as Record<string, any>;
    assert.equal(area["content"], undefined);
    assert.match(area["note"], /too long/);
    assert.deepEqual(
      area["groups"].map(({ section }: { section: string }) => section),
      ["1.1", "1.2"],
    );
    const group = parseResult(
      await getCourse.handler({ exam: "AZ-104", section: "1.1" }),
    ) as Record<string, any>;
    assert.equal(group["content"].length, MAX_AREA);
  });

  test("no answer about the hub's own pages is longer than an assistant accepts", async () => {
    // Claude takes about 150,000 characters: https://claude.com/docs/connectors/building
    const hub = await pagesOfToday;
    const bundle: ContentBundle = {
      ...hub,
      blog: [],
      generatedAt: "",
      contentTrust: "untrusted",
    };
    const tools = [
      ...examTools(bundle),
      ...courseTools(bundle),
      ...guideTools(bundle),
      ...labTools(bundle),
      ...voucherTools(bundle),
    ];
    const long: string[] = [];
    const ask = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await tools
        .find((tool) => tool.definition.name === name)!
        .handler(args);
      const { length } = result.content[0]!.text;
      if (length > 100_000) long.push(`${name} ${JSON.stringify(args)}: ${length}`);
    };
    for (const name of ["exams", "courses", "guides", "vouchers"])
      await ask(`msfthub_list_${name}`);
    for (const { slug, category, areas = [] } of hub.docs) {
      const exam = slug.split("/").pop();
      if (category === "labs") await ask("msfthub_get_exam_labs", { exam });
      else if (category === "courses") {
        await ask("msfthub_get_course", { exam });
        for (const [i, { groups }] of areas.entries()) {
          await ask("msfthub_get_course", { exam, section: `${i + 1}` });
          for (const j of groups.keys())
            await ask("msfthub_get_course", { exam, section: `${i + 1}.${j + 1}` });
        }
      } else if (category === "vouchers") await ask("msfthub_get_voucher", { slug });
      else if (category === "guide" || category === "prepare")
        await ask("msfthub_get_guide", { slug });
      else await ask("msfthub_get_exam", { slug });
    }
    assert.deepEqual(long, []);
  });

  test("the blog posts have canonical addresses", async () => {
    const [listBlog] = blogTools(sampleBundle);
    const posts = parseResult(await listBlog!.handler({})) as Array<{
      url: string;
    }>;
    assert.equal(posts[0]?.url, "https://msfthub.com/news/new-site-and-changes/");
  });
});
