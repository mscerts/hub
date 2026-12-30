import assert from "node:assert/strict";
import test from "node:test";
import {
  USER_AGENT,
  pageText,
  parseLearnPage,
  readPage,
  readPages,
} from "../../scripts/lib/course-page.mjs";

const LEARN = `---
title: "Pipeline runs - Data Factory | Microsoft Learn"
description: 'How a pipeline''s runs start & stop.'
canonicalUrl: https://learn.microsoft.com/en-us/fabric/data-factory/pipeline-runs
---

# Pipeline runs

Use the [monitoring hub](/fabric/admin/monitoring-hub) to **watch** a run.
Set \`jobs.<job_id>.needs\` first.
`;

/** A site: the answers by address, and what was asked. An answer is a text, an object (JSON), a status or a list. */
function site(answers) {
  const asked = [];
  const fetchImpl = async (url, init) => {
    asked.push({ url, headers: init.headers });
    let answer = answers[url];
    if (Array.isArray(answer)) answer = answer.shift();
    if (answer === undefined) answer = 404;
    const { status, headers } =
      typeof answer === "number"
        ? { status: answer }
        : (answer.busy ?? { status: 200 });
    return {
      ok: status === 200,
      status,
      headers: new Map(Object.entries(headers ?? {})),
      text: async () => answer,
      json: async () => answer,
    };
  };
  return { asked, fetchImpl };
}
const learn = (path) =>
  `https://learn.microsoft.com/en-us${path}?accept=text/markdown`;
const github = (what, path) =>
  `https://docs.github.com/api/article/${what}?${new URLSearchParams({ pathname: path })}`;

test("the front matter of a Learn page gives its title, description and address", () => {
  assert.deepEqual(parseLearnPage(LEARN, "/asked"), {
    path: "/fabric/data-factory/pipeline-runs",
    title: "Pipeline runs - Data Factory",
    description: "How a pipeline's runs start & stop.",
  });
  // line ends of Windows, a plain value and no canonical address
  assert.deepEqual(
    parseLearnPage("---\r\ntitle: Kusto\r\n---\r\ntext", "/kusto/query"),
    { path: "/kusto/query", title: "Kusto", description: "" },
  );
  assert.equal(parseLearnPage("---\ndescription: x\n---\n", "/a"), null);
  assert.equal(parseLearnPage("<html></html>", "/a"), null);
});

test("the text of a page has its words, without markup, addresses and tags", () => {
  assert.equal(
    pageText(
      "---\ntitle: x\n---\n# Runs\n\n![A chart](a.png) See [the **hub**](/x) &amp; it&#39;s <br/>done.",
    ),
    "# Runs See the hub & it's done.",
  );
  // what looks like a tag inside code is text
  assert.equal(
    pageText("Use `jobs.<job_id>.needs` or\n```yaml\nif: <x>\n```"),
    "Use jobs.<job_id>.needs or yaml if: <x>",
  );
});

test("the units of a module are read by their names, without the minutes that Learn leaves open", () => {
  assert.equal(
    pageText(
      "- [Introduction](1-introduction)min\r\n- [Write correlated subqueries](2-write)min\n\nIn 5 [steps](/x)minimum",
    ),
    "- Introduction - Write correlated subqueries In 5 stepsminimum",
  );
});

test("a page of Learn is read as Markdown, a module at its address with a slash", async () => {
  const { asked, fetchImpl } = site({
    [learn("/fabric/data-factory/pipeline-runs")]: LEARN,
    [learn("/training/modules/git-basics/")]:
      "---\ntitle: Git basics - Training\n---\nCommit.",
  });
  const page = await readPage("/fabric/data-factory/pipeline-runs", {
    fetchImpl,
  });
  assert.equal(page.title, "Pipeline runs - Data Factory");
  assert.equal(page.text, undefined);
  assert.deepEqual(asked[0].headers, {
    accept: "text/markdown",
    "user-agent": USER_AGENT,
  });
  const withText = await readPage("/fabric/data-factory/pipeline-runs", {
    fetchImpl,
    text: true,
  });
  assert.match(
    withText.text,
    /^How a pipeline's runs start & stop\. # Pipeline/,
  );
  assert.match(withText.text, /Set jobs\.<job_id>\.needs first\.$/);
  assert.equal(
    (await readPage("/training/modules/git-basics", { fetchImpl })).title,
    "Git basics - Training",
  );
  assert.equal(await readPage("/gone", { fetchImpl }), null);
});

