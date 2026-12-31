// The search step's command line (scripts/course-search.mjs), on the invented corner of Learn of
// helpers/example-candidates.mjs. Offline: the two search services and the pages are answered here.
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { loadPools } from "../../scripts/course-candidates.mjs";
import { main } from "../../scripts/course-search.mjs";
import {
  GITHUB_SEARCH,
  LEARN_SEARCH,
} from "../../scripts/lib/course-live-search.mjs";
import { buildProposalBatches } from "../../scripts/lib/course-propose.mjs";
import {
  EXAM,
  TASKS,
  candidatesFile,
  worldPools,
} from "./helpers/example-judging.mjs";

const T0 = "networking/configure/t0";
const T1 = "networking/configure/t1";
const USERS = "/entra/identity/users/manage"; // in the address list, but the cache has no text for it

const temps = [];
after(() =>
  temps.forEach((dir) => rmSync(dir, { recursive: true, force: true })),
);
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
function write(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2));
}

/** A hub that knows the exam, and a run folder with the shortlist of the generator. */
function world({ code = EXAM.code } = {}) {
  const base = mkdtempSync(join(tmpdir(), "course-search-"));
  temps.push(base);
  const root = join(base, "hub");
  const run = join(base, "run");
  write(join(root, "src", "data_files", "learn-exams.json"), {
    studyGuides: [{ code, name: EXAM.name, hash: "guide-hash", lines: ["x"] }],
  });
  write(join(run, "candidates", `${code}.candidates.json`), {
    ...candidatesFile().candidates,
    code,
  });
  return {
    code,
    root,
    run,
    tmp: join(base, "tmp"),
    merged: join(run, "candidates", `${code}.merged.json`),
    gaps: join(run, "candidates", `${code}.gaps.json`),
  };
}

/**
 * Both sites. `pages` are the pages of Learn that can be read: a text (Markdown), or a status; a page that is not
 * named does not exist. `hits(query)` are the pages Learn's search finds, `github` those of GitHub Docs.
 */
function sites({ pages = {}, hits = () => [], github = [] } = {}) {
  const asked = { learn: [], github: [], read: [] };
  const answer = (body, status = 200) => ({
    ok: status < 300,
    status,
    headers: new Map(),
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    json: async () => body,
  });
  const fetchImpl = async (url, init) => {
    if (url === LEARN_SEARCH) {
      const { id, method, params } = JSON.parse(init.body);
      if (method === "tools/list")
        return answer({
          jsonrpc: "2.0",
          id,
          result: {
            tools: [
              {
                name: "microsoft_docs_search",
                inputSchema: { properties: { query: {} } },
              },
            ],
          },
        });
      if (method !== "tools/call")
        return answer({ jsonrpc: "2.0", id, result: {} });
      const { query } = params.arguments;
      asked.learn.push(query);
      const found = hits(query);
      if (found instanceof Error) return answer("", found.status);
      return answer({
        jsonrpc: "2.0",
        id,
        result: {
          structuredContent: {
            results: found.map(([path, title, content]) => ({
              title,
              content,
              contentUrl: `https://learn.microsoft.com/en-us${path}`,
            })),
          },
        },
      });
    }
    if (url.startsWith(GITHUB_SEARCH)) {
      asked.github.push(new URL(url).searchParams.get("query"));
      return answer({ hits: github });
    }
    const path = new URL(url).pathname.replace(/^\/en-us/, "");
    asked.read.push(path);
    const page = pages[path] ?? 404;
    return typeof page === "number" ? answer("", page) : answer(page);
  };
  return { asked, fetchImpl };
}
const MANAGE_USERS = `---
title: Manage users | Microsoft Learn
description: Add, change and delete the users of a tenant.
---
# Manage users

You can manage external users in the same place as the members of your organization.
`;

async function run(argv, w, { fetchImpl, ...extra } = {}) {
  const out = [];
  const err = [];
  const { world: learn, pools } = worldPools();
  const code = await main([w.code, "--run-dir", w.run, ...argv], {
    root: w.root,
    tmp: w.tmp,
    env: {},
    log: (m) => out.push(String(m)),
    error: (m) => err.push(String(m)),
    wait: async () => {},
    fetchImpl:
      fetchImpl ??
      (async (url) => {
        throw new Error(`nothing may be asked here: ${url}`);
      }),
    loadPoolsImpl: async () => ({
      pools,
      docs: { docs: learn.docs, docPaths: learn.docPaths, docsToc: null },
    }),
    ...extra,
  });
  return { code, out: out.join("\n"), err: err.join("\n") };
}
const taskOf = (file, key) => readJson(file).tasks.find((t) => t.key === key);
const pathsOf = (task) => task.candidates.map((c) => c.target.path);

