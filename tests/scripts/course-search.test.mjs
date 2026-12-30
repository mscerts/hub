import assert from "node:assert/strict";
import test from "node:test";
import {
  SEARCH_LIMITS,
  cacheQuestions,
  excerptsOf,
  familiesOf,
  fuseHits,
  gapCandidates,
  githubKey,
  githubQueries,
  judgedPairs,
  learnQueries,
  mergeFound,
  searchTasks,
  unsearchedGaps,
  wantsGithub,
} from "../../scripts/lib/course-search.mjs";
import { exampleCourse, pick } from "./helpers/example-course.mjs";
import { candidatesFile } from "./helpers/example-judging.mjs";

const TASK = {
  key: "a/b/share",
  text: "Configure settings  for sharing",
  domain: "Manage data",
  group: "Secure the lakehouse",
};
const hit = (path, extra = {}) => ({
  key: githubKey(path),
  path,
  title: path.split("/").at(-1),
  ...extra,
});

// ---------------------------------------------------------------------------
// what is asked
// ---------------------------------------------------------------------------
test("a skill is asked for in its own words, with the exam and the skill group, and with the model's phrases", () => {
  const phrases = ["OneLake data sharing", "Configure settings for sharing"];
  assert.deepEqual(learnQueries(TASK, { name: "Fabric Engineer" }, phrases), [
    "Configure settings for sharing",
    "Fabric Engineer: Configure settings for sharing",
    "Secure the lakehouse: Configure settings for sharing",
    "OneLake data sharing",
  ]);
  assert.deepEqual(learnQueries({ text: "Only a text" }, {}), ["Only a text"]);
  assert.deepEqual(githubQueries(TASK, ["runner groups"]), [
    "Configure settings for sharing",
    "Secure the lakehouse Configure settings for sharing",
    "runner groups",
  ]);
  assert.equal(learnQueries({ text: "x".repeat(900) }, null)[0].length, 300);
  assert.deepEqual(cacheQuestions(TASK, ["OneLake data sharing"]), [
    { text: TASK.text, context: "Secure the lakehouse" },
    { text: "OneLake data sharing" },
  ]);
});

test("GitHub Docs is searched for the GitHub exams only, and its editions are one page", () => {
  assert.equal(wantsGithub("GH-200"), true);
  assert.equal(wantsGithub("AZ-104"), false);
  assert.equal(
    githubKey("/en/enterprise-cloud@latest/admin/scim"),
    "/en/admin/scim",
  );
  assert.equal(githubKey("/en/admin/scim"), "/en/admin/scim");
});

test("the documentation areas of a course are those it lists more than one page of", () => {
  const { course } = exampleCourse();
  const task = course.domains[0].groups[0].tasks[0];
  const docs = (path) => pick({ target: { kind: "docs", path } });
  task.picks = [
    docs("/fabric/data-engineering/a"),
    docs("/fabric/data-engineering/b"),
    docs("/azure/storage/only-one"),
    pick({ target: { kind: "module", path: "/training/modules/x" } }),
  ];
  course.domains = [{ groups: [{ tasks: [task] }] }];
  const families = familiesOf(course);
  assert.equal(families.length, 1);
  assert.match(families[0], /^\/fabric/);
});

// ---------------------------------------------------------------------------
// putting the answers together
// ---------------------------------------------------------------------------
test("a page that two questions find comes before one that a single question put higher", () => {
  const paths = (hits) => hits.map((h) => h.path);
  const a = [hit("/x/one"), hit("/x/both")];
  const b = [hit("/x/two"), hit("/x/both")];
  assert.equal(paths(fuseHits([a, b]))[0], "/x/both");
  assert.deepEqual(paths(fuseHits([a, b])).slice(1), ["/x/one", "/x/two"]);
  // a page of the exam's own area moves up, but not past everything
  const own = (h) => (h.path === "/x/two" ? 1.5 : 1);
  assert.deepEqual(paths(fuseHits([[hit("/x/one"), hit("/x/two")]], own)), [
    "/x/two",
    "/x/one",
  ]);
  assert.deepEqual(fuseHits([[], []]), []);
});

