import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  GITHUB_SEARCH,
  LEARN_SEARCH,
  githubSearch,
  learnSearch,
  remembered,
} from "../../scripts/lib/course-live-search.mjs";

const REAL = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../fixtures/course-search/answers.json"),
    "utf8",
  ),
);
const QUESTION = "Configure a default Audio Conferencing bridge";

const response = ({ status = 200, headers = {}, body = "" }) => ({
  ok: status < 300,
  status,
  headers: new Map(Object.entries(headers)),
  text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  json: async () => body,
});

/**
 * Microsoft Learn's service with its real answers. `special(method, n)` may answer the n-th call of a method in its
 * own way: a body, or { status, headers, body }.
 */
function learnService(special = () => undefined) {
  const asked = [];
  const count = {};
  const fetchImpl = async (url, init) => {
    const { method, params } = JSON.parse(init.body);
    count[method] = (count[method] ?? 0) + 1;
    asked.push({ url, method, params, headers: init.headers });
    const answer = special(method, count[method]) ??
      REAL.learn[method] ?? { status: 202 };
    return response({
      headers: { "mcp-session-id": `session-${count.initialize}` },
      ...(typeof answer === "string" ? { body: answer } : answer),
    });
  };
  return { asked, count, fetchImpl };
}

test("Learn's service is asked in one session, and the pages come back once each with what they say", async () => {
  const service = learnService();
  const search = learnSearch({ fetchImpl: service.fetchImpl });
  const hits = await search.search(QUESTION);
  assert.deepEqual(
    service.asked.map((a) => a.method),
    ["initialize", "notifications/initialized", "tools/list", "tools/call"],
  );
  assert.ok(service.asked.every((a) => a.url === LEARN_SEARCH));
  assert.deepEqual(service.asked[3].params, {
    name: "microsoft_docs_search",
    arguments: { query: QUESTION },
  });
  assert.equal(service.asked[0].headers["mcp-session-id"], undefined);
  assert.equal(service.asked[3].headers["mcp-session-id"], "session-1");
  assert.equal(service.asked[3].headers["mcp-protocol-version"], "2025-06-18");
  assert.deepEqual(
    hits.map((h) => [h.path, h.texts.length]),
    [
      ["/microsoftteams/set-up-audio-conferencing-in-teams", 1],
      [
        "/microsoftteams/manage-the-audio-conferencing-settings-for-my-organization-in-teams",
        1,
      ],
      [
        "/powershell/module/microsoftteams/set-csonlinedialinconferencingbridge",
        2,
      ],
      ["/microsoftteams/settings-policies-reference", 1],
    ],
    "an address without its section and without ?view=",
  );
  assert.equal(hits[0].key, hits[0].path);
  assert.equal(hits[0].title, "Set up Audio Conferencing for Microsoft Teams");
  assert.match(hits[0].texts[0], /^# Set up Audio Conferencing/);

  await search.search("another question");
  assert.equal(service.count.initialize, 1);
  assert.equal(service.count["tools/call"], 2);
});

test("a busy service is asked again after the time it names, and left alone when it stays busy", async () => {
  const waits = [];
  const wait = async (ms) => waits.push(ms);
  const soon = learnService((method, n) =>
    method === "tools/call" && n === 1
      ? { status: 429, headers: { "retry-after": "2" } }
      : undefined,
  );
  const hits = await learnSearch({ fetchImpl: soon.fetchImpl, wait }).search(
    QUESTION,
  );
  assert.equal(hits.length, 4);
  assert.deepEqual(waits, [2000]);

  const never = learnService((method) =>
    method === "tools/call" ? { status: 429 } : undefined,
  );
  await assert.rejects(
    learnSearch({ fetchImpl: never.fetchImpl, wait }).search(QUESTION),
    { message: "HTTP 429", status: 429 },
  );
  assert.equal(never.count["tools/call"], 4);
});

test("a session that ended and a tool that was renamed make the search start over, once", async () => {
  const wait = async () => {};
  for (const refusal of [{ status: 404 }, REAL.learn["unknown tool"]]) {
    const once = learnService((method, n) =>
      method === "tools/call" && n === 1 ? refusal : undefined,
    );
    const hits = await learnSearch({ fetchImpl: once.fetchImpl, wait }).search(
      QUESTION,
    );
    assert.equal(hits.length, 4);
    assert.equal(once.count.initialize, 2, "a new session, a new list");
    assert.equal(
      once.asked.at(-1).headers["mcp-session-id"],
      "session-2",
      "the new session is used",
    );
  }
  const always = learnService((method) =>
    method === "tools/call" ? REAL.learn["unknown tool"] : undefined,
  );
  await assert.rejects(
    learnSearch({ fetchImpl: always.fetchImpl, wait }).search(QUESTION),
    /answered tools\/call with Unknown tool: 'no_such_tool'/,
  );
  assert.equal(always.count["tools/call"], 2);
});

test("an answer that is not a list of pages is an error, in a stream and in plain JSON", async () => {
  const answers = (result) => ({ body: { jsonrpc: "2.0", id: 9, result } });
  const ask = (special) =>
    learnSearch({
      fetchImpl: learnService(special).fetchImpl,
      wait: async () => {},
    }).search(QUESTION);
  await assert.rejects(
    ask((method) =>
      method === "tools/list"
        ? answers({ tools: [{ name: "microsoft_docs_fetch" }] })
        : undefined,
    ),
    /offers no documentation search any more/,
  );
  await assert.rejects(
    ask((method) =>
      method === "tools/call"
        ? answers({ isError: true, content: [{ type: "text", text: "no" }] })
        : undefined,
    ),
    /refused "Configure a default Audio Conferencing bridge": no/,
  );
  await assert.rejects(
    ask((method) =>
      method === "tools/call"
        ? answers({ content: [{ type: "text", text: "{}" }] })
        : undefined,
    ),
    /without a result list/,
  );
  const structured = await ask((method) =>
    method === "tools/call"
      ? answers({
          structuredContent: {
            results: [
              {
                contentUrl: "https://learn.microsoft.com/en-us/a/b",
                title: "B",
              },
              { contentUrl: "https://example.com/a/b", title: "elsewhere" },
              { contentUrl: "not an address", title: "?" },
            ],
          },
        })
      : undefined,
  );
  assert.deepEqual(structured, [
    { key: "/a/b", path: "/a/b", title: "B", texts: [] },
  ]);
});

test("GitHub Docs is asked in both editions; the general address wins, a page only Enterprise Cloud has keeps its own", async () => {
  const asked = [];
  const fetchImpl = async (url) => {
    const { searchParams } = new URL(url);
    asked.push(searchParams);
    assert.ok(url.startsWith(`${GITHUB_SEARCH}?`));
    return response({ body: REAL.github[searchParams.get("version")] });
  };
  const hits = await githubSearch({ fetchImpl, size: 3 }).search(
    "Configure SCIM provisioning",
  );
  assert.deepEqual(asked.map((p) => p.get("version")).sort(), [
    "enterprise-cloud@latest",
    "free-pro-team",
  ]);
  assert.deepEqual(asked[0].getAll("include"), ["intro", "headings"]);
  assert.equal(asked[0].get("size"), "3");
  const inBoth = REAL.github["free-pro-team"].hits.map((h) => h.url);
  assert.ok(inBoth.every((url) => hits.some((h) => h.path === url)));
  const scim = hits.find((h) => h.path.includes("configuring-scim"));
  assert.match(scim.path, /^\/en\/enterprise-cloud@latest\/admin\//);
  assert.equal(
    scim.key,
    scim.path.replace("/enterprise-cloud@latest/", "/"),
    "known by its address without the edition",
  );
  assert.match(scim.title, / - GitHub Docs$/);
  assert.ok(scim.intro.length > 0 && !/[<>]/.test(scim.intro));
  assert.ok(scim.headings.length > 0);

  let calls = 0;
  await assert.rejects(
    githubSearch({
      fetchImpl: async () => {
        calls++;
        return response({ status: 400 });
      },
    }).search("x"),
    { status: 400 },
  );
  assert.ok(calls <= 2, "an answer that says no is not asked again");
  await assert.rejects(
    githubSearch({ fetchImpl: async () => response({ body: {} }) }).search("x"),
    /without a result list/,
  );
});

test("a question is asked once, and one that failed is asked again", async () => {
  let calls = 0;
  const answers = new Map([["known", ["from an earlier run"]]]);
  const search = remembered(
    {
      search: async (query) => {
        calls++;
        if (calls === 1) throw new Error("down");
        return [query];
      },
    },
    answers,
  );
  assert.deepEqual(await search.search("known"), ["from an earlier run"]);
  assert.equal(calls, 0);
  await assert.rejects(search.search("new"), /down/);
  assert.equal(answers.has("new"), false);
  assert.deepEqual(await search.search("new"), ["new"]);
  await search.search("new");
  assert.equal(calls, 2);
});