test("a GitHub Docs page is read from its API, at the address it has today", async () => {
  const path = "/en/actions/runs";
  const { fetchImpl, asked } = site({
    [github("meta", path)]: {
      title: "Workflow runs",
      intro: "Runs &amp; <em>jobs</em>.",
      breadcrumbs: [
        { href: "/en/actions" },
        { href: "/en/actions/get-started/runs" },
      ],
    },
    [github("body", path)]: "# Workflow runs\n\nA run has jobs.",
  });
  assert.deepEqual(await readPage(path, { fetchImpl }), {
    path: "/en/actions/get-started/runs",
    title: "Workflow runs - GitHub Docs",
    description: "Runs & jobs.",
  });
  assert.equal(asked.length, 1);
  assert.equal(
    (await readPage(path, { fetchImpl, text: true })).text,
    "Runs & jobs. # Workflow runs A run has jobs.",
  );
  assert.equal(await readPage("/en/gone", { fetchImpl }), null);
});

test("pages are read one after the other, each once, with a pause between them", async () => {
  const waits = [];
  const { asked, fetchImpl } = site({
    [learn("/a")]: "---\ntitle: A\n---\n",
    [learn("/b")]: "---\ntitle: B\n---\n",
  });
  const pages = await readPages(["/a", "/b", "/a", "/gone"], {
    fetchImpl,
    pauseMs: 250,
    wait: async (ms) => waits.push(ms),
  });
  assert.equal(pages.get("/a").title, "A");
  assert.equal(pages.get("/b").title, "B");
  assert.equal(pages.get("/gone"), null);
  assert.equal(asked.length, 3);
  assert.deepEqual(waits, [250, 250]);
});

test("a site that is busy is asked again after the time it names", async () => {
  const waits = [];
  const busy = (seconds) => ({
    busy: {
      status: 429,
      headers: seconds ? { "retry-after": String(seconds) } : {},
    },
  });
  const { fetchImpl, asked } = site({
    [learn("/a")]: [busy(7), busy(), busy(900), "---\ntitle: A\n---\n"],
    [learn("/b")]: 500,
    [learn("/c")]: 403,
  });
  const options = {
    fetchImpl,
    pauseMs: 0,
    wait: async (ms) => waits.push(ms),
  };
  assert.equal((await readPages(["/a"], options)).get("/a").title, "A");
  // the time it names, else a longer pause every time, and never more than a minute
  assert.deepEqual(waits, [7000, 4000, 60000]);
  // it gives up after three more tries, and does not try again when it is refused for another reason
  const failed = await readPages(["/b", "/c"], options);
  assert.equal(failed.get("/b").message, "HTTP 500");
  assert.equal(failed.get("/c").message, "HTTP 403");
  assert.equal(asked.filter((a) => a.url === learn("/b")).length, 4);
  assert.equal(asked.filter((a) => a.url === learn("/c")).length, 1);
});

test("a site that stays busy is left alone, the other one is still read", async () => {
  const { fetchImpl, asked } = site({
    [learn("/a")]: 429,
    [learn("/b")]: "---\ntitle: B\n---\n",
    [github("meta", "/en/c")]: { title: "C", intro: "" },
  });
  const pages = await readPages(["/a", "/b", "/en/c"], {
    fetchImpl,
    pauseMs: 0,
    retries: 1,
    wait: async () => {},
  });
  assert.equal(pages.get("/a").message, "HTTP 429");
  assert.equal(pages.get("/b").message, "not read: the site is too busy");
  assert.equal(pages.get("/b").status, 429);
  assert.equal(pages.get("/en/c").title, "C - GitHub Docs");
  assert.equal(asked.filter((a) => a.url === learn("/b")).length, 0);
});

test("the page as Learn writes it comes along on request, without its front matter", async () => {
  const path = "/fabric/data-factory/pipeline-runs";
  const { fetchImpl } = site({ [learn(path)]: LEARN });
  const options = { fetchImpl, pauseMs: 0 };
  const plain = (await readPages([path], options)).get(path);
  assert.equal(plain.markdown, undefined);
  const page = (await readPages([path], { ...options, markdown: true })).get(
    path,
  );
  assert.equal(page.title, plain.title);
  assert.match(page.markdown, /^# Pipeline runs\n\nUse the \[monitoring hub\]/);
});