test("what is known about a page is what the first list says, with the texts of all", () => {
  const live = [hit("/x/a", { title: "Shown by the site", texts: ["one"] })];
  const again = [hit("/x/a", { title: "Other", texts: ["one", "two"] })];
  const cached = [hit("/x/a", { title: "" })];
  assert.deepEqual(fuseHits([live, again, cached]), [
    hit("/x/a", { title: "Shown by the site", texts: ["one", "two"] }),
  ]);
  assert.deepEqual(live[0].texts, ["one"], "the lists stay as they are");

  // the general edition wins over Enterprise Cloud, unless only the cache believes in it
  const cloud = hit("/en/enterprise-cloud@latest/admin/scim");
  const general = hit("/en/admin/scim");
  assert.equal(fuseHits([[cloud], [general]])[0].path, "/en/admin/scim");
  assert.equal(
    fuseHits([[cloud], [{ ...general, unconfirmed: true }]])[0].path,
    cloud.path,
  );
});

const cacheOf = (learn, github = []) => {
  const questions = [];
  return {
    questions,
    learn: { search: (q) => (questions.push(["learn", q.text]), learn) },
    github: { search: (q) => (questions.push(["github", q.text]), github) },
  };
};

test("the cache alone answers when no site may be asked", async () => {
  const cache = cacheOf([hit("/azure/a/x"), hit("/fabric/b/y")]);
  const { found, asked, failed } = await searchTasks({
    tasks: [TASK],
    exam: { code: "DP-700", name: "Fabric" },
    cache,
    phrases: new Map([[TASK.key, ["sharing"]]]),
    families: ["/fabric/b"],
  });
  assert.equal(asked, 0);
  assert.deepEqual(failed, []);
  assert.deepEqual(cache.questions, [
    ["learn", TASK.text],
    ["learn", "sharing"],
  ]);
  assert.deepEqual(
    found.get(TASK.key).learn.map((h) => h.path),
    ["/fabric/b/y", "/azure/a/x"],
    "the area of the exam's own course counts more",
  );
  assert.deepEqual(found.get(TASK.key).github, []);
});

test("the sites' answers come on top, and a question without an answer leaves the cache's", async () => {
  const cache = cacheOf([hit("/azure/a/x")], [hit("/en/a/runner")]);
  const asked = [];
  const live = {
    learn: {
      search: async (query) => {
        asked.push(["learn", query]);
        if (query.startsWith("Actions")) throw new Error("down");
        return [hit("/azure/a/live", { title: "Live" })];
      },
    },
    github: {
      search: async (query) => {
        asked.push(["github", query]);
        return [hit("/en/a/runner", { title: "Runner" })];
      },
    },
  };
  const result = await searchTasks({
    tasks: [TASK],
    exam: { code: "GH-200", name: "Actions" },
    cache,
    live,
  });
  assert.equal(result.asked, 5);
  assert.equal(asked.length, 5);
  assert.deepEqual(result.failed, [
    {
      site: "learn",
      task: TASK.key,
      query: "Actions: Configure settings for sharing",
      error: "down",
    },
  ]);
  const { learn, github } = result.found.get(TASK.key);
  assert.deepEqual(
    learn.map((h) => h.path),
    ["/azure/a/live", "/azure/a/x"],
  );
  assert.equal(github[0].title, "Runner", "the site's own words come first");
});

test("a site that stays too busy is left alone, the other one is still asked", async () => {
  const tasks = Array.from({ length: 6 }, (_, i) => ({
    ...TASK,
    key: `t${i}`,
    text: `Task ${i}`,
    group: "",
  }));
  let learnCalls = 0;
  let githubCalls = 0;
  const { found, asked, failed } = await searchTasks({
    tasks,
    exam: { code: "GH-200" },
    cache: cacheOf([hit("/azure/a/x")]),
    live: {
      learn: {
        search: async () => {
          learnCalls++;
          throw Object.assign(new Error("HTTP 429"), { status: 429 });
        },
      },
      github: { search: async () => (githubCalls++, []) },
    },
    lanes: 1,
  });
  assert.equal(learnCalls, 1, "asked once, then left alone");
  assert.equal(githubCalls, 6);
  assert.equal(asked, 12);
  assert.equal(failed.length, 6);
  assert.equal(failed[0].error, "HTTP 429");
  assert.equal(failed[1].error, "not asked: too busy");
  assert.equal(found.get("t5").learn.length, 1, "the cache still answers");
});

