import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import {
  collectResults,
  parseLycheeReport,
} from "../../scripts/link-failures.mjs";
import {
  checkReport,
  collectNavigatorLinks,
  navigatorPage,
  pageVerdict,
} from "../../scripts/skills-navigator-availability.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const script = join(repoRoot, "scripts", "skills-navigator-availability.mjs");

const temps = [];
after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "skills-navigator-"));
  temps.push(d);
  return d;
};

const LAB = `lab-${"a1".repeat(32)}`;
const GONE = `lab-${"b2".repeat(32)}`;
const CERT = `cert-${"c3".repeat(32)}`;
const OLD_CERT = `cert-${"d4".repeat(32)}`;
const SITE = "https://aiskillsnavigator.microsoft.com";
const lab = (id) => `${SITE}/labs/${id}?type=lab`;
const cert = (id) =>
  `${SITE}/credentials/${id}?practice-assessment-type=certification`;

// The two answers of the real catalog (read 2026-12-30, the entry cut to the fields that matter).
const found = (id, more = {}) => [
  200,
  JSON.stringify({ id, canonicalId: id, deleted: false, title: "A", ...more }),
];
const notFound = (id) => [
  404,
  JSON.stringify({
    error: {
      message: `Content with ID '${id}' and locale 'en-US' not found`,
      details: null,
    },
  }),
];

const ok = (url) => ({ url, status: { text: "OK", code: 200 } });
const report = (success) => ({
  total: 0,
  successful: Object.values(success).flat().length,
  errors: 0,
  timeouts: 0,
  unknown: 0,
  excludes: 0,
  redirects: 0,
  error_map: {},
  timeout_map: {},
  success_map: success,
});
const resultsOf = (rep) => [
  ...collectResults(parseLycheeReport(JSON.stringify(rep))).results.values(),
];

/** A catalog that knows every page except the ones in `answers`: id -> [status, body], or "throw". */
function catalog(answers = {}, calls = []) {
  return async (address) => {
    const id = new URL(address).pathname.split("/").pop();
    calls.push(address);
    const answer = answers[id] ?? found(id);
    if (answer === "throw") throw new Error("network down");
    return { status: answer[0], text: async () => answer[1] };
  };
}

test("navigatorPage: the pages with an id, with or without a language, and nothing else", () => {
  assert.deepEqual(navigatorPage(lab(LAB)), { id: LAB });
  assert.deepEqual(navigatorPage(cert(CERT)), { id: CERT });
  assert.deepEqual(navigatorPage(`${SITE}/en-us/labs/${LAB}/`), { id: LAB });
  for (const not of [
    SITE,
    `${SITE}/favicon.ico`,
    `${SITE}/labs/`,
    `${SITE}/labs/lab-1`,
    `https://example.com/labs/${LAB}`,
    `https://learn.microsoft.com/labs/${LAB}`,
    "not a url",
  ])
    assert.equal(navigatorPage(not), null, not);
});

test("pageVerdict: only the catalog's own not found, or an entry marked as deleted, is gone", () => {
  assert.equal(pageVerdict(LAB, ...found(LAB)).verdict, "ok");
  assert.deepEqual(pageVerdict(GONE, ...notFound(GONE)), {
    verdict: "gone",
    why: "HTTP 404",
  });
  assert.equal(
    pageVerdict(LAB, ...found(LAB, { deleted: true })).verdict,
    "gone",
  );
  // the catalog itself has moved, answers for another page or says no: no evidence about the page
  for (const [status, body] of [
    [404, "<html>404</html>"],
    [404, JSON.stringify({ message: "Resource not found" })],
    [200, "<html>sign in</html>"],
    [200, JSON.stringify({ id: CERT })],
    [401, notFound(LAB)[1]],
    [429, ""],
    [503, ""],
  ])
    assert.equal(
      pageVerdict(LAB, status, body).verdict,
      "unknown",
      `${status} ${body}`,
    );
});