// ---------------------------------------------------------------------------
// the first round
// ---------------------------------------------------------------------------
test("the first round searches the cache only, and reads the pages that the cache has no text for", async () => {
  const w = world();
  const { asked, fetchImpl } = sites({ pages: { [USERS]: MANAGE_USERS } });
  const first = await run([], w, { fetchImpl });
  assert.equal(first.code, 0, first.err);
  assert.deepEqual(asked.learn, [], "no search of the site");
  assert.ok(asked.read.includes(USERS));

  const before = taskOf(
    join(w.run, "candidates", `${w.code}.candidates.json`),
    T1,
  );
  const task = taskOf(w.merged, T1);
  assert.deepEqual(
    pathsOf(task).slice(0, before.candidates.length),
    pathsOf(before),
    "what was on the shortlist stays, in its order",
  );
  const added = task.candidates.find((c) => c.target.path === USERS);
  assert.equal(added.source, "P4");
  assert.equal(added.title, "Manage users");
  assert.ok(
    added.excerpts.some((e) => /manage external users/.test(e.text)),
    "the judge gets what the page says about the skill",
  );
  assert.match(first.out, /^Adding to .*NET-100\.candidates\.json$/m);
  assert.match(first.out, /^NET-100: searched the cache for 2 skills\.$/m);
  assert.match(first.out, new RegExp(`^Wrote .*NET-100\\.merged\\.json$`, "m"));

  // a second run asks nothing that was answered, and changes nothing
  const kept = readFileSync(w.merged, "utf8");
  const again = sites();
  const second = await run([], w, { fetchImpl: again.fetchImpl });
  assert.equal(second.code, 0, second.err);
  assert.deepEqual(again.asked.read, []);
  assert.match(second.out, /^Adding to .*NET-100\.merged\.json$/m);
  assert.deepEqual(
    readJson(w.merged).tasks.map(pathsOf),
    JSON.parse(kept).tasks.map(pathsOf),
  );
});

test("a page that is gone makes room for the next one, which is read as well", async () => {
  const w = world();
  const { asked, fetchImpl } = sites({
    pages: {
      "/entra/id-governance/entitlement-management-overview":
        "---\ntitle: Entitlement management\n---\nGive external users access.\n",
    },
  });
  const result = await run(["--limit", "1"], w, { fetchImpl });
  assert.equal(result.code, 0, result.err);
  const all = readJson(w.merged).tasks.flatMap(pathsOf);
  assert.ok(!all.includes(USERS), "Learn has no such page (any more)");
  assert.ok(new Set(asked.read).size === asked.read.length, "each read once");
});

test("the list of Learn's courses is not asked for, because the search has no use for it", async () => {
  const w = world();
  const learnsync = join(dirname(w.run), "learnsync");
  const { world: learn } = worldPools();
  write(join(learnsync, "data", "learn-catalog.json"), learn.catalog);
  write(join(learnsync, "data", "learn-content.json"), { learningPaths: [] });
  const result = await run(["--offline"], w, {
    loadPoolsImpl: loadPools,
    env: { LEARNSYNC_DIR: learnsync },
  });
  assert.equal(
    result.code,
    0,
    `${result.err}: nothing is asked with --offline`,
  );
  assert.ok(existsSync(w.merged));
});

test("--offline asks nothing and says for how many pages a judge has little to go by", async () => {
  const w = world();
  const result = await run(["--offline"], w);
  assert.equal(result.code, 0, result.err);
  assert.match(
    result.out,
    /\d+ pages? that the cache has no text for (was|were) not read \(--offline\)/,
  );
  assert.ok(existsSync(w.merged));
});

test("a site that is busy: the file is written with what is known, and the next run asks only for the rest", async () => {
  const w = world();
  const busy = sites({ pages: { [USERS]: 429 } });
  const first = await run([], w, { fetchImpl: busy.fetchImpl });
  assert.equal(first.code, 1);
  assert.match(first.err, /could not be read, so a judge has little to go by/);
  assert.match(
    first.err,
    /^Run it again later: only what is missing is asked again\.$/m,
  );
  assert.ok(existsSync(w.merged));
  const open = sites({ pages: { [USERS]: MANAGE_USERS } });
  const second = await run([], w, { fetchImpl: open.fetchImpl });
  assert.equal(second.code, 0, second.err);
  assert.ok(open.asked.read.includes(USERS));
  assert.ok(pathsOf(taskOf(w.merged, T1)).includes(USERS));
});