// ---------------------------------------------------------------------------
// what a judge may quote
// ---------------------------------------------------------------------------
test("the excerpts of a page are its opening and what is closest to the skill, in the order of the page", () => {
  const text = `# Pipeline runs
> [!NOTE]
> This note is about something else entirely and is left out.

A pipeline run is one execution of a pipeline in your workspace.

## Prerequisites
You need a workspace with a capacity assigned to it.

## Monitor pipeline runs
1. In the [monitoring hub](/fabric/admin/monitoring-hub), select **View run history**.
2. To monitor a run, open the pipeline and select the run history of the pipeline.

| A table | is left out because it is not a sentence |

\`\`\`json
{ "monitor": "the pipeline runs of code are left out of the excerpts." }
\`\`\`

## Clean up
Delete the workspace when you no longer need the resources of it.
The following settings are available for monitoring a pipeline run:

## Rerun a failed pipeline run
You can rerun a pipeline from the activity that failed in the pipeline run.
`;
  assert.deepEqual(excerptsOf([text], "Monitor pipeline runs"), [
    {
      where: "opening of the page",
      text: "A pipeline run is one execution of a pipeline in your workspace.",
    },
    { where: "heading on the page", text: "Monitor pipeline runs" },
    { where: "heading on the page", text: "Rerun a failed pipeline run" },
    {
      where: "text of the page",
      text: "In the monitoring hub, select View run history.",
    },
    {
      where: "text of the page",
      text: "To monitor a run, open the pipeline and select the run history of the pipeline.",
    },
    {
      where: "text of the page",
      text: "You can rerun a pipeline from the activity that failed in the pipeline run.",
    },
  ]);
  // line ends of Windows, and a page whose title is repeated as a heading
  assert.deepEqual(
    excerptsOf(
      ["# Runs\r\n## Runs\r\nEvery run of a pipeline has a status.\r\n"],
      "runs",
    ),
    [
      {
        where: "opening of the page",
        text: "Every run of a pipeline has a status.",
      },
    ],
  );
  assert.deepEqual(excerptsOf([], "x"), []);
  assert.deepEqual(excerptsOf(undefined, "x"), []);
});

// ---------------------------------------------------------------------------
// from a hit to a candidate
// ---------------------------------------------------------------------------
const T0 = "networking/configure/t0";
const T1 = "networking/configure/t1";
const merge = (hits, extra = {}, options = {}) => {
  const { candidates, pools } = candidatesFile(undefined, options);
  const result = mergeFound({
    candidates: { ...candidates, exam: { ...candidates.exam, ...extra.exam } },
    found: new Map([[T0, { learn: [], github: [], ...hits }]]),
    pools,
    ...extra.args,
  });
  const task = result.candidates.tasks.find((t) => t.key === T0);
  return {
    ...result,
    before: candidates.tasks.find((t) => t.key === T0).candidates,
    task,
    added: task.candidates.filter((c) => c.searchRank),
  };
};

test("a page that is on the shortlist is marked, a new one is added after it with its rank", () => {
  const { before, task, added, report, candidates } = merge({
    learn: [
      hit("/azure/virtual-network/virtual-networks-udr-overview", {
        title: "x",
        texts: ["# UDR\nCustom routes override the default system routes."],
      }),
      hit("/azure/network-watcher/next-hop-overview", { title: "x" }),
      hit("/entra/identity/users/manage", {
        title: "Manage users",
        texts: ["# Manage users\nYou can create and delete users here."],
      }),
    ],
  });
  assert.ok(before.length > 0);
  assert.equal(task.candidates.length, before.length + added.length);
  const known = task.candidates.find((c) =>
    c.target.path.endsWith("udr-overview"),
  );
  assert.equal(known.alsoFound, true);
  assert.equal(known.searchRank, undefined);
  assert.equal(
    known.excerpts[0].text,
    "Custom routes override the default system routes.",
    "what the search has read is there for the judge",
  );
  const users = added.find((c) => c.target.path.endsWith("/users/manage"));
  assert.equal(users.source, "P4");
  assert.equal(users.title, "Manage users");
  assert.equal(users.searchRank, 3);
  assert.equal(users.excerpts[0].where, "opening of the page");
  assert.equal(report.found, 3);
  assert.equal(report.added, added.length);
  assert.deepEqual(report.unread, []);
  assert.equal(candidates.tasks.length, 2, "a skill nothing was found for");
  assert.equal(
    candidates.stats.candidates,
    candidates.tasks.reduce((n, t) => n + t.candidates.length, 0),
  );
});

