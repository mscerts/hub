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
  hiddenInSitemap,
  redirectsInSitemap,
  verifyBetaResults,
  verifyBuiltHtmlAnchorsAndAssets,
  verifyChangeNotices,
  verifyExamFacts,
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

test("verifyBuiltHtmlAnchorsAndAssets names the exam, lab and contact pages with a heading that skips a level", async () => {
  const page = (inner) =>
    `<!DOCTYPE html><html><body><h3>Menu</h3><main>${inner}</main></body></html>`;
  const dist = makeScratchDist({
    "certs/azure/az-104/index.html": page(
      "<h1>AZ-104</h1><h2>Get Started</h2><template><h6>x</h6></template><h2>Resources</h2><h3>Text</h3><h2>MeasureUp</h2>",
    ),
    "certs/azure/az-305/index.html": page(
      '<h1>AZ-305</h1><h3 class="m-0">Get <b>Started</b></h3><h5>x</h5>',
    ),
    "certs/labs/azure/az-104/index.html": page(
      "<h1>Labs</h1><h2 hidden>Applied Skills</h2><h4>One</h4>",
    ),
    "certs/changelog/az-104/index.html": page(
      '<h1>Changes</h1><h3 aria-level="2">What changed</h3><h4 aria-level="3" id="x">Area</h4>',
    ),
    "contact/index.html": page("<h1>Contact us</h1><h3>Contribution</h3>"),
    // what a writer types is not checked
    "certs/guide/x/index.html": page("<h1>Guide</h1><h3>Sources</h3>"),
  });
  try {
    const { errors } = await verifyBuiltHtmlAnchorsAndAssets(dist);
    assert.deepEqual(errors.sort(), [
      '/certs/azure/az-305/: a heading skips a level: h3 "Get Started" after h1 "AZ-305"',
      '/certs/labs/azure/az-104/: a heading skips a level: h4 "One" after h2 "Applied Skills"',
      '/contact/: a heading skips a level: h3 "Contribution" after h1 "Contact us"',
    ]);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("verifyBuiltHtmlAnchorsAndAssets names the pages whose news feed is missing", async () => {
  const page = (...feeds) =>
    `<html><head>${feeds.map((feed) => `<link rel="alternate" type="application/rss+xml" title="News" href="${feed}">`).join("")}</head><body><main>Text</main></body></html>`;
  const dist = makeScratchDist({
    "news/rss": "<rss/>",
    "news/feeds/exam/az-104.xml": "<rss/>",
    "certs/azure/az-104/index.html": page(
      "https://msfthub.com/news/rss",
      "https://msfthub.com/news/feeds/exam/az-104.xml",
    ),
    "certs/azure/az-305/index.html": page(
      "https://msfthub.com/news/feeds/exam/az-305.xml",
    ),
  });
  try {
    const { errors } = await verifyBuiltHtmlAnchorsAndAssets(dist);
    assert.deepEqual(errors, [
      '/certs/azure/az-305/: news feed "https://msfthub.com/news/feeds/exam/az-305.xml" does not exist in dist/',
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

test("hiddenInSitemap names the pages of the sitemap that search engines are told to leave out", async () => {
  const loc = (path) => `<url><loc>https://msfthub.com${path}</loc></url>`;
  const page = (head) =>
    `<html><head>${head}</head><body><main>Text</main></body></html>`;
  const dist = makeScratchDist({
    "sitemap-0.xml": `<urlset>${loc("/")}${loc("/news/tag/ai/")}</urlset>`,
    "index.html": page(`<meta name="robots" content="max-snippet:200">`),
    "news/tag/ai/index.html": page(
      `<meta name="robots" content="noindex, follow">`,
    ),
  });
  try {
    assert.deepEqual(await hiddenInSitemap(dist), ["/news/tag/ai/"]);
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

test("verifyExamFacts names the exam pages and the copies that don't say which certification the exam leads to", async () => {
  const cert = (exam) => ({
    slug: `cert-${exam.toLowerCase()}`,
    title: `Certification of ${exam}`,
    exams: [exam],
  });
  const address = (code) =>
    `https://learn.microsoft.com/credentials/certifications/cert-${code}/?WT.mc_id=studentamb_165290`;
  const page = (code) =>
    `<main id="docs-main"><dl class="x" data-exam-facts><dd><a href="${address(code)}">x</a></dd></dl></main>`;
  const copy = (code) =>
    `- Certification: [Certification of ${code.toUpperCase()}](${address(code)})\n\nText.\n`;
  const dist = makeScratchDist({
    "certs/azure/az-104/index.html": page("az-104"),
    "certs/azure/az-104.md": copy("az-104"),
    // the certification only stands somewhere in the text
    "certs/azure/az-700/index.html": `<main id="docs-main"><a href="${address("az-700")}">x</a></main>`,
    "certs/azure/az-700.md": "Text.",
    // no certification on Learn: a potential exam
    "certs/azure/dp-1000/index.html": '<main id="docs-main">x</main>',
    // the redirect of an old address is not a page
    "certs/azure/az-204/index.html": "<title>Redirecting</title>",
  });
  try {
    const { checked, errors } = await verifyExamFacts(
      dist,
      ["AZ-104", "AZ-204", "AZ-700"].map(cert),
    );
    assert.equal(checked, 2);
    assert.deepEqual(errors, [
      `/certs/azure/az-700/: the page doesn't name "Certification of AZ-700"`,
      `/certs/azure/az-700.md: the copy doesn't name "Certification of AZ-700"`,
    ]);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("verifyBetaResults names the exams that have just left beta without the note for their beta takers", async () => {
  const words = (code) => `${code} left beta on December 28, 2026.`;
  const dist = makeScratchDist({
    "certs/azure/az-401/index.html":
      '<main id="docs-main"><div data-beta-results>x</div></main>',
    "certs/azure/az-401.md": `> **${words("AZ-401")}** Text.\n`,
    "certs/github/gh-700/index.html": '<main id="docs-main">x</main>',
    "certs/github/gh-700.md": "Text.\n",
    "certs/azure/az-104/index.html": '<main id="docs-main">x</main>',
    "certs/azure/az-104.md": "Text.\n",
  });
  try {
    const { checked, errors } = await verifyBetaResults(dist, (code) =>
      code === "AZ-104" ? null : [{ text: words(code), strong: true }],
    );
    assert.equal(checked, 2);
    assert.deepEqual(errors, [
      "/certs/github/gh-700/: the page has no note for the people who took the beta",
      "/certs/github/gh-700.md: the copy has no note for the people who took the beta",
    ]);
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