test("the search phrases of a model are searched for as well, and a wrong answer is used as far as it goes", async () => {
  const w = world();
  const [batch] = buildProposalBatches({
    tasks: TASKS.map((text, i) => ({
      key: `networking/configure/t${i}`,
      text,
      domain: "Networking",
      group: "Configure virtual networks",
    })),
    exam: EXAM,
  });
  const prefix = join(w.run, "propose", `${w.code}.01-configure`);
  write(`${prefix}.propose-batch.json`, batch);
  write(`${prefix}.proposals.json`, {
    schemaVersion: 1,
    kind: "proposals",
    batchId: batch.batchId,
    tasks: [
      { task: T1, pages: [], searches: ["next hop of a route"] },
      { task: "unknown", pages: [], searches: ["x"] },
    ],
  });
  const result = await run(["--offline"], w);
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /warning: .*proposals\.json is not valid/);
  assert.match(result.out, /for 2 skills \(1 with search phrases of a model\)/);
  assert.ok(
    pathsOf(taskOf(w.merged, T1)).includes(
      "/azure/network-watcher/next-hop-overview",
    ),
    "found by the phrase, not by the words of the skill",
  );
});

test("--print shows the pages for a person to choose from and writes no shortlist", async () => {
  const w = world();
  const { fetchImpl } = sites({ pages: { [USERS]: MANAGE_USERS } });
  const result = await run(["--print", "--only-new"], w, { fetchImpl });
  assert.equal(result.code, 0, result.err);
  assert.match(
    result.out,
    /^Manage external users {2}\(Networking > Configure virtual networks\)$/m,
  );
  assert.match(
    result.out,
    /^ {2}Manage users {2}\/entra\/identity\/users\/manage$/m,
  );
  assert.match(result.out, /^ {6}(Add, change|You can manage external users)/m);
  assert.equal(existsSync(w.merged), false);
});

// ---------------------------------------------------------------------------
// the gap round
// ---------------------------------------------------------------------------
/** A course of the run with a page for the first skill and none for the second. */
function courseOf(w, { picks = [], rejected = [] } = {}) {
  const task = (key, text, own) => ({ key, text, picks: own });
  return {
    schemaVersion: 1,
    code: w.code,
    name: EXAM.name,
    inputs: { guideHash: "guide-hash" },
    rejected,
    domains: [
      {
        title: "Networking",
        groups: [
          {
            title: "Configure virtual networks",
            tasks: [
              task(T0, TASKS[0], [
                {
                  target: {
                    kind: "docs",
                    path: "/azure/virtual-network/manage-route-table",
                  },
                  title: "Create, change, or delete a route table",
                  tier: "core",
                },
              ]),
              task(T1, TASKS[1], picks),
            ],
          },
        ],
      },
    ],
  };
}

test("the gap round looks only for the skills that no page covers, and asks the site's own search too", async () => {
  const w = world();
  const decided = "/entra/id-governance/entitlement-management-external-users";
  write(
    join(w.run, "build", `${w.code}.json`),
    courseOf(w, { rejected: [{ taskKey: T1, path: decided }] }),
  );
  const { asked, fetchImpl } = sites({
    pages: { [USERS]: MANAGE_USERS },
    hits: () => [
      [
        "/entra/external-id/b2b-quickstart-add-guest-users-portal",
        "Add guest users",
        "# Add guest users\nInvite guest users to your directory by email.",
      ],
      [decided, "Onboard external users", "# Onboard"],
      ["/azure/virtual-network/manage-route-table", "Route table", "# Route"],
    ],
  });
  const result = await run(["--gaps"], w, { fetchImpl });
  assert.equal(result.code, 0, result.err);
  assert.ok(asked.learn.length >= 2);
  assert.ok(asked.learn.every((q) => q.includes(TASKS[1])));
  assert.deepEqual(asked.github, [], "GitHub Docs is for GitHub exams");
  const gaps = readJson(w.gaps);
  assert.equal(gaps.round, "gaps");
  assert.deepEqual(
    gaps.tasks.map((t) => t.key),
    [T1],
  );
  const paths = pathsOf(gaps.tasks[0]);
  assert.ok(
    paths.includes("/entra/external-id/b2b-quickstart-add-guest-users-portal"),
    "a page that the cache has never heard of",
  );
  assert.ok(!paths.includes(decided), "the maintainer has decided about it");
  assert.match(
    result.out,
    /searched the cache and asked the sites \d+ questions for 1 skills that no page covers/,
  );
  assert.match(result.out, /1 left out because they were judged before/);
  assert.equal(existsSync(w.merged), false, "the shortlist stays as it was");

  // for a person: where a page already is in the course
  const print = await run(["--gaps", "--print"], w, { fetchImpl });
  assert.match(
    print.out,
    /manage-route-table {2}\[already under "Configure user-defined routes"\]/,
  );
});