test("a gone page becomes a dead link on every page that links it, asked about once", async () => {
  const rep = report({
    "dist/certs/labs/azure/ai-200/index.html": [ok(lab(LAB)), ok(lab(GONE))],
    "dist/certs/labs/github/gh-300/index.html": [
      ok(lab(GONE)),
      ok("https://github.com/x/y"),
    ],
  });
  const calls = [];
  const result = await checkReport(rep, {
    intervalMs: 0,
    fetchImpl: catalog({ [GONE]: notFound(GONE) }, calls),
  });
  assert.equal(calls.length, 2);
  assert.match(calls[0], /\/contentrec\/v1\/catalog\/lab-[0-9a-f]+\?language=/);
  assert.deepEqual(
    { asked: result.asked, gone: result.gone, added: result.added },
    { asked: 2, gone: 1, added: 2 },
  );
  assert.equal(rep.errors, 2);
  const dead = resultsOf(rep);
  assert.deepEqual(
    dead.map(({ url, kind }) => [url, kind]),
    [[lab(GONE), "broken"]],
  );
  assert.match(dead[0].reason, /AI Skills Navigator: this page no longer/);
});

test("a page without a clear answer reaches the Link Checker as a warning", async () => {
  const rep = report({ "dist/a/index.html": [ok(lab(LAB)), ok(cert(CERT))] });
  const result = await checkReport(rep, {
    intervalMs: 0,
    fetchImpl: catalog({ [LAB]: "throw", [CERT]: [503, ""] }),
  });
  assert.deepEqual(
    { unknown: result.unknown, silent: result.silent, added: result.added },
    { unknown: 2, silent: 2, added: 0 },
  );
  assert.deepEqual(
    resultsOf(rep).map(({ kind }) => kind),
    ["warning", "warning"],
  );
  // what is not asked in time stays without an answer
  const late = await checkReport(
    report({ "dist/a/index.html": [ok(lab(LAB))] }),
    { intervalMs: 0, deadlineMs: -1, fetchImpl: catalog() },
  );
  assert.equal(late.unknown, 1);
});

test("the practice assessment of a retired exam is expected to go, a lab on an archived page is not", () => {
  const archived = "dist/certs/archive/microsoft365/ms-102/index.html";
  const live = "dist/certs/azure/ai-103/index.html";
  const ids = (success) =>
    [...collectNavigatorLinks(report(success)).values()].map(
      ({ target }) => target.id,
    );
  assert.deepEqual(ids({ [archived]: [ok(cert(OLD_CERT)), ok(lab(LAB))] }), [
    LAB,
  ]);
  assert.deepEqual(
    ids({ [archived]: [ok(cert(CERT))], [live]: [ok(cert(CERT))] }),
    [CERT],
    "a live page links it too",
  );
});

test("a catalog that suddenly knows nothing is not that many removed pages", async () => {
  const many = Array.from(
    { length: 12 },
    (_, i) => `lab-${String(i).padStart(2, "0").repeat(32)}`,
  );
  const rep = report({ "dist/a/index.html": many.map((id) => ok(lab(id))) });
  const result = await checkReport(rep, {
    intervalMs: 0,
    fetchImpl: catalog(
      Object.fromEntries(many.map((id) => [id, notFound(id)])),
    ),
  });
  assert.deepEqual(
    { gone: result.gone, tooMany: result.tooMany, added: result.added },
    { gone: 12, tooMany: true, added: 0 },
  );
  assert.equal(rep.errors, 0);
});

// --- the command line, against a local stand-in for the catalog ------------------------------------------

// The server of these tests lives in this process, so the child must run without blocking it.
const run = (env) =>
  new Promise((done, fail) => {
    const child = spawn(process.execPath, [script], {
      env: { PATH: process.env.PATH, REQUEST_INTERVAL_MS: "0", ...env },
      cwd: repoRoot,
    });
    let out = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (out += chunk));
    child.on("error", fail);
    child.on("close", (status) => done({ status, out }));
  });