test("a module is placed as a whole, whichever of its units was found, and once", () => {
  const { added, report } = merge({
    learn: [
      hit("/training/modules/sap-routes/1-unit"),
      hit("/training/modules/sap-routes"),
      hit("/training/modules/gone-routes"),
      hit("/training/modules/never-was/2-unit"),
      hit("/training/paths/net"),
      hit("/credentials/certifications/exams/net-100"),
      hit("/azure"),
    ],
  });
  assert.deepEqual(
    added.map((c) => [c.target, c.title, c.unitSig]),
    [
      [
        { kind: "module", path: "/training/modules/sap-routes" },
        "User-defined routes for SAP landscapes",
        "sig-sap-routes",
      ],
    ],
  );
  assert.deepEqual(report.dropped, {
    removed: 1,
    "not-in-cache": 1,
    "not-a-page": 3,
  });
});

test("a retired page and one that only the cache names without an address stay out; a new page of the site is taken", () => {
  const { added, report } = merge({
    learn: [
      hit("/azure/virtual-network/udr-deprecated", {
        title: "User-defined routes (retired)",
      }),
      hit("/azure/virtual-network/udr-ghost"),
      hit("/azure/virtual-network/brand-new", {
        title: "Routes with a new feature",
        texts: ["# Routes\nThis page was added yesterday by Microsoft."],
      }),
      // not in the address list either, but a page the other filters know
      hit("/previous-versions/azure/routes", {
        title: "Routes",
        texts: ["# Routes"],
      }),
      hit("/azure/virtual-network/routes-faq", {
        title: "Routes FAQ",
        texts: ["# Routes FAQ"],
      }),
    ],
  });
  assert.deepEqual(
    added.map((c) => c.target.path),
    ["/azure/virtual-network/brand-new"],
  );
  assert.deepEqual(report.dropped, { retired: 2, "not-in-cache": 1, faq: 1 });
});

test("a page of another documentation area than the exam's says so", () => {
  const learn = [
    hit("/entra/identity/users/manage", { title: "Users", texts: ["# Users"] }),
  ];
  const outside = merge({ learn }, { exam: { families: ["/azure/x"] } });
  assert.equal(outside.added[0].foreignFamily, true);
  const inside = merge(
    { learn },
    { exam: { families: [outside.added[0].family] } },
  );
  assert.equal(inside.added[0].foreignFamily, undefined);
  const unknown = merge({ learn }, { exam: { families: [] } });
  assert.equal(unknown.added[0].foreignFamily, undefined);
});

test("a page that the cache has no text for is named, and judged by what its site says once it was read", () => {
  const silent = "/entra/identity/users/manage";
  const learn = [hit(silent, { title: "" })];
  const first = merge({ learn });
  assert.deepEqual(first.report.unread, [silent]);
  assert.deepEqual(first.report.dropped, { "no-title": 1 });
  assert.equal(first.added.length, 0);

  const page = {
    path: silent,
    title: "Manage users",
    description: "How to manage the users of a tenant.",
    markdown:
      "# Manage users\nCreate users one by one or many at a time.\n## Delete users\n",
  };
  const read = merge({ learn }, { args: { pages: new Map([[silent, page]]) } });
  assert.deepEqual(read.report.unread, []);
  assert.equal(read.added[0].title, "Manage users");
  assert.deepEqual(read.added[0].excerpts, [
    { where: "page description", text: page.description },
    {
      where: "opening of the page",
      text: "Create users one by one or many at a time.",
    },
    { where: "heading on the page", text: "Delete users" },
  ]);

  // gone: left out. Moved: at its new address. Not readable now: left out without a title, kept with one
  const withPage = (answer, title = "") =>
    merge(
      { learn: [hit(silent, { title })] },
      { args: { pages: new Map([[silent, answer]]) } },
    );
  assert.deepEqual(withPage(null).report.dropped, { gone: 1 });
  assert.equal(
    withPage({ ...page, path: "/entra/identity/users/new-place" }).added[0]
      .target.path,
    "/entra/identity/users/new-place",
  );
  assert.deepEqual(withPage(new Error("HTTP 500")).report.dropped, {
    "no-title": 1,
  });
  const kept = withPage(new Error("HTTP 500"), "Title of the sidebar");
  assert.equal(kept.added[0].title, "Title of the sidebar");
  assert.equal(kept.added[0].excerpts, undefined);
});

