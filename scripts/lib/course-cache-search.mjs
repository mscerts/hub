/**
 * The search over the cache (docs/course-search.md): every page that learnsync knows, the documentation and the
 * training modules of Microsoft Learn and GitHub Docs, ranked by how well its words fit a skill. It asks no site
 * anything.
 *
 * The candidate generator (course-candidates.mjs) searches the same cache, but it is strict: a page needs most of the
 * skill's words, a title in the catalog and a documentation area that the exam's course uses. That keeps its shortlist
 * clean, and it is how nearly every page that the empty skills of the courses needed was lost. This search has no such
 * conditions: it only ranks, and the judge decides. It also
 *   - finds the pages of which learnsync has the address only (Power BI, Teams, Purview, Power Apps, Copilot, ...): the
 *     address of a page says nearly as much as its title, and so do the sidebar groups it stands in,
 *   - takes the search phrases of a model besides the skill's own words, because a page often uses other words.
 * Pure: no I/O.
 */

import { LexicalIndex, queryTerms } from "./course-lexical.mjs";
import { githubTitle } from "./course-page.mjs";
import { githubKey } from "./course-search.mjs";

/** How many pages one question returns: enough for the lists to be put together (course-search.mjs, fuseHits). */
const PAGES_PER_QUESTION = 80;

// command references and the documentation for Microsoft's partners: a course does not list them
const LEFT_OUT = /^\/(cli|partner-center|services-hub)\//;

const GITHUB_DOCS = "https://docs.github.com/";

const wordsOf = (path) => path.replace(/[/_-]+/g, " ").trim();
const lastPart = (path) => path.slice(path.lastIndexOf("/") + 1);

/** The words of the sidebar groups a page stands in ("Meetings", "Audio conferencing"), at its first place. */
function sidebarGroups(docsToc) {
  const groups = new Map();
  for (const toc of docsToc?.tocs ?? [])
    for (const group of toc?.groups ?? []) {
      const words = [group.title].flat().filter(Boolean).join(" ");
      if (!words) continue;
      for (const page of [group.landing, ...(group.pages ?? [])])
        if (page && !groups.has(page)) groups.set(page, words);
    }
  return groups;
}

/**
 * Where a page of GitHub Docs stands. The catalog leaves the language and the edition out of the address; `versions`
 * says which editions have the page ("fpt" the general one, "ghec" Enterprise Cloud, "ghes" Enterprise Server). Null
 * for a page that only Enterprise Server has. A row without `versions` is `unconfirmed`: its page may exist in the
 * Enterprise Cloud edition only, under another address.
 */
function githubAddress({ url, versions }) {
  const path = url.slice(GITHUB_DOCS.length).replace(/\/+$/, "");
  if (!path) return null;
  if (!Array.isArray(versions))
    return { path: `/en/${path}`, unconfirmed: true };
  if (versions.includes("fpt")) return { path: `/en/${path}` };
  return versions.includes("ghec")
    ? { path: `/en/enterprise-cloud@latest/${path}` }
    : null;
}

/** The pages for a question, best first. */
const ask = (index, { text, context = "" }, describe) =>
  index
    .search(queryTerms(text, { context }), {
      limit: PAGES_PER_QUESTION,
      scan: Infinity,
    })
    .hits.map(({ id }) => ({ key: id, path: id, ...describe(id) }));

/**
 * The two searches of the cache: { learn, github }, each with `search({ text, context })`, which returns the pages for
 * one question, best first: [{ key, path, title, ... }]. A page that learnsync has no title for has the title "".
 *   pools     docMeta and modules of buildPools (course-candidates.mjs)
 *   docPaths  every live Learn path (docs-urls.txt), also those without a title
 *   docs      the rows of docs-catalog.json, which also hold the pages of GitHub Docs
 *   docsToc   docs-toc.json: the groups of the sidebars, and the titles they give to pages (`titles`)
 */
export function buildCacheSearch({
  pools,
  docPaths = null,
  docs = null,
  docsToc = null,
}) {
  const groups = sidebarGroups(docsToc);
  const sidebarTitles = new Map(Object.entries(docsToc?.titles ?? {}));

  const learn = new LexicalIndex();
  const titles = new Map();
  for (const [path, page] of pools.docMeta) {
    if (LEFT_OUT.test(path)) continue;
    titles.set(path, page.title);
    learn.add(path, [
      { text: page.title, weight: 3, phrase: true },
      { text: page.description, weight: 1 },
      { text: wordsOf(path), weight: 1.5 },
      { text: groups.get(path), weight: 1 },
    ]);
  }
  for (const path of docPaths ?? []) {
    if (titles.has(path) || LEFT_OUT.test(path)) continue;
    titles.set(path, sidebarTitles.get(path) ?? "");
    learn.add(path, [
      {
        text: titles.get(path) || wordsOf(lastPart(path)),
        weight: 3,
        phrase: true,
      },
      { text: wordsOf(path), weight: 1.5 },
      { text: groups.get(path), weight: 1.5 },
    ]);
  }
  for (const [path, module] of pools.modules) {
    titles.set(path, module.title);
    learn.add(path, [
      { text: module.title, weight: 3, phrase: true },
      { text: module.units.join(" "), weight: 1 },
      { text: wordsOf(lastPart(path)), weight: 1.5 },
    ]);
  }
  learn.finalize();

  const github = new LexicalIndex();
  const githubPages = new Map();
  for (const row of docs ?? []) {
    if (!row.url?.startsWith(GITHUB_DOCS)) continue;
    const page = githubAddress(row);
    if (!page || githubPages.has(page.path)) continue;
    githubPages.set(page.path, {
      ...page,
      key: githubKey(page.path),
      title: githubTitle(row.title),
      intro: row.description ?? "",
      headings: [],
    });
    github.add(page.path, [
      { text: row.title, weight: 3, phrase: true },
      { text: row.description, weight: 1 },
      { text: wordsOf(githubKey(page.path).slice("/en/".length)), weight: 1.5 },
    ]);
  }
  github.finalize();

  return {
    learn: {
      search: (question) =>
        ask(learn, question, (path) => ({ title: titles.get(path) })),
    },
    github: {
      search: (question) =>
        ask(github, question, (path) => githubPages.get(path)),
    },
  };
}
