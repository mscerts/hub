import { access, readdir, readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { betaResultsNote } from "../src/utils/beta-results.mjs";
import { examFacts } from "../src/utils/exam-facts.mjs";
import { readExamName } from "../src/utils/exam-name.mjs";
import {
  fromAddress,
  indexModel,
  toAddress,
} from "../tools/mega-diagram/view.mjs";
import { decodeEntities } from "./lib/entities.mjs";

const EXAM_AREAS = [
  "azure",
  "github",
  "aibusiness",
  "dynamics",
  "microsoft365",
  "office",
  "power",
  "security",
];

async function walkHtmlFiles(dir, out = []) {
  for (const ent of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === "pagefind" || ent.name === "_astro") continue;
      await walkHtmlFiles(full, out);
    } else if (ent.name.endsWith(".html")) {
      out.push(full);
    }
  }
  return out;
}

function collectLocalJsonLdImages(value, out = []) {
  if (!value || typeof value !== "object") return out;
  if (Array.isArray(value)) {
    for (const item of value) collectLocalJsonLdImages(item, out);
    return out;
  }
  if (typeof value.image === "string") out.push(value.image);
  else if (Array.isArray(value.image)) {
    for (const img of value.image) {
      if (typeof img === "string") out.push(img);
      else if (img && typeof img.url === "string") out.push(img.url);
    }
  } else if (value.image && typeof value.image.url === "string") {
    out.push(value.image.url);
  }
  for (const child of Object.values(value)) {
    if (child && typeof child === "object")
      collectLocalJsonLdImages(child, out);
  }
  return out;
}