test("a page that is going to be read keeps its place, so no page is read that the list has no room for", () => {
  const areas = ["users", "groups", "devices", "roles"].map(
    (name) => `/entra/identity/${name}/manage`,
  );
  const learn = [
    ...areas.map((path) => hit(path, { title: "" })),
    hit("/azure/a/known", { title: "Known", texts: ["# Known"] }),
  ];
  const limits = { learn: 2, github: 0 };
  const pageAt = (path) => ({ path, title: "A page", description: "Words." });
  const step = (pages, extra) => {
    const { report, added } = merge(
      { learn },
      { args: { limits, pages: new Map(pages), ...extra } },
    );
    return { unread: report.unread, added: added.map((c) => c.target.path) };
  };
  // the first two are read, and the third only because the second is gone
  assert.deepEqual(step([], { holdUnread: true }).unread, areas.slice(0, 2));
  const second = [
    [areas[0], pageAt(areas[0])],
    [areas[1], null],
  ];
  assert.deepEqual(step(second, { holdUnread: true }), {
    unread: [areas[2]],
    added: [areas[0]],
  });
  assert.deepEqual(
    step([...second, [areas[2], pageAt(areas[2])]], { holdUnread: true }),
    { unread: [], added: [areas[0], areas[2]] },
  );
  // when nobody is going to read them, the pages that the cache knows something about take their places
  assert.deepEqual(step([]), { unread: areas, added: ["/azure/a/known"] });
  // a page that was judged before is not read once more
  assert.deepEqual(
    step([], { holdUnread: true, judged: new Set([`${T0}|${areas[0]}`]) })
      .unread,
    areas.slice(1, 3),
  );
});

test("a page that its address or its title in the sidebar rules out is not read, and leaves its place to the next", () => {
  const reference =
    "/dynamics365/business-central/application/system/enum/system.ai.copilot-capability";
  const moved = "/azure/a/moved";
  const learn = [
    hit(reference, { title: "" }),
    hit("/purview/dlp/faq", { title: "" }),
    hit("/purview/old-labels", { title: "Labels (deprecated)" }),
    hit(moved, { title: "" }),
    hit("/purview/labels", { title: "Labels" }),
    hit("/purview/label-policies", { title: "Label policies" }),
  ];
  const { pools } = candidatesFile();
  const { report } = merge(
    { learn },
    {
      args: {
        pools: { ...pools, movedFrom: new Set([moved]) },
        limits: { learn: 2, github: 0 },
        holdUnread: true,
      },
    },
  );
  // the page that has moved is read: its site leads to the new address
  assert.deepEqual(report.unread, [moved, "/purview/labels"]);
  assert.deepEqual(report.dropped, {
    "reference-stub": 1,
    faq: 1,
    retired: 1,
  });
});

test("a GitHub Docs page keeps the edition it exists in, and is looked at when only the cache names it", () => {
  const known = hit("/en/enterprise-cloud@latest/admin/scim", {
    title: "SCIM - GitHub Docs",
    intro: "Provision users.",
    headings: ["About SCIM", "Set it up"],
  });
  const old = hit("/en/admin/old", {
    title: "Old - GitHub Docs",
    intro: "Old words.",
    headings: [],
    unconfirmed: true,
  });
  const { added, report } = merge({ github: [known, old] });
  assert.deepEqual(report.unread, ["/en/admin/old"]);
  assert.deepEqual(
    added.map((c) => [c.source, c.target.kind, c.target.path]),
    [
      ["P6", "github", "/en/enterprise-cloud@latest/admin/scim"],
      ["P6", "github", "/en/admin/old"],
    ],
  );
  assert.deepEqual(added[0].excerpts, [
    { where: "page description", text: "Provision users." },
    { where: "heading on the page", text: "About SCIM" },
    { where: "heading on the page", text: "Set it up" },
  ]);
  const read = merge(
    { github: [old] },
    {
      args: {
        pages: new Map([
          [
            "/en/admin/old",
            {
              path: "/en/enterprise-cloud@latest/admin/new",
              title: "New - GitHub Docs",
              description: "New words.",
            },
          ],
        ]),
      },
    },
  );
  assert.deepEqual(
    [read.added[0].target.path, read.added[0].title, read.added[0].excerpts],
    [
      "/en/enterprise-cloud@latest/admin/new",
      "New - GitHub Docs",
      [{ where: "page description", text: "New words." }],
    ],
  );
});

test("a skill gets as many pages of a site as the limit says; what was judged is not offered again and frees its place", () => {
  const many = (n) =>
    Array.from({ length: n }, (_, i) =>
      hit(`/azure/a/p${i}`, { title: `P${i}`, texts: ["# P"] }),
    );
  const { report } = merge({ learn: many(60) });
  assert.equal(report.found, SEARCH_LIMITS.first.learn);
  const { added, report: judgedReport } = merge(
    { learn: many(6) },
    {
      args: {
        limits: { learn: 3, github: 0 },
        judged: new Set([`${T0}|/azure/a/p0`, `${T1}|/azure/a/p1`]),
      },
    },
  );
  assert.deepEqual(
    added.map((c) => c.target.path),
    ["/azure/a/p1", "/azure/a/p2", "/azure/a/p3"],
  );
  assert.equal(judgedReport.alreadyJudged, 1);
});

