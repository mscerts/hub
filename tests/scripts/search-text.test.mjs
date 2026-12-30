// The text that the site's search keeps of a page (scripts/lib/search-text.mjs) and the step that builds the index from
// it (scripts/search-index.mjs), run with the real Pagefind on a small site.
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { readableForSearch } from "../../scripts/lib/search-text.mjs";
import { buildSearchIndex } from "../../scripts/search-index.mjs";
import { renderTabPanels } from "../../src/utils/render-tabs.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** A page with the body that the search reads, the way Astro writes it: without the line breaks between elements. */
const page = (body) =>
  `<!doctype html><html lang="en"><head><title>One</title></head><body><nav><a>Menu</a><a>Home</a></nav><main data-pagefind-body><h1>Head</h1>${body}</main><p><i>C</i><i>D</i></p></body></html>`;
const CARDS =
  "<a><span>Azure Solutions</span><span>Validate your skills.</span></a><a><span>Exam Labs</span></a>";
const TABLE =
  "<table><thead><tr><th>What</th><th>result</th></tr></thead><tbody><tr><td>Added</td><td>10</td></tr></tbody></table>";

test("two texts that stand apart on the page get a space", () => {
  const apart = (body) => {
    const html = readableForSearch(page(body));
    const start = html.indexOf("</h1>") + "</h1>".length;
    return html.slice(start, html.indexOf("</main>"));
  };
  assert.equal(
    apart(`<div>${CARDS}</div>`),
    "<div><a><span> Azure Solutions</span><span> Validate your skills.</span></a><a><span> Exam Labs</span></a></div>",
  );
  assert.equal(
    apart(" <a><b>Views</b></a><a>sys.views</a><a>e</a>.g."),
    " <a><b>Views</b></a><a> sys.views</a><a> e</a>.g.",
    "two links are two texts, whatever they begin with",
  );
  assert.match(apart(TABLE), /<th> What<\/th><th> result<\/th>/);
  assert.match(
    apart("<p>x</p><button>text</button><button>videos</button>"),
    /<button> text<\/button><button> videos<\/button>/,
  );
  // a word with a part in bold or in code stays one word, and what is apart already stays as it is
  for (const body of [
    " <p>x, <code>pod</code>s, <b>AZ</b>-104, <i>e</i>.g. <a>GitHub</a>'s</p>",
    " <p><b>One</b> <b>Two</b></p>",
    " <p>super<wbr>long</p>",
  ])
    assert.equal(apart(body), body);
});

test("the new words of a changed heading are its name, and a removed one says so", () => {
  const heading = (inner, attrs = ' id="cmp-x"') => {
    const html = readableForSearch(page(` <h4${attrs}>${inner}</h4>`));
    return html.slice(html.indexOf("<h4"), html.indexOf("</main>"));
  };
  assert.equal(
    heading(
      'Implement <del class="a">old things</del> <ins class="b">new things</ins> (<del>10–15%</del> <ins>15–20%</ins>)',
    ),
    '<h4 id="cmp-x">Implement <del class="a">old things </del><span>new things</span> (<del>10–15% </del><span>15–20%</span>)</h4>',
  );
  assert.equal(
    heading("<ins>Whole new area (5–10%)</ins>"),
    '<h4 id="cmp-x"><span>Whole new area (5–10%)</span></h4>',
  );
  assert.equal(
    heading("Manage <del>all</del> products"),
    '<h4 id="cmp-x">Manage <del>all</del> products</h4>',
  );
  assert.equal(
    heading("<del>Old area</del> <em><del>(5–10%)</del></em>"),
    '<h4 id="cmp-x"><span>Removed: Old area</span> <em><span>(5–10%)</span></em></h4>',
  );
  assert.equal(
    heading("<b>One <del>a</del> <ins>b</ins></b>"),
    '<h4 id="cmp-x"><b>One <del>a </del><span>b</span></b></h4>',
  );
  // the marks of a changed skill on a course page are no part of its name
  assert.equal(
    heading(
      '<ins class="course-ins">Configure Teams</ins> <span class="course-mark course-mark--added">Reworded</span><span class="course-was">Was: Set up Teams</span>',
    ),
    '<h4 id="cmp-x"><span>Configure Teams</span> <del>Reworded</del><del> Was: Set up Teams</del></h4>',
  );
  // a heading without an id is no section, so it needs no name
  for (const inner of ["<del>Old</del> <ins>New</ins>", "<del>Old</del>"])
    assert.equal(heading(inner, ""), `<h4>${inner}</h4>`);
});