/** Whether one of a page's scripts, or a script that it imports, has the code of the menus (Preline's dropdown). */
function menuScripts(distDir) {
  const known = new Map();
  const reaches = async (name) => {
    if (known.has(name)) return known.get(name);
    known.set(name, false); // Two scripts may import each other.
    const code = await readFile(join(distDir, "_astro", name), "utf8").catch(
      () => "",
    );
    const found =
      code.includes("$hsDropdownCollection") ||
      (await anyOf(
        [...code.matchAll(/["']\.\/([\w.-]+\.js)["']/g)].map(([, to]) => to),
      ));
    known.set(name, found);
    return found;
  };
  const anyOf = async (names) => {
    for (const name of names) if (await reaches(name)) return true;
    return false;
  };
  return anyOf;
}

/** Whether a file of the site exists, asked once per file. */
function fileCheck(distDir) {
  const known = new Map();
  return (path) => {
    if (!known.has(path))
      known.set(
        path,
        access(join(distDir, path)).then(
          () => true,
          () => false,
        ),
      );
    return known.get(path);
  };
}

/** Astro's generated `<meta http-equiv="refresh">` page, which only sends the visitor on. */
const isRedirectStub = (html) =>
  /http-equiv=["']refresh["']/i.test(html) && !/<main\b/i.test(html);

/** The pages that the sitemap lists: [address, HTML]. */
async function* sitemapPages(distDir) {
  const sitemap = await readFile(join(distDir, "sitemap-0.xml"), "utf8");
  for (const [, address] of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const { pathname } = new URL(address);
    if (!pathname.endsWith("/")) continue;
    const file = join(distDir, pathname, "index.html");
    yield [pathname, await readFile(file, "utf8")];
  }
}

/** The pages in the sitemap that tell search engines to leave them out: they belong into its filter in astro.config.mjs. */
export async function hiddenInSitemap(distDir) {
  const found = [];
  for await (const [pathname, html] of sitemapPages(distDir))
    if (/<meta name="robots" content="[^"]*noindex/.test(html))
      found.push(pathname);
  return found;
}

/**
 * The addresses in the sitemap that only send the visitor on. Every page has such a stub at its old address without
 * /certs/ (src/pages/[...slug].astro), and the sitemap leaves them out by folder (`legacyDocsPrefixes` in
 * astro.config.mjs), where a new folder of pages is easily forgotten.
 */
export async function redirectsInSitemap(distDir) {
  const found = [];
  for await (const [pathname, html] of sitemapPages(distDir))
    if (isRedirectStub(html)) found.push(pathname);
  return found;
}

/** The pages whose headings our components write. On the others a writer types them. */
const COMPONENT_HEADINGS = new RegExp(
  `^/(?:contact|certs/(?:${EXAM_AREAS.join("|")}|labs|courses|changelog)/.+)/$`,
);

/** The first heading after the title of a page that skips a level, with the one before it. */
function skippedLevel(html) {
  const text = html.replace(
    /<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,
    "",
  );
  let last = null;
  for (const [, tag, attributes, inner] of text
    .slice(Math.max(0, text.search(/<h1\b/i)))
    .matchAll(/<h([1-6])\b([^>]*)>([\s\S]*?)<\/h\1>/gi)) {
    const level = Number(attributes.match(/\baria-level="(\d)"/)?.[1] ?? tag);
    const name = `h${level} "${inner.replace(/<[^>]+>/g, "").trim()}"`;
    if (last && level > last.level + 1) return `${name} after ${last.name}`;
    last = { level, name };
  }
  return null;
}

/**
 * What a link to a view of the mega diagram gets wrong, or null: its address (`#open=AZ-104`) names no element, so
 * the diagram's own rules read it, with the data that is in the page.
 */
function wrongOnDiagram(page, fragment) {
  const data = page.html.match(/const MODEL = (\{.*\});\r?\n/)?.[1];
  if (!data) return "finds no data in the page";
  page.index ??= indexModel(JSON.parse(data));
  const { view, open, unknown } = fromAddress(page.index, fragment);
  if (unknown.length) return `names ${unknown.join(", ")}`;
  return toAddress(page.index, view, open) ? null : "changes nothing";
}

/**
 * Verify across a built `dist/` tree that:
 * 1. Every internal `#fragment` link resolves to an actual `id="..."` on the target HTML page, or to a view of the
 *    mega diagram.
 * 2. The element a page waits for (`rel="expect"`) comes before the start of its text.
 * 3. A page with a menu loads the script that opens it.
 * 4. Every copy of a picture that a page names was made.
 * 5. The headings that our components write go down one level at a time.
 * 6. Every `https://msfthub.com/...` image referenced in `<meta property="og:image">`,
 *    `<meta name="twitter:image">`, or JSON-LD structured data exists in `dist/`.
 * 7. Every news feed that a page names exists: the one of all news, and on the pages of an exam the feed of that exam.
 */
export async function verifyBuiltHtmlAnchorsAndAssets(
  distDir,
  siteOrigin = "https://msfthub.com",
) {
  const htmlFiles = await walkHtmlFiles(distDir);
  const pageByRoute = new Map();

  for (const file of htmlFiles) {
    const html = await readFile(file, "utf8");
    if (isRedirectStub(html)) continue;
    const rel =
      "/" +
      relative(distDir, file)
        .replace(/\\/g, "/")
        .replace(/(^|\/)index\.html$/, "$1");
    const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    pageByRoute.set(rel, { file, html, ids });
  }

  const errors = [];
  const reachesMenus = menuScripts(distDir);
  const exists = fileCheck(distDir);

  for (const [route, { html }] of pageByRoute) {
    // 1. Check internal `#fragment` links
    for (const m of html.matchAll(/<a\b[^>]*?\bhref="([^"]*#[^"]+)"/gi)) {
      const rawHref = m[1].replaceAll("&amp;", "&");
      if (
        /^(?:https?:)?\/\//i.test(rawHref) &&
        !rawHref.startsWith(siteOrigin)
      ) {
        continue;
      }
      const localRef = rawHref.startsWith(siteOrigin)
        ? rawHref.slice(siteOrigin.length) || "/"
        : rawHref;
      const hashIdx = localRef.indexOf("#");
      if (hashIdx === -1) continue;
      const rawPath = localRef.slice(0, hashIdx).split("?")[0];
      const rawFrag = localRef.slice(hashIdx + 1);
      if (!rawFrag) continue;

      let fragment = rawFrag;
      try {
        fragment = decodeURIComponent(rawFrag);
      } catch {
        // Leave malformed percent-encoding as-is so the id lookup fails explicitly.
      }

      const targetRoute = !rawPath
        ? route
        : rawPath.endsWith("/") || /\.[a-z0-9]+$/i.test(rawPath)
          ? rawPath
          : `${rawPath}/`;
      const target = pageByRoute.get(targetRoute);
      if (!target) {
        errors.push(
          `${route}: anchor link "${rawHref}" targets missing page "${targetRoute}"`,
        );
        continue;
      }
      if (target.ids.has(fragment)) continue;
      if (targetRoute === "/certs/mega-diagram/") {
        const wrong = wrongOnDiagram(target, rawFrag);
        if (wrong)
          errors.push(
            `${route}: link "${rawHref}" to the mega diagram ${wrong}`,
          );
      } else {
        errors.push(
          `${route}: anchor link "${rawHref}" targets missing id="#${fragment}" on "${targetRoute}"`,
        );
      }
    }

    // 2. The browser shows a page once it has read the element that `rel="expect"` names (MainLayout.astro). Without
    // that element, or with it below the text, the reader looks at an empty page until the whole text is there.
    for (const [link] of html.matchAll(/<link\b[^>]*\brel="expect"[^>]*>/gi)) {
      const id = link.match(/\bhref="#([^"]+)"/)?.[1] ?? "";
      const marker = html.indexOf(`id="${id}"`);
      const text = html.search(/<article\b/i);
      if (marker === -1 || (text !== -1 && marker > text))
        errors.push(
          `${route}: the page waits for id="${id}", which ${marker === -1 ? "it does not have" : "comes after the start of the text"}`,
        );
    }

    // 3. A page with a menu loads the script that opens it. The build once left the code out as unused.
    if (html.includes("hs-dropdown-toggle")) {
      const scripts = html.match(/(?<=\/_astro\/)[\w.-]+\.js/g) ?? [];
      if (!(await reachesMenus(scripts)))
        errors.push(`${route}: has a menu, but no script that opens it`);
    }

    // 4. The copies of the pictures exist (src/utils/content-pictures.mjs)
    for (const [path] of html.matchAll(/\/pictures\/[\w.-]+\.webp/g)) {
      if (!(await exists(path)))
        errors.push(`${route}: picture "${path}" does not exist in dist/`);
    }

    // 5. People who use a screen reader move through a page by its headings, and a missing level sounds like a missing
    // section (remark-heading-levels.mjs)
    const skipped = COMPONENT_HEADINGS.test(route) && skippedLevel(html);
    if (skipped) errors.push(`${route}: a heading skips a level: ${skipped}`);

    // 6. Check og:image, twitter:image, and JSON-LD local image URLs
    const assetUrls = [];
    for (const m of html.matchAll(
      /<meta\b[^>]*?(?:property|name)="(?:og:image|twitter:image)"[^>]*?\bcontent="([^"]+)"|<meta\b[^>]*?\bcontent="([^"]+)"[^>]*?(?:property|name)="(?:og:image|twitter:image)"/gi,
    )) {
      assetUrls.push(m[1] ?? m[2]);
    }
    for (const m of html.matchAll(
      /<script\b[^>]*?type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi,
    )) {
      try {
        const data = JSON.parse(m[1]);
        collectLocalJsonLdImages(data, assetUrls);
      } catch {
        errors.push(`${route}: invalid JSON-LD script payload`);
      }
    }

    for (const assetUrl of assetUrls) {
      if (!assetUrl?.startsWith(siteOrigin)) continue;
      const pathname = new URL(assetUrl).pathname;
      try {
        await access(join(distDir, pathname.replace(/^\//, "")));
      } catch {
        errors.push(
          `${route}: metadata/JSON-LD image "${assetUrl}" does not exist in dist/`,
        );
      }
    }

    // 7. The feeds in the head of the page (Meta.astro)
    for (const [link] of html.matchAll(
      /<link\b[^>]*\btype="application\/rss\+xml"[^>]*>/gi,
    )) {
      const address = link.match(/\bhref="([^"]+)"/)?.[1] ?? "";
      if (!(await exists(new URL(address, siteOrigin).pathname)))
        errors.push(`${route}: news feed "${address}" does not exist in dist/`);
    }
  }

  return { checkedPages: pageByRoute.size, errors };
}

/**
 * Every exam page tells the site's search its official exam name (src/utils/search-names.mjs). Without it nobody who
 * searches for that name finds the page: until December 25, 2026 none of the 62 names brought up its page first. Search
 * engines get the name in the page's title (src/utils/page-title.mjs).
 * Reads the pages' sources, so a new exam page is covered the day it is added.
 */
export async function verifyExamSearchNames(distDir, docsDir) {
  const errors = [];
  let checked = 0;
  for (const area of EXAM_AREAS) {
    for (const file of await readdir(join(docsDir, area)).catch(() => [])) {
      if (!file.endsWith(".mdx")) continue;
      const source = await readFile(join(docsDir, area, file), "utf8");
      const examName = readExamName(source);
      if (!examName || /^draft:\s*true\s*$/m.test(source.split("\n---")[0]))
        continue;
      const route = `certs/${area}/${file.slice(0, -4).toLowerCase()}`;
      const html = await readFile(join(distDir, route, "index.html"), "utf8");
      const title = html.match(/data-pagefind-meta="title:([^"]*)"/)?.[1];
      checked++;
      const code = file.slice(0, -4);
      if (!html.includes(`data-pagefind-meta="exam:${code}"`))
        errors.push(
          `/${route}/: the search doesn't get the exam code ${code}, so other pages can stand above it`,
        );
      if (!title || !decodeEntities(title).endsWith(`: ${examName}`))
        errors.push(
          `/${route}/: the search doesn't get the exam name "${examName}" (it gets ${title ? `"${decodeEntities(title)}"` : "none"})`,
        );
      const shown = decodeEntities(html.match(/<title>([^<]*)</)?.[1] ?? "");
      if (!shown.includes(`: ${examName} `))
        errors.push(
          `/${route}/: the page's title "${shown}" doesn't say the exam name "${examName}"`,
        );
    }
  }
  return { checked, errors };
}

/**
 * A page of the archive is marked as a record for the site's search (DocsShell.astro), which then lists it after the
 * pages that still count (src/utils/search-ranking.ts). Until December 29, 2026 the expired beta vouchers of an exam
 * stood above its own page. Outside the archive only a paused offer has the mark.
 */
export async function verifyPastPages(distDir) {
  const errors = [];
  let checked = 0;
  for (const file of await walkHtmlFiles(join(distDir, "certs"))) {
    const html = await readFile(file, "utf8");
    if (!html.includes("data-pagefind-body")) continue;
    const route = relative(distDir, file).replaceAll("\\", "/");
    const past = html.includes('data-pagefind-filter="past:yes"');
    if (past) checked++;
    if (route === "certs/archive/index.html") continue;
    if (route.startsWith("certs/archive/") && !past)
      errors.push(
        `/${route}: an archived page without the mark for the search`,
      );
    if (!/^certs\/(archive|vouchers)\//.test(route) && past)
      errors.push(
        `/${route}: marked as a record for the search, but it is not archived`,
      );
  }
  return { checked, errors };
}

/**
 * Every exam page says which certification the exam leads to, with a link to it (src/utils/exam-facts.mjs), and so does
 * its Markdown copy. Until December 29, 2026 36 of the pages, AZ-104 among them, never named it.
 */
export async function verifyExamFacts(distDir, certifications) {
  const errors = [];
  let checked = 0;
  for (const area of EXAM_AREAS) {
    const folder = join(distDir, "certs", area);
    for (const code of await readdir(folder).catch(() => [])) {
      const facts = examFacts(code.toUpperCase(), certifications);
      const html = await readFile(
        join(folder, code, "index.html"),
        "utf8",
      ).catch(() => "");
      if (facts.length === 0 || !html.includes('id="docs-main"')) continue;
      checked++;
      const shown =
        html.match(/<dl[^>]*data-exam-facts[\s\S]*?<\/dl>/)?.[0] ?? "";
      const copy = await readFile(join(folder, `${code}.md`), "utf8").catch(
        () => "",
      );
      for (const { text, href } of facts[0].values) {
        if (!shown.includes(`href="${href}"`))
          errors.push(
            `/certs/${area}/${code}/: the page doesn't name "${text}"`,
          );
        if (!copy.includes(`[${text}](${href})`))
          errors.push(
            `/certs/${area}/${code}.md: the copy doesn't name "${text}"`,
          );
      }
    }
  }
  return { checked, errors };
}

/**
 * The page of an exam that has just left beta, and its Markdown copy, tell the people who took the beta when their
 * result comes (src/utils/beta-results.mjs).
 */
export async function verifyBetaResults(
  distDir,
  noteOf = (code) => betaResultsNote(code),
) {
  const errors = [];
  let checked = 0;
  for (const area of EXAM_AREAS) {
    const folder = join(distDir, "certs", area);
    for (const code of await readdir(folder).catch(() => [])) {
      const html = await readFile(
        join(folder, code, "index.html"),
        "utf8",
      ).catch(() => "");
      const note = html.includes('id="docs-main"')
        ? noteOf(code.toUpperCase())
        : null;
      if (!note) continue;
      checked++;
      const copy = await readFile(join(folder, `${code}.md`), "utf8").catch(
        () => "",
      );
      if (!html.includes("data-beta-results"))
        errors.push(
          `/certs/${area}/${code}/: the page has no note for the people who took the beta`,
        );
      if (!copy.includes(note[0].text))
        errors.push(
          `/certs/${area}/${code}.md: the copy has no note for the people who took the beta`,
        );
    }
  }
  return { checked, errors };
}

/**
 * A page with the banner of a study guide change says the same at the top of its Markdown copy, which assistants
 * read in place of the page (guideChangeMarkdown in src/utils/guide-change.mjs). The change page has no copy.
 */
export async function verifyChangeNotices(distDir) {
  const errors = [];
  let checked = 0;
  for (const folder of [...EXAM_AREAS, "courses"]) {
    const pages = await readdir(join(distDir, "certs", folder), {
      withFileTypes: true,
    }).catch(() => []);
    for (const page of pages.filter((entry) => entry.isDirectory())) {
      const route = `certs/${folder}/${page.name}`;
      const html = await readFile(join(distDir, route, "index.html"), "utf8");
      if (!/\bdata-guide-change="/.test(html)) continue;
      checked++;
      const copy = await readFile(join(distDir, `${route}.md`), "utf8").catch(
        () => "",
      );
      const code = page.name.toLowerCase();
      if (
        !/\n---\n> \*\*/.test(copy) ||
        !copy.includes(`> [See what changed](/certs/changelog/${code}/)`)
      )
        errors.push(
          `/${route}.md: the copy doesn't tell of the study guide change that the page shows`,
        );
    }
  }
  return { checked, errors };
}

/** Every page that a redirect leads to exists, and so does the anchor when the redirect names one ("/certs/#azure"). */
export async function verifyRedirectTargets(distDir, targets) {
  const errors = [];
  for (const target of new Set(targets)) {
    if (!target.startsWith("/")) continue;
    const [path, anchor] = target.split("#");
    const file = path.endsWith("/") ? `${path}index.html` : path;
    const page = await readFile(join(distDir, file), "utf8").catch(() => null);
    if (page === null) errors.push(`a redirect leads to ${path}: no such page`);
    else if (anchor && !page.includes(`id="${anchor}"`))
      errors.push(`a redirect leads to ${target}: no such anchor on the page`);
  }
  return errors;
}

export async function verifyPublicRoutes(
  distDir = fileURLToPath(new URL("../dist", import.meta.url)),
  docsDir = fileURLToPath(new URL("../src/content/docs", import.meta.url)),
) {
  const read = (p) => readFile(join(distDir, p), "utf8");
  const [index, sitemap, redirects] = await Promise.all([
    read("certs/index.html"),
    read("sitemap-0.xml"),
    read("_redirects"),
  ]);
  assert.match(index, /Microsoft Exam Study Materials/);
  for (const area of EXAM_AREAS) {
    assert.match(
      index,
      new RegExp(`href="/certs/${area}/[^"/]+/"`),
      `missing ${area} exam listing`,
    );
  }
  assert.doesNotMatch(sitemap, /<loc>[^<]*\/(?:wiki|wiki-next)\//);
  assert.doesNotMatch(sitemap, /<loc>[^<]*\/certs\/guide\/markdown\//);
  assert.deepEqual(
    await redirectsInSitemap(distDir),
    [],
    "the sitemap lists addresses that only redirect: is a new folder missing in legacyDocsPrefixes of astro.config.mjs?",
  );
  assert.deepEqual(
    await hiddenInSitemap(distDir),
    [],
    "the sitemap lists pages that tell search engines to leave them out: add them to its filter in astro.config.mjs",
  );
  const rules = new Map(
    redirects
      .trim()
      .split("\n")
      .map((line) => line.split(/\s+/).slice(0, 2)),
  );
  for (const [source, target] of [
    ["/azure/az-104/", "/certs/azure/az-104/"],
    ["/azure/az-104.md", "/certs/azure/az-104.md"],
    ["/wiki/azure/az-104.md", "/certs/azure/az-104.md"],
    ["/wiki/", "/certs/"],
    ["/vouchers/ab650beta/", "/certs/archive/vouchers/ab650beta/"],
  ])
    assert.equal(rules.get(source), target, source);
  assert.ok(
    rules.size <= 2000,
    "Cloudflare Pages permits at most 2000 static redirects",
  );
  assert.deepEqual(await verifyRedirectTargets(distDir, rules.values()), []);
  for (const [, href] of index.matchAll(/href="(\/certs\/[^"?#]+\/)"/g)) {
    await access(join(distDir, `${href.replace(/^\//, "")}index.html`));
  }

  const { checkedPages, errors } =
    await verifyBuiltHtmlAnchorsAndAssets(distDir);
  assert.deepEqual(errors, []);
  const names = await verifyExamSearchNames(distDir, docsDir);
  assert.deepEqual(names.errors, []);
  assert.ok(names.checked > 0, "no exam page with an official exam name");
  const past = await verifyPastPages(distDir);
  assert.deepEqual(past.errors, []);
  assert.ok(past.checked > 0, "no page is marked as a record for the search");
  const { certifications } = JSON.parse(
    await readFile(
      new URL("../src/data_files/learn-exams.json", import.meta.url),
      "utf8",
    ),
  );
  const facts = await verifyExamFacts(distDir, certifications);
  assert.deepEqual(facts.errors, []);
  assert.ok(facts.checked > 0, "no exam page names its certification");
  const betaResults = await verifyBetaResults(distDir);
  assert.deepEqual(betaResults.errors, []);
  const notices = await verifyChangeNotices(distDir);
  assert.deepEqual(notices.errors, []);

  console.log(
    `Verified exam index, sitemap exclusions, ${checkedPages} HTML pages' anchors/assets, the exam names of ${names.checked} pages for the search, the certifications on ${facts.checked} exam pages, the study guide changes in ${notices.checked} Markdown copies, and ${rules.size} deployment redirects.`,
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await verifyPublicRoutes();
}