test("--only-new keeps the added pages, and a second search does not call its own finds old", () => {
  const learn = [hit("/azure/a/new", { title: "New", texts: ["# New"] })];
  const { task, report } = merge({ learn }, { args: { onlyNew: true } });
  assert.deepEqual(
    task.candidates.map((c) => c.target.path),
    ["/azure/a/new"],
  );
  assert.deepEqual(report.tasksWithoutCandidates, []);

  const { candidates, pools } = candidatesFile();
  const found = new Map([[T0, { learn, github: [] }]]);
  const once = mergeFound({ candidates, found, pools });
  const twice = mergeFound({ candidates: once.candidates, found, pools });
  assert.equal(twice.report.added, 0);
  assert.equal(twice.report.alreadyCandidates, 1);
  const again = twice.candidates.tasks
    .find((t) => t.key === T0)
    .candidates.find((c) => c.target.path === "/azure/a/new");
  assert.equal(again.alsoFound, undefined);
});

// ---------------------------------------------------------------------------
// the gap round
// ---------------------------------------------------------------------------
const emptyTask = (course) =>
  course.domains.flatMap((d) => d.groups.flatMap((g) => g.tasks))[0];
const bareKeys = (course) =>
  gapCandidates({ code: "X-1", course }).tasks.map((t) => t.key);

test("a gap round starts from the skills of a course that no page covers and that have no pointer to one", () => {
  const { course } = exampleCourse();
  const task = emptyTask(course);
  task.picks = [];
  assert.ok(bareKeys(course).includes(task.key));
  task.overlaps = [{ path: "/x", task: "y" }];
  assert.ok(!bareKeys(course).includes(task.key), "a pointer is an answer");
  delete task.overlaps;
  const page = (cls) => ({
    target: { kind: "docs", path: "/azure/a/page" },
    class: cls,
  });
  task.picks = [page("supporting")];
  assert.ok(bareKeys(course).includes(task.key), "a related page is none");
  task.picks = [page("supporting"), page("core")];
  assert.ok(!bareKeys(course).includes(task.key), "a core page is an answer");
  task.picks = [];

  const base = {
    schemaVersion: 7,
    inputs: { guideHash: "h" },
    exam: { families: ["/azure/a"], products: ["azure"], sections: [] },
  };
  const gaps = {
    tasks: [
      {
        key: task.key,
        candidates: [
          { target: { path: "/azure/a/open" } },
          { target: { path: "/azure/a/decided" } },
        ],
      },
    ],
  };
  const file = gapCandidates({
    code: "X-1",
    course,
    base,
    gaps,
    judged: new Set([`${task.key}|/azure/a/decided`]),
  });
  assert.equal(file.round, "gaps");
  assert.deepEqual(file.exam, base.exam);
  assert.deepEqual(file.inputs, base.inputs);
  const own = file.tasks.find((t) => t.key === task.key);
  assert.equal(own.text, task.text);
  assert.ok(own.group && own.domain);
  assert.deepEqual(own.candidates, [{ target: { path: "/azure/a/open" } }]);
  // a course of the site has no candidates file: its own pages say what the exam is about
  assert.deepEqual(
    gapCandidates({ code: "X-1", course }).exam.families,
    familiesOf(course),
  );
});

test("a skill counts as looked for when the gap round had nothing for it or a judge has seen everything", () => {
  const { course } = exampleCourse();
  const task = emptyTask(course);
  task.picks = [];
  const open = (gaps, judged) =>
    unsearchedGaps({ course, gaps, judged }).some((t) => t.key === task.key);
  const found = {
    tasks: [{ key: task.key, candidates: [{ target: { path: "/a/b" } }] }],
  };
  assert.equal(open(null), true, "no gap round");
  assert.equal(open({ tasks: [] }), true, "not part of it");
  assert.equal(open(found), true, "found, but nobody has judged it");
  const judged = judgedPairs([
    {
      tasks: [{ key: task.key, items: [{ target: { path: "/a/b" } }] }],
    },
    null,
  ]);
  assert.deepEqual([...judged], [`${task.key}|/a/b`]);
  assert.equal(open(found, judged), false);
  assert.equal(
    open({ tasks: [{ key: task.key, candidates: [] }] }),
    false,
    "looked for, and nothing is there",
  );
});
