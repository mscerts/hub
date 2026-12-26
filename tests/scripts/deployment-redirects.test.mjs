import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {
  folderPage,
  redirectRules,
} from "../../src/utils/deployment-redirects.mjs";

const lookupOf = (redirects, pathnames) =>
  new Map(
    redirectRules(redirects, pathnames)
      .trim()
      .split("\n")
      .map((line) => line.split(" ").slice(0, 2)),
  );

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

test("an address that stops at a folder leads to the page that lists it", () => {
  const lookup = lookupOf(
    { "/certs/azure/az-800/": "/certs/archive/azure/az-800/" },
    [
      "certs/",
      "certs/labs/",
      "certs/vouchers/",
      "certs/archive/",
      "certs/azure/az-104/",
      "certs/labs/azure/az-104/",
      "certs/vouchers/betaexams/",
      "certs/guide/introduction/",
      "certs/prepare/studymaterials/",
      "certs/courses/az-104/",
      "certs/changelog/az-104/",
      "certs/archive/azure/az-800/",
      "certs/archive/labs/azure/az-800/",
      "certs/archive/vouchers/ab650beta/",
    ],
  );
  for (const [source, target] of [
    ["/certs/azure/", "/certs/#azure"],
    ["/certs/azure", "/certs/#azure"],
    ["/azure/", "/certs/#azure"],
    ["/certs/labs/azure/", "/certs/labs/#azure"],
    ["/labs/azure", "/certs/labs/#azure"],
    ["/certs/guide/", "/certs/guide/introduction/"],
    ["/guide", "/certs/guide/introduction/"],
    ["/certs/prepare/", "/certs/prepare/studymaterials/"],
    ["/certs/courses/", "/certs/"],
    ["/courses/", "/certs/"],
    ["/certs/changelog/", "/certs/"],
    ["/certs/archive/azure/", "/certs/archive/"],
    ["/certs/archive/labs/", "/certs/archive/#archived-labs"],
    ["/certs/archive/labs/azure/", "/certs/archive/#archived-labs"],
    ["/certs/archive/vouchers/", "/certs/archive/#archived-voucher-offers"],
  ])
    assert.equal(lookup.get(source), target, source);
  // a folder with a page of its own keeps it, and a folder that is new has no old address
  for (const source of [
    "/certs/",
    "/certs/labs/",
    "/certs/vouchers/",
    "/certs/archive/",
    "/archive/azure/",
    "/changelog/",
  ])
    assert.equal(lookup.get(source), undefined, source);
  assert.equal(lookup.get("/labs/"), "/certs/labs/");
});

test("a rule of the configuration wins over the address of a folder", () => {
  const lookup = lookupOf({ "/azure": "/certs/azure/az-900/" }, [
    "certs/azure/az-900/",
  ]);
  assert.equal(lookup.get("/azure/"), "/certs/azure/az-900/");
  assert.equal(lookup.get("/certs/azure/"), "/certs/#azure");
});

test("the exam and the lab index carry the anchors that the folders lead to", () => {
  const read = (path) =>
    readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  assert.equal(folderPage("power"), "/certs/#power");
  assert.equal(folderPage("labs/power"), "/certs/labs/#power");
  for (const list of ["WikiList", "LabList"]) {
    const source = read(`src/components/${list}.astro`);
    assert.match(source, /<CardGrid id=\{category\}/, list);
    assert.match(source, /<p id=\{category\}/, `${list} without entries`);
  }
});

test("the error page tries an address with capitals in small letters, once", () => {
  const source = readFileSync(
    new URL("../../src/pages/404.astro", import.meta.url),
    "utf8",
  );
  const script = source.match(/<script is:inline>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, "the script is in the page itself, before its content");
  assert.ok(source.indexOf(script) < source.indexOf("<section"));
  const open = (address) => {
    const { pathname, search, hash } = new URL(address, "https://example.org");
    let next = null;
    vm.runInNewContext(script, {
      location: {
        pathname,
        search,
        hash,
        replace: (to) => (next = to),
      },
    });
    return next;
  };
  assert.equal(open("/certs/azure/AZ-104/"), "/certs/azure/az-104/");
  assert.equal(
    open("/Certs/Azure/AZ-104?utm=Mail#Videos"),
    "/certs/azure/az-104?utm=Mail#Videos",
  );
  // the page of the address in small letters is missing too: no second try
  assert.equal(open("/certs/azure/az-999/"), null);
  assert.equal(open("/"), null);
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
    rules.split("\n").filter((line) => line.includes("/changelog/ms-102")),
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
  assert.doesNotMatch(rules, /mega-diagram/);
  // only the folder itself leads somewhere
  assert.deepEqual(
    rules.split("\n").filter((line) => line.includes("changelog")),
    ["/certs/changelog/ /certs/ 301", "/certs/changelog /certs/ 301"],
  );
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
