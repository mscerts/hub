import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  redirectsInSitemap,
  verifyBuiltHtmlAnchorsAndAssets,
  verifyChangeNotices,
  verifyRedirectTargets,
} from "../../scripts/verify-public-routes.mjs";

function makeScratchDist(files) {
  const dir = mkdtempSync(join(tmpdir(), "verify-public-routes-"));
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, rel);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, content, "utf8");
  }
  return dir;
}

test("verifyBuiltHtmlAnchorsAndAssets passes valid anchors and existing OG/JSON-LD images", async () => {
  const dist = makeScratchDist({
    "_astro/social.png": "png",
    "index.html": `<!DOCTYPE html><html><head>
      <meta property="og:image" content="https://msfthub.com/_astro/social.png">
      <script type="application/ld+json">{"@type":"WebSite","image":"https://msfthub.com/_astro/social.png"}</script>
    </head><body><main><h1 id="welcome">Welcome</h1><a href="/guide/#section-one">Read</a></main></body></html>`,
    "guide/index.html": `<!DOCTYPE html><html><body><main><h2 id="section-one">Section</h2><a href="#section-one">Self</a></main></body></html>`,
    "old/index.html": `<!DOCTYPE html><meta http-equiv="refresh" content="0;url=/guide/">`,
  });
  try {
    const res = await verifyBuiltHtmlAnchorsAndAssets(dist);
    assert.equal(res.checkedPages, 2);
    assert.deepEqual(res.errors, []);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("verifyBuiltHtmlAnchorsAndAssets catches missing #fragment ids and missing JSON-LD /social.png images", async () => {
  const dist = makeScratchDist({
    "news/index.html": `<!DOCTYPE html><html><head>
      <script type="application/ld+json">{"@type":"Blog","blogPost":[{"image":"https://msfthub.com/social.png"}]}</script>
    </head><body><main><a href="/guide/#wrong-anchor">Broken hash</a></main></body></html>`,
    "guide/index.html": `<!DOCTYPE html><html><body><main><h2 id="real-anchor">Real</h2></main></body></html>`,
  });
  try {
    const { errors } = await verifyBuiltHtmlAnchorsAndAssets(dist);
    assert.equal(errors.length, 2);
    assert.match(errors.join("\n"), /missing id="#wrong-anchor"/);
    assert.match(errors.join("\n"), /social\.png.*does not exist in dist/);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("verifyBuiltHtmlAnchorsAndAssets names the pages that stay empty until their whole text is read", async () => {
  const page = (body) =>
    `<!DOCTYPE html><html><head><link rel="expect" href="#read" blocking="render"></head><body><main>${body}</main></body></html>`;
  const dist = makeScratchDist({
    "good/index.html": page(
      `<h1>Course</h1><span id="read" hidden></span><article>Long text</article>`,
    ),
    "late/index.html": page(
      `<h1>Course</h1><article>Long text</article><span id="read" hidden></span>`,
    ),
    "without/index.html": page(`<h1>Course</h1><article>Long text</article>`),
  });
  try {
    const { errors } = await verifyBuiltHtmlAnchorsAndAssets(dist);
    assert.deepEqual(errors.sort(), [
      '/late/: the page waits for id="read", which comes after the start of the text',
      '/without/: the page waits for id="read", which it does not have',
    ]);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("a link to a view of the mega diagram is read by the diagram's own rules", async () => {
  const links = (hrefs) =>
    `<!DOCTYPE html><html><body><main>${hrefs.map((href) => `<a href="${href}">x</a>`).join("")}</main></body></html>`;
  const diagram = readFileSync(
    new URL("../../tools/mega-diagram/mega-diagram.html", import.meta.url),
    "utf8",
  );
  const dist = makeScratchDist({
    "certs/mega-diagram/index.html": diagram,
    "good/index.html": links(
      ["open=azure-administrator", "open=AZ-104", "area=security&amp;full"].map(
        (view) => `/certs/mega-diagram/#${view}`,
      ),
    ),
    "bad/index.html": links([
      "/certs/mega-diagram/#open=AZ-999",
      "/certs/mega-diagram/#nowhere",
    ]),
    "empty/index.html": links(["#open=AZ-104"]),
  });
  try {
    const { errors } = await verifyBuiltHtmlAnchorsAndAssets(dist);
    assert.deepEqual(errors.sort(), [
      '/bad/: link "/certs/mega-diagram/#nowhere" to the mega diagram changes nothing',
      '/bad/: link "/certs/mega-diagram/#open=AZ-999" to the mega diagram names AZ-999',
      '/empty/: anchor link "#open=AZ-104" targets missing id="#open=AZ-104" on "/empty/"',
    ]);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("verifyBuiltHtmlAnchorsAndAssets names the pages whose menus nothing opens and the pictures that are missing", async () => {
  const page = (script) =>
    `<html><head><script type="module" src="/_astro/${script}"></script></head><body><main><button class="hs-dropdown-toggle">Share</button></main></body></html>`;
  const dist = makeScratchDist({
    "opens/index.html": page("Button.a1.js"),
    "dead/index.html": page("Other.b2.js"),
    "no-menu/index.html": `<html><body><main><img src="/pictures/a-1-816.webp" srcset="/pictures/a-1-816.webp 816w, /pictures/a-1-1632.webp 1632w"></main></body></html>`,
    "pictures/a-1-816.webp": "",
    "_astro/Button.a1.js": `import"./menus.c3.js";`,
    "_astro/menus.c3.js": `import"./dropdown.d4.js";import"./Button.a1.js";`,
    "_astro/dropdown.d4.js": `window.$hsDropdownCollection=[];`,
    "_astro/Other.b2.js": `import"./gone.e5.js";`,
  });
  try {
    const { errors } = await verifyBuiltHtmlAnchorsAndAssets(dist);
    assert.deepEqual(errors.sort(), [
      "/dead/: has a menu, but no script that opens it",
      '/no-menu/: picture "/pictures/a-1-1632.webp" does not exist in dist/',
    ]);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("redirectsInSitemap names the addresses of the sitemap that only send the visitor on", async () => {
  const loc = (path) => `<url><loc>https://msfthub.com${path}</loc></url>`;
  const dist = makeScratchDist({
    "sitemap-0.xml": `<urlset>${loc("/")}${loc("/certs/guide/")}${loc("/guide/")}</urlset>`,
    "index.html": "<html><body><main>Home</main></body></html>",
    "certs/guide/index.html": "<html><body><main>Guide</main></body></html>",
    "guide/index.html": `<!doctype html><title>Redirecting</title><meta http-equiv="refresh" content="0;url=/certs/guide/">`,
  });
  try {
    assert.deepEqual(await redirectsInSitemap(dist), ["/guide/"]);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("verifyRedirectTargets names the redirects that lead to a missing page or anchor", async () => {
  const dist = makeScratchDist({
    "certs/index.html": `<main><div id="azure"></div></main>`,
    "certs/azure/az-104.md": "# AZ-104",
  });
  try {
    assert.deepEqual(
      await verifyRedirectTargets(dist, [
        "/certs/",
        "/certs/#azure",
        "/certs/azure/az-104.md",
        "https://example.org/elsewhere",
      ]),
      [],
    );
    assert.deepEqual(
      await verifyRedirectTargets(dist, ["/certs/#power", "/gone/#azure"]),
      [
        "a redirect leads to /certs/#power: no such anchor on the page",
        "a redirect leads to /gone/: no such page",
      ],
    );
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("verifyChangeNotices names the pages with a study guide change whose Markdown copy is silent about it", async () => {
  const banner = `<main><div data-guide-change="upcoming">MINOR CHANGE</div></main>`;
  const copy = (code) =>
    `---\ntitle: "T"\n---\n> **MINOR CHANGE · UPCOMING:**\n>\n> [See what changed](/certs/changelog/${code}/)\n\nText.\n`;
  const dist = makeScratchDist({
    "certs/azure/az-104/index.html": banner,
    "certs/azure/az-104.md": copy("az-104"),
    "certs/azure/az-700/index.html": "<main>no change</main>",
    "certs/azure/az-700.md": "Text.",
    "certs/courses/az-104/index.html": banner,
    "certs/courses/az-104.md": '---\ntitle: "T"\n---\nText.\n',
    "certs/security/sc-200/index.html": banner,
    "certs/changelog/az-104/index.html": banner,
  });
  try {
    const { checked, errors } = await verifyChangeNotices(dist);
    assert.equal(checked, 3);
    assert.deepEqual(
      errors.map((error) => error.split(":")[0]),
      ["/certs/security/sc-200.md", "/certs/courses/az-104.md"],
    );
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
