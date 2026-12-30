/**
 * The sites' own searches (docs/course-search.md), for the skills that no page of a course covers:
 *
 *   Microsoft Learn   its public search for programs (the Learn MCP server), which compares meaning, not words
 *   GitHub Docs       its search API, for the GitHub exams (GH-*) only
 *
 * They read the text of the pages, so they find a page that says the same thing in other words. They are the second
 * choice because they are somebody else's service: it can be slow, busy or gone, and Microsoft Learn limits how much a
 * program may ask. Whatever they answer is kept in the run folder (`remembered`), so nothing is asked twice.
 * Everything here gets its `fetchImpl` and its clock (`wait`) injected.
 */

import { OTHER_SITES } from "./course-format.mjs";
import { USER_AGENT, githubTitle } from "./course-page.mjs";
import { learnPath } from "./course-scope.mjs";
import { fuseHits, githubKey, plain } from "./course-search.mjs";
import { retryDelayMs } from "./retry.mjs";

export const LEARN_SEARCH = "https://learn.microsoft.com/api/mcp";
export const GITHUB_SEARCH = "https://docs.github.com/api/search/v1";

const TRIES = 4;

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** One request with retries: a busy or failing service is asked again, an answer that says no is an error. */
async function request(url, init, { fetchImpl, wait }) {
  for (let attempt = 1; ; attempt++) {
    let response = null;
    let problem;
    try {
      response = await fetchImpl(url, {
        ...init,
        signal: AbortSignal.timeout(30_000),
      });
      if (response.ok) return response;
      problem = new Error(`HTTP ${response.status}`);
      problem.status = response.status;
      await response.body?.cancel?.();
    } catch (error) {
      problem = error instanceof Error ? error : new Error(String(error));
    }
    const again =
      !response || response.status === 429 || response.status >= 500;
    if (!again || attempt >= TRIES) throw problem;
    await wait(
      retryDelayMs({
        attempt,
        retryAfter: response?.headers?.get?.("retry-after"),
        baseMs: 1_500,
        maxMs: 30_000,
      }),
    );
  }
}

/** The JSON-RPC answer in a plain JSON body or in a stream of server-sent events. */
function rpcAnswer(body) {
  const trimmed = body.trim();
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);
  const data = trimmed
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => JSON.parse(line.slice(5)));
  return data.find((message) => message.result || message.error) ?? null;
}

/**
 * Microsoft Learn's search. The service asks its clients not to rely on fixed names, so the tool and its argument are
 * looked up in the list the service gives (`tools/list`), and once more when a call is refused.
 * `search(query)` returns the pages in the order of the service: [{ key, path, title, texts }].
 */
