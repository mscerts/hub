import assert from "node:assert/strict";
import test from "node:test";
import { buildCacheSearch } from "../../scripts/lib/course-cache-search.mjs";

const page = (path, title, description = "") => [
  path,
  { path, title, description },
];
const pools = {
  docMeta: new Map([
    page(
      "/microsoftteams/set-up-audio-conferencing",
      "Set up Audio Conferencing",
      "Get phone numbers and a conferencing bridge.",
    ),
    page("/azure/bridge/overview", "What is a bridge?", "About bridges."),
    page("/azure/routing/overview", "Routing", "About routes."),
    page("/cli/azure/conferencing", "az conferencing bridge"),
    page("/partner-center/conferencing", "Conferencing bridge for partners"),
  ]),
  modules: new Map([
    [
      "/training/modules/teams-meetings",
      {
        path: "/training/modules/teams-meetings",
        title: "Manage meetings in Teams",
        units: ["Introduction", "Plan audio conferencing", "Summary"],
      },
    ],
  ]),
};
const paths = (hits) => hits.map((h) => h.path);

test("every page that shares a word with the skill is ranked, the best one first", () => {
  const { learn } = buildCacheSearch({ pools });
  const hits = learn.search({
    text: "Configure a default Audio Conferencing bridge",
  });
  assert.equal(hits[0].path, "/microsoftteams/set-up-audio-conferencing");
  assert.equal(hits[0].title, "Set up Audio Conferencing");
  assert.ok(
    paths(hits).includes("/azure/bridge/overview"),
    "one shared word is enough: the judge decides, not the search",
  );
  assert.ok(
    paths(hits).includes("/training/modules/teams-meetings"),
    "a module is found by the titles of its units",
  );
  assert.ok(!paths(hits).includes("/azure/routing/overview"));
  assert.ok(
    !paths(hits).some((p) => /^\/(cli|partner-center)\//.test(p)),
    "command references and partner pages stay out",
  );
  assert.deepEqual(learn.search({ text: "xylophone" }), []);
});

test("a page without a title is found by its address, its sidebar group and the title the sidebar gives it", () => {
  const docPaths = new Set([
    "/microsoftteams/set-up-audio-conferencing",
    "/microsoftteams/change-the-toll-free-numbers",
    "/microsoftteams/pstn-pins",
    "/microsoftteams/xyz-1",
  ]);
  const docsToc = {
    tocs: [
      {
        path: "/microsoftteams",
        groups: [
          {
            title: ["Meetings", "Audio Conferencing"],
            landing: "/microsoftteams/xyz-1",
            pages: ["/microsoftteams/pstn-pins"],
          },
        ],
      },
    ],
  };
  const { learn } = buildCacheSearch({ pools, docPaths, docsToc });
  const byAddress = learn.search({ text: "Change toll-free numbers" });
  assert.deepEqual(
    [byAddress[0].path, byAddress[0].title],
    ["/microsoftteams/change-the-toll-free-numbers", ""],
  );
  const byGroup = paths(learn.search({ text: "Manage Audio Conferencing" }));
  assert.ok(byGroup.includes("/microsoftteams/pstn-pins"));
  assert.ok(byGroup.includes("/microsoftteams/xyz-1"), "the landing page too");
  assert.equal(
    byGroup.filter((p) => p === "/microsoftteams/set-up-audio-conferencing")
      .length,
    1,
    "a page with a title stands there once",
  );

  const titled = buildCacheSearch({
    pools,
    docPaths,
    docsToc: {
      ...docsToc,
      titles: { "/microsoftteams/xyz-1": "Reset the PIN of an organizer" },
    },
  });
  const [first] = titled.learn.search({ text: "Reset organizer PIN" });
  assert.deepEqual(
    [first.path, first.title],
    ["/microsoftteams/xyz-1", "Reset the PIN of an organizer"],
  );
});

test("the skill group decides between pages that fit the skill equally well", () => {
  const both = {
    docMeta: new Map([
      page("/azure/monitor/alerts", "Create alerts", "Metrics."),
      page("/purview/dlp/alerts", "Create alerts", "Data loss prevention."),
    ]),
    modules: new Map(),
  };
  const { learn } = buildCacheSearch({ pools: both });
  const first = (context) =>
    learn.search({ text: "Create alerts", context })[0];
  assert.equal(
    first("Implement data loss prevention").path,
    "/purview/dlp/alerts",
  );
  assert.equal(
    first("Interpret metrics in Azure Monitor").path,
    "/azure/monitor/alerts",
  );
});

test("a GitHub Docs page stands at the address of the edition that has it", () => {
  const row = (path, title, versions) => ({
    title,
    url: `https://docs.github.com${path}`,
    description: "Runners.",
    ...(versions ? { versions } : {}),
  });
  const { learn, github } = buildCacheSearch({
    pools,
    docs: [
      row("/", "GitHub Docs runners"),
      row("/actions/runners", "Self-hosted runners", ["fpt", "ghec", "ghes"]),
      row("/admin/runners", "Enterprise runners", ["ghec"]),
      row("/admin/server-runners", "Server runners", ["ghes"]),
      row("/actions/old-row", "Runners without editions"),
      {
        title: "Runners on Learn",
        url: "https://learn.microsoft.com/x/runners",
      },
    ],
  });
  const hits = new Map(
    github.search({ text: "runners" }).map((h) => [h.path, h]),
  );
  assert.deepEqual([...hits.keys()].sort(), [
    "/en/actions/old-row",
    "/en/actions/runners",
    "/en/enterprise-cloud@latest/admin/runners",
  ]);
  const cloud = hits.get("/en/enterprise-cloud@latest/admin/runners");
  assert.equal(cloud.key, "/en/admin/runners");
  assert.equal(cloud.title, "Enterprise runners - GitHub Docs");
  assert.equal(cloud.intro, "Runners.");
  assert.equal(cloud.unconfirmed, undefined);
  assert.equal(
    hits.get("/en/actions/old-row").unconfirmed,
    true,
    "a row that does not name the editions has to be looked at",
  );
  assert.deepEqual(learn.search({ text: "runners" }), []);
});
