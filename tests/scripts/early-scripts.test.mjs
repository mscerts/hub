// The scripts of the pages that start with the page on the live site (src/utils/early-scripts.mjs), and what the
// roadmap and the poster show until theirs have started.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import earlyScripts, {
  EARLY_PAGES,
  startEarly,
} from "../../src/utils/early-scripts.mjs";

const read = (path) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

const PAGE = `<html><head><script type="application/ld+json">{"a":1}</script><script data-cfasync="false">first()</script></head>
<body><script type="module" src="/_astro/sidebar.js"></script><script>const tag = "<script>";</script>
<script type="module">import"./x.js"</script><script id="data" type="application/json">{}</script>
<script async src="/counter.js"></script><script type="text/javascript" id="old">old()</script></body></html>`;

test("every script that Rocket Loader would hold back gets the mark, before src", () => {
  const page = startEarly(PAGE);
  assert.deepEqual(
    [...page.matchAll(/<script[^>]*>(?!";)/g)].map(([tag]) => tag),
    [
      '<script type="application/ld+json">',
      '<script data-cfasync="false">',
      '<script data-cfasync="false" type="module" src="/_astro/sidebar.js">',
      '<script data-cfasync="false">',
      '<script data-cfasync="false" type="module">',
      '<script id="data" type="application/json">',
      '<script data-cfasync="false" async src="/counter.js">',
      '<script data-cfasync="false" type="text/javascript" id="old">',
    ],
  );
  // what a script says about scripts is its own business
  assert.match(page, /const tag = "<script>";/);
  // nothing else changes, and a second time changes nothing at all
  assert.equal(
    page.replaceAll(' data-cfasync="false"', ""),
    PAGE.replace(' data-cfasync="false"', ""),
  );
  assert.equal(startEarly(page), page);
});

test("the build marks the pages that need it, and stops when one is not there", async () => {
  const dir = mkdtempSync(join(tmpdir(), "early-scripts-"));
  const build = () =>
    earlyScripts().hooks["astro:build:done"]({
      dir: pathToFileURL(`${dir}/`),
    });
  for (const page of EARLY_PAGES) {
    mkdirSync(dirname(join(dir, page)), { recursive: true });
    writeFileSync(join(dir, page), PAGE);
  }
  await build();
  for (const page of EARLY_PAGES)
    assert.equal(readFileSync(join(dir, page), "utf8"), startEarly(PAGE));
  const moved = mkdtempSync(join(tmpdir(), "early-scripts-"));
  await assert.rejects(
    earlyScripts().hooks["astro:build:done"]({
      dir: pathToFileURL(`${moved}/`),
    }),
    /certification-poster/,
  );
});

test("the pages exist and the build includes the step", () => {
  const routes = JSON.parse(read("src/data_files/public-routes.json")).paths;
  for (const page of EARLY_PAGES)
    assert.ok(routes.includes(`/${page.replace(/index\.html$/, "")}`), page);
  assert.match(read("astro.config.mjs"), /^ {4}earlyScripts\(\),$/m);
});

// The one small script that stands in the component's own markup, run with a made-up page around it.
const inline = (component) => {
  const found = [
    ...read(`src/components/${component}.astro`).matchAll(
      /<script is:inline data-cfasync="false">([\s\S]*?)<\/script>/g,
    ),
  ];
  assert.equal(found.length, 1, component);
  return found[0][1];
};
const run = (component, { wide = false, search = "", hash = "", script }) => {
  const onLoad = [];
  vm.runInNewContext(inline(component), {
    location: { search, hash },
    document: { currentScript: script },
    matchMedia: (query) => ({
      matches: query === "(min-width: 48rem)" && wide,
    }),
    addEventListener: (type, then) => {
      assert.equal(type, "load");
      onLoad.push(then);
    },
  });
  return () => onLoad.forEach((then) => then());
};

test("the poster's page is covered while it opens on something else than its top", () => {
  const covered = (view) => {
    const cover = { hidden: true };
    const loaded = run("CertificationPoster", {
      ...view,
      script: { previousElementSibling: cover },
    });
    const { hidden } = cover;
    loaded();
    // whatever becomes of the poster's own script, nobody is left in front of an empty page
    assert.equal(cover.hidden, true);
    return !hidden;
  };
  assert.equal(covered({ wide: true }), true);
  assert.equal(covered({ search: "?exams=AZ-104&held=AZ-900" }), true);
  assert.equal(covered({ search: "?utm_source=x&plan=azure" }), true);
  assert.equal(covered({ hash: "#azure-administrator" }), true);
  assert.equal(covered({}), false);
  assert.equal(covered({ search: "?utm_source=plan" }), false);

  const page = read("src/components/CertificationPoster.astro");
  const cover = page.match(/<div\s+class="cert-poster-cover"[^>]*>/)[0];
  assert.match(cover, /\bhidden\b/, "without JavaScript there is no cover");
  assert.match(cover, /data-pagefind-ignore/);
  assert.ok(
    page.indexOf(cover) < page.search(/\sdata-cert-poster\s/),
    "the cover stands before the poster, which is long",
  );
  // the poster goes by the same width, and takes the cover away before anything can go wrong
  const script = read("src/assets/scripts/certification-poster.ts");
  assert.match(
    script,
    /const wide = window\.matchMedia\("\(min-width: 48rem\)"\);/,
  );
  assert.match(
    script,
    /function setUpPoster\(root: HTMLElement\) \{\n\s*\/\/[^\n]*\n\s*document\.querySelector\("\[data-poster-cover\]"\)\?\.setAttribute\("hidden", ""\);/,
  );
});

test("the roadmap shows no question in the place of the part that the address names", () => {
  const addressed = (hash, prefix = "roadmap") => {
    const dataset = { prefix };
    const loaded = run("CertRoadmap", {
      hash,
      script: { parentElement: { dataset } },
    });
    const waits = "addressed" in dataset;
    loaded();
    assert.deepEqual(dataset, { prefix }, "the first question comes back");
    return waits;
  };
  assert.equal(addressed("#roadmap-r-next-az-104"), true);
  assert.equal(addressed("#roadmap-r-next-az-104+r-next-ai-103"), true);
  assert.equal(addressed(""), false);
  assert.equal(addressed("#docs-main"), false);
  // a second roadmap on a page has its own name
  assert.equal(addressed("#roadmap-r-next-az-104", "rm-azure"), false);
});
