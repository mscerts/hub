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
import { keepTextsApart } from "../../scripts/lib/search-text.mjs";
import { buildSearchIndex } from "../../scripts/search-index.mjs";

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
    const html = keepTextsApart(page(body));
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

test("nothing outside the part that the search reads is changed", () => {
  const html = "<main><b>One</b><b>Two</b></main>";
  assert.equal(keepTextsApart(html), html);
  const parts = keepTextsApart(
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
    "certs/azure/az-305",
    page('<p data-pagefind-meta="exam:AZ-305">Text</p>'),
  );
  write("about", "<html><body>Not searched</body></html>");
  assert.equal(await buildSearchIndex(dist), 2);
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
    ["/certs/azure/az-104/", "/certs/azure/az-305/"],
    "a page without data-pagefind-body is not searched",
  );
  assert.equal(
    found.get("/certs/azure/az-104/").content,
    "Head. Azure Solutions Validate your skills. Exam Labs. What result Added. 10.",
  );
  assert.equal(found.get("/certs/azure/az-305/").meta.exam, "AZ-305");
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