test("a tab with headings of its own is a section, one that only holds cards is not", async () => {
  // the tabs as the site writes them (src/utils/render-tabs.mjs)
  const tabs = (...panels) =>
    ` <div data-docs-tabs-content-wrapper>${
      renderTabPanels(
        panels
          .map(
            ([label, inner]) =>
              `<div data-docs-tabs-content data-docs-tab-label="${label}">${inner}</div>`,
          )
          .join(""),
        "docs-tabs-1",
        "/certs/changelog/ai-103/",
      ).html
    }</div>`;
  const sections = (body) =>
    [
      ...readableForSearch(page(body)).matchAll(
        /<h2 hidden="" data-docs-tab-fallback="" class="[^"]+" id="([^"]+)">([^<]+)/g,
      ),
    ].map(([, id, name]) => [id, name.trim()]);
  assert.deepEqual(
    sections(
      tabs(
        ["Changes", " x"],
        ["Compared to AI-102", '<h4 id="a">Area</h4>'],
        ["Current", "<h4>Area</h4>"],
        ["History", " y"],
      ),
    ),
    [
      ["docs-tabs-1-panel-1", "Compared to AI-102"],
      ["docs-tabs-1-panel-2", "Current"],
      ["docs-tabs-1-panel-3", "History"],
    ],
  );
  const cards = tabs(["Learning", CARDS], ["Documentation", CARDS]);
  assert.deepEqual(sections(cards), []);
  // the label of tabs inside a tab is no heading of its own
  assert.deepEqual(sections(tabs(["One", cards], ["Two", " x"])), []);
});

test("nothing outside the part that the search reads is changed", () => {
  const html = "<main><b>One</b><b>Two</b></main>";
  assert.equal(readableForSearch(html), html);
  const parts = readableForSearch(
    page(
      " <span data-pagefind-ignore><b>One</b><b>Two</b></span><svg><text>A</text><text>B</text></svg>",
    ),
  );
  assert.equal(
    parts,
    page(
      " <span data-pagefind-ignore><b>One</b><b>Two</b></span><svg><text>A</text><text>B</text></svg>",
    ),
  );
});

test("the index has the searched pages, their addresses and every word on its own", async () => {
  const dist = mkdtempSync(join(tmpdir(), "search-index-"));
  const write = (route, html) => {
    mkdirSync(join(dist, route), { recursive: true });
    writeFileSync(join(dist, route, "index.html"), html);
  };
  write("certs/azure/az-104", page(`<div>${CARDS}</div>${TABLE}`));
  write(
    "certs/changelog/ai-103",
    page(
      '<h4 id="a">Implement <del>language</del> <ins>text</ins> solutions (<del>5%</del> <ins>10%</ins>)</h4><p>x</p><h4 id="b"><ins>New area</ins></h4><p>y</p><h4 id="c"><del>Old area</del></h4><p>z</p>',
    ),
  );
  write(
    "certs/azure/az-305",
    page('<p data-pagefind-meta="exam:AZ-305">Text</p>'),
  );
  write("about", "<html><body>Not searched</body></html>");
  assert.equal(await buildSearchIndex(dist), 3);
  const folder = join(dist, "pagefind", "fragment");
  const found = new Map(
    readdirSync(folder).map((file) => {
      const text = gunzipSync(readFileSync(join(folder, file))).toString();
      const fragment = JSON.parse(text.slice(text.indexOf("{")));
      return [fragment.url, fragment];
    }),
  );
  assert.deepEqual(
    [...found.keys()].sort(),
    [
      "/certs/azure/az-104/",
      "/certs/azure/az-305/",
      "/certs/changelog/ai-103/",
    ],
    "a page without data-pagefind-body is not searched",
  );
  assert.equal(
    found.get("/certs/azure/az-104/").content,
    "Head. Azure Solutions Validate your skills. Exam Labs. What result Added. 10.",
  );
  assert.equal(found.get("/certs/azure/az-305/").meta.exam, "AZ-305");
  const changes = found.get("/certs/changelog/ai-103/");
  assert.deepEqual(
    changes.anchors.map(({ id, text }) => [id, text]),
    [
      ["a", "Implement text solutions (10%)"],
      ["b", "New area"],
      ["c", "Removed: Old area"],
    ],
  );
  assert.match(
    changes.content,
    /Implement language text solutions \(5% 10%\)/,
    "the old words are still found",
  );
  assert.ok(
    readFileSync(join(dist, "pagefind", "pagefind.js"), "utf8").length > 0,
  );
  assert.match(
    readFileSync(join(dist, "certs/azure/az-104/index.html"), "utf8"),
    /<th>What<\/th><th>result<\/th>/,
    "the page itself is not changed",
  );
});

test("a site without a searched page is an error, and the build uses this step", async () => {
  const dist = mkdtempSync(join(tmpdir(), "search-index-"));
  writeFileSync(join(dist, "index.html"), "<html><body>x</body></html>");
  await assert.rejects(() => buildSearchIndex(dist), /no page .* is searched/);
  const { scripts } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  assert.equal(scripts["search:index"], "node scripts/search-index.mjs");
  assert.match(scripts.build, /pnpm search:index && pnpm search:verify$/);
});