export function learnSearch({
  fetchImpl = globalThis.fetch,
  wait = sleep,
  endpoint = LEARN_SEARCH,
} = {}) {
  let id = 0;
  let session = null; // the promise of an opened session: shared by the lanes

  const post = async (body, headers = {}) => {
    const response = await request(
      endpoint,
      {
        method: "POST",
        headers: {
          accept: "application/json, text/event-stream",
          "content-type": "application/json",
          "user-agent": USER_AGENT,
          ...headers,
        },
        body: JSON.stringify({ jsonrpc: "2.0", ...body }),
      },
      { fetchImpl, wait },
    );
    return { response, text: await response.text() };
  };
  const call = async (method, params, headers) => {
    const { response, text } = await post(
      { id: ++id, method, params },
      headers,
    );
    const answer = rpcAnswer(text);
    if (!answer?.result)
      throw Object.assign(
        new Error(
          `Microsoft Learn's search answered ${method} with ${answer?.error?.message ?? "something unexpected"}`,
        ),
        { refused: true },
      );
    return { response, result: answer.result };
  };

  const open = async () => {
    const { response, result } = await call("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "course-search", version: "1.0" },
    });
    const sessionId = response.headers.get("mcp-session-id");
    const headers = {
      ...(sessionId ? { "mcp-session-id": sessionId } : {}),
      ...(result.protocolVersion
        ? { "mcp-protocol-version": result.protocolVersion }
        : {}),
    };
    await post({ method: "notifications/initialized" }, headers);
    const listed = await call("tools/list", {}, headers);
    const tools = (listed.result.tools ?? []).filter(
      (tool) =>
        /search/i.test(tool.name) &&
        !/code/i.test(tool.name) &&
        tool.inputSchema?.properties?.query,
    );
    const tool = tools.find((t) => /docs/i.test(t.name)) ?? tools[0];
    if (!tool)
      throw new Error(
        "Microsoft Learn's search service offers no documentation search any more: look at https://learn.microsoft.com/training/support/mcp",
      );
    return { headers, tool: tool.name };
  };

  const ask = async (query) => {
    session ??= open();
    const { headers, tool } = await session;
    const { result } = await call(
      "tools/call",
      { name: tool, arguments: { query } },
      headers,
    );
    if (result.isError)
      throw new Error(
        `Microsoft Learn's search refused "${query}": ${result.content?.[0]?.text ?? ""}`,
      );
    const results =
      result.structuredContent?.results ??
      JSON.parse(result.content?.find((c) => c.type === "text")?.text ?? "{}")
        .results;
    if (!Array.isArray(results))
      throw new Error(
        "Microsoft Learn's search answered without a result list",
      );
    return results;
  };

  return {
    async search(query) {
      let results;
      try {
        results = await ask(query);
      } catch (error) {
        // a session that ended or a tool that was renamed: start over once
        if (!error.refused && ![400, 404].includes(error.status)) throw error;
        session = null;
        results = await ask(query);
      }
      const hits = new Map();
      for (const { contentUrl, title, content } of results) {
        let url;
        try {
          url = new URL(contentUrl);
        } catch {
          continue;
        }
        const path = learnPath(url.href);
        if (url.hostname !== "learn.microsoft.com" || !path) continue;
        const hit = hits.get(path) ?? {
          key: path,
          path,
          title: String(title ?? "").trim(),
          texts: [],
        };
        if (content) hit.texts.push(content);
        hits.set(path, hit);
      }
      return [...hits.values()];
    },
  };
}

/**
 * GitHub Docs' search. Every page of the Enterprise Cloud edition is there besides the pages of the general one, so
 * both editions are asked: a page that both have is the general one, a page only Enterprise Cloud has keeps its
 * address. `search(query)` returns [{ key, path, title, intro, headings }].
 */
export function githubSearch({
  fetchImpl = globalThis.fetch,
  wait = sleep,
  endpoint = GITHUB_SEARCH,
  size = 20,
} = {}) {
  const edition = async (query, version) => {
    const response = await request(
      `${endpoint}?${new URLSearchParams([
        ["query", query],
        ["version", version],
        ["language", "en"],
        ["size", String(size)],
        ["client_name", "course-search"],
        ["include", "intro"],
        ["include", "headings"],
      ])}`,
      { headers: { accept: "application/json", "user-agent": USER_AGENT } },
      { fetchImpl, wait },
    );
    const { hits } = await response.json();
    if (!Array.isArray(hits))
      throw new Error("GitHub Docs' search answered without a result list");
    return hits;
  };
  return {
    async search(query) {
      const lists = await Promise.all([
        edition(query, "free-pro-team"),
        edition(query, "enterprise-cloud@latest"),
      ]);
      return fuseHits(
        lists.map((hits) =>
          hits
            .filter((h) => OTHER_SITES.github.path.test(h.url ?? ""))
            .map((h) => ({
              key: githubKey(h.url),
              path: h.url,
              title: githubTitle(plain(h.title)),
              intro: plain(h.intro),
              headings: String(h.headings ?? "")
                .split("\n")
                .map(plain)
                .filter(Boolean),
            })),
        ),
      );
    },
  };
}

/** A search that keeps its answers in `answers` (a Map, savedAnswers of course-run.mjs) and asks a question once. */
export const remembered = (client, answers) => ({
  async search(query) {
    if (!answers.has(query)) answers.set(query, await client.search(query));
    return answers.get(query);
  },
});