test("the command adds a gone page to the report, writes nothing without a reason to and never fails", async () => {
  const dir = tempDir();
  const file = join(dir, "external.json");
  const text = JSON.stringify(
    report({ "dist/a/index.html": [ok(lab(LAB)), ok(lab(GONE))] }),
  );
  const asked = [];
  const server = createServer((request, response) => {
    const id = new URL(request.url, "http://x").pathname.split("/").pop();
    asked.push(request.headers["user-agent"]);
    const [status, body] = id === GONE ? notFound(id) : found(id);
    response.statusCode = status;
    response.end(body);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const base = {
    LYCHEE_JSON: file,
    SKILLS_NAVIGATOR_CATALOG_URL: `http://127.0.0.1:${server.address().port}/catalog`,
  };
  try {
    writeFileSync(file, text);
    const dry = await run({ ...base, DRY_RUN: "1" });
    assert.equal(dry.status, 0, dry.out);
    assert.match(dry.out, /2 pages of AI Skills Navigator: 1 no longer exist/);
    assert.equal(readFileSync(file, "utf8"), text);
    assert.match(asked[0], /msfthub-link-check/);

    const off = await run({ ...base, SKILLS_NAVIGATOR_CHECK: "0" });
    assert.match(off.out, /switched off/);

    const summary = join(dir, "summary.md");
    const real = await run({ ...base, GITHUB_STEP_SUMMARY: summary });
    assert.equal(real.status, 0, real.out);
    const written = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(written.error_map["dist/a/index.html"][0].url, lab(GONE));
    assert.ok(readFileSync(summary, "utf8").includes(GONE));

    const missing = await run({ ...base, LYCHEE_JSON: join(dir, "none.json") });
    assert.equal(missing.status, 0);
    assert.match(missing.out, /No lychee report/);
    writeFileSync(file, "not json");
    const broken = await run(base);
    assert.equal(broken.status, 0);
    assert.match(broken.out, /not valid JSON/);
    writeFileSync(file, JSON.stringify(report({ "dist/a/index.html": [] })));
    assert.match((await run(base)).out, /No AI Skills Navigator link/);

    // a catalog that is down: no link is called dead and the job is not failed
    writeFileSync(file, text);
    const down = await run({
      ...base,
      SKILLS_NAVIGATOR_CATALOG_URL: "http://127.0.0.1:9",
      REQUEST_TIMEOUT_MS: "2000",
    });
    assert.equal(down.status, 0, down.out);
    assert.match(down.out, /2 gave no clear answer/);
  } finally {
    await new Promise((done) => server.close(done));
  }
});

// --- the workflow and the docs ---------------------------------------------------------------------------

test("the external job asks the catalog between lychee and the judging, like the other two availability steps", () => {
  const workflow = readFileSync(
    join(repoRoot, ".github/workflows/link-checker.yml"),
    "utf8",
  );
  const external = workflow.slice(workflow.indexOf("  external:"));
  const lychee = external.indexOf("lycheeverse/lychee-action");
  const step = external.indexOf(
    "node scripts/skills-navigator-availability.mjs",
  );
  const judge = external.indexOf("node scripts/link-failures.mjs");
  assert.ok(lychee > 0 && lychee < step && step < judge);
  const block = external.slice(
    external.lastIndexOf("- name:", step),
    external.indexOf("- name:", step),
  );
  assert.match(block, /timeout-minutes: \d+/);
  assert.match(block, /!cancelled\(\) && steps\.build\.outcome == 'success'/);
  assert.doesNotMatch(
    block,
    /GH_TOKEN|GITHUB_TOKEN|github\.token|secrets\.|continue-on-error/,
  );
});

test("the check is documented where the Link Checker is", () => {
  const runbook = readFileSync(
    join(repoRoot, "docs", "monitors", "link-checker.md"),
    "utf8",
  );
  assert.match(runbook, /scripts\/skills-navigator-availability\.mjs/);
});
