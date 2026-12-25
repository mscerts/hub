import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { redirectRules } from "../../src/utils/deployment-redirects.mjs";

test("legacy HTML and Markdown URLs reach canonical pages, with renames taking precedence", () => {
  const rules = redirectRules(
    {
      "/power/pl-400": "/certs/aibusiness/ab-400/",
      "/vouchers/ab650beta/": "/certs/archive/vouchers/ab650beta/",
    },
    [
      "certs/azure/az-104/",
      "certs/aibusiness/ab-400/",
      "certs/vouchers/betaexams/",
    ],
  );
  const lookup = new Map(
    rules
      .trim()
      .split("\n")
      .map((line) => line.split(" ").slice(0, 2)),
  );
  for (const prefix of ["/", "/wiki/"]) {
    assert.equal(lookup.get(`${prefix}azure/az-104/`), "/certs/azure/az-104/");
    assert.equal(
      lookup.get(`${prefix}azure/az-104.md`),
      "/certs/azure/az-104.md",
    );
    assert.equal(
      lookup.get(`${prefix}power/pl-400.md`),
      "/certs/aibusiness/ab-400.md",
    );
  }
  assert.equal(
    lookup.get("/vouchers/ab650beta/"),
    "/certs/archive/vouchers/ab650beta/",
  );
  assert.equal(lookup.get("/wiki/"), "/certs/");
  assert.equal(lookup.get("/unknown/"), undefined);
});

test("archived canonical pages preserve old HTML and Markdown URLs", () => {
  const rules = redirectRules(
    {
      "/certs/azure/az-800/": "/certs/archive/azure/az-800/",
    },
    ["certs/archive/azure/az-800/"],
  );
  const lookup = new Map(
    rules
      .trim()
      .split("\n")
      .map((line) => line.split(" ").slice(0, 2)),
  );
  for (const prefix of ["/", "/wiki/"]) {
    assert.equal(
      lookup.get(`${prefix}azure/az-800/`),
      "/certs/archive/azure/az-800/",
    );
    assert.equal(
      lookup.get(`${prefix}azure/az-800.md`),
      "/certs/archive/azure/az-800.md",
    );
  }
});

test("the Study Guide Changes address of an archived exam leads to its archived page", () => {
  const rules = redirectRules(
    {
      "/certs/microsoft365/ms-102/": "/certs/archive/microsoft365/ms-102/",
      "/certs/microsoft365/ms-102.md": "/certs/archive/microsoft365/ms-102/",
      "/certs/labs/microsoft365/ms-102/":
        "/certs/archive/labs/microsoft365/ms-102/",
      // renamed, not archived: no change page of the old code to look after
      "/certs/power/pl-400/": "/certs/aibusiness/ab-400/",
    },
    ["certs/aibusiness/ab-400/", "certs/changelog/ab-400/"],
  );
  assert.deepEqual(
    rules.split("\n").filter((line) => line.includes("changelog")),
    [
      "/certs/changelog/ms-102/ /certs/archive/microsoft365/ms-102/ 301",
      "/certs/changelog/ms-102 /certs/archive/microsoft365/ms-102/ 301",
    ],
  );
});

test("the retired wiki-next prefix sends all paths to the certification index", () => {
  const rules = redirectRules({ "/wiki-next/privacy": "/privacy/" }, [
    "certs/azure/az-104/",
  ]);
  assert.deepEqual(
    rules
      .trim()
      .split("\n")
      .filter((line) => line.startsWith("/wiki-next")),
    [
      "/wiki-next/ /certs/ 301",
      "/wiki-next /certs/ 301",
      "/wiki-next/* /certs/ 301",
    ],
  );
});

test("Study Guide Changes pages and the Mega Diagram get no legacy aliases and no Markdown rule", () => {
  const rules = redirectRules({}, [
    "certs/azure/az-104/",
    "certs/changelog/az-104/",
    "certs/mega-diagram/",
  ]);
  assert.ok(rules.includes("/azure/az-104/ /certs/azure/az-104/ 301\n"));
  assert.doesNotMatch(rules, /changelog|mega-diagram/);
});

test("GA4 loader pushes native Arguments objects rather than arrays", () => {
  const source = readFileSync(
    new URL("../../src/layouts/MainLayout.astro", import.meta.url),
    "utf8",
  );
  const declaration = source.match(
    /function gtag\(\.\.\._args: unknown\[\]\) \{[^}]+\}/,
  )?.[0];
  assert.ok(declaration, "consent loader defines the GA4 function");
  const context = { analyticsWindow: { dataLayer: [] } };
  vm.runInNewContext(
    declaration.replace(": unknown[]", "") + '; gtag("config", "G-TEST");',
    context,
  );
  const [entry] = context.analyticsWindow.dataLayer;
  assert.equal(Object.prototype.toString.call(entry), "[object Arguments]");
  assert.deepEqual(Array.from(entry), ["config", "G-TEST"]);
});

test("generated course pages and the hub's own study guides get no legacy aliases, the older course pages keep theirs", () => {
  const rules = redirectRules({}, [
    "certs/courses/ab-100/",
    // the course of an exam that has only a blueprint survey
    "certs/courses/dp-1000/",
    "certs/studyguides/dp-1000/",
    "certs/courses/az-104course-v3/",
  ]);
  const sources = rules
    .trim()
    .split("\n")
    .map((line) => line.split(" ")[0]);
  assert.ok(!sources.some((source) => source.includes("ab-100")));
  assert.ok(!sources.some((source) => source.includes("dp-1000")));
  assert.ok(sources.includes("/courses/az-104course-v3/"));
});
