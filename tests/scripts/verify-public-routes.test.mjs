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