test("a question that gets no answer is counted, and asked again by the next run only", async () => {
  const w = world();
  write(join(w.run, "build", `${w.code}.json`), courseOf(w));
  const pages = { [USERS]: MANAGE_USERS };
  let down = true;
  const service = sites({
    pages,
    hits: (query) =>
      down && query !== TASKS[1]
        ? Object.assign(new Error("down"), { status: 500 })
        : [[USERS, "Manage users", "# Manage users"]],
  });
  const first = await run(["--gaps"], w, { fetchImpl: service.fetchImpl });
  assert.equal(first.code, 1);
  assert.match(
    first.err,
    /\d of \d questions got no answer, so pages may be missing\. The first: ".*Manage external users" \(/,
  );
  assert.ok(existsSync(w.gaps));
  down = false;
  service.asked.learn.length = 0;
  const second = await run(["--gaps"], w, { fetchImpl: service.fetchImpl });
  assert.equal(second.code, 0, second.err);
  assert.ok(service.asked.learn.length > 0);
  assert.ok(!service.asked.learn.includes(TASKS[1]), "this one was answered");
});

test("a GitHub exam is searched for in GitHub Docs as well", async () => {
  const w = world({ code: "GH-200" });
  write(join(w.run, "build", "GH-200.json"), courseOf(w));
  const { asked, fetchImpl } = sites({ pages: { [USERS]: MANAGE_USERS } });
  const result = await run(["--gaps"], w, { fetchImpl });
  assert.ok(asked.github.includes(TASKS[1]), result.err);
});

test("a course that has a page for every skill has no gap to fill; one given with --course is looked at instead", async () => {
  const w = world();
  const full = courseOf(w, {
    picks: [{ target: { kind: "docs", path: USERS }, tier: "core" }],
  });
  write(join(w.root, "src", "data_files", "courses", `${w.code}.json`), full);
  const site = await run(["--gaps", "--run-dir", ""], w);
  assert.equal(site.code, 0, site.err);
  assert.match(
    site.out,
    /^NET-100: every skill has a page\. There is no gap to fill\.$/,
  );
  const other = join(w.run, "other.json");
  write(other, courseOf(w));
  const given = await run(["--gaps", "--course", other, "--offline"], w);
  assert.equal(given.code, 0, given.err);
  assert.deepEqual(
    readJson(w.gaps).tasks.map((t) => t.key),
    [T1],
  );
  write(other, { ...courseOf(w), code: "NET-200" });
  const wrong = await run(["--gaps", "--course", other], w);
  assert.equal(wrong.code, 2);
  assert.match(wrong.err, /the course file is for NET-200, not NET-100/);
});

// ---------------------------------------------------------------------------
// usage
// ---------------------------------------------------------------------------
test("the command line refuses what it does not understand, and says what is missing", async () => {
  const w = world();
  for (const [argv, message] of [
    [["--bogus"], /Unknown option --bogus/],
    [["--limit"], /--limit needs a value/],
    [["--limit", "0"], /a limit must be a whole number of at least 1/],
    [["AZ-104"], /Only one exam code can be given/],
    [
      ["--course", "x.json"],
      /--course is the course of a gap round: add --gaps/,
    ],
    [
      ["--gaps", "--candidates", "x.json"],
      /--gaps takes its skills from a course/,
    ],
  ]) {
    const { code, err } = await run(argv, w);
    assert.equal(code, 2, argv.join(" "));
    assert.match(err, message);
    assert.match(err, /Usage: node scripts\/course-search\.mjs/);
  }
  const none = await run(["--candidates", join(w.run, "none.json")], w);
  assert.equal(none.code, 2);
  assert.match(none.err, /the candidates file not found/);
  const other = join(w.run, "other.json");
  write(other, { ...candidatesFile().candidates, code: "NET-200" });
  const wrong = await run(["--candidates", other], w);
  assert.equal(wrong.code, 2);
  assert.match(wrong.err, /is for NET-200, not NET-100/);
  const down = await run([], w, {
    loadPoolsImpl: async () => {
      throw new Error("no learnsync data");
    },
  });
  assert.equal(down.code, 2);
  assert.match(down.err, /Cannot load the inputs: no learnsync data/);
});
