/**
 * The search of the course tooling (docs/course-search.md): it looks for pages for every skill of a study guide and
 * adds them to the shortlist of the candidate generator.
 *
 * The generator (course-candidates.mjs) only takes a page that shares most of a skill's words. That loses the page
 * that says the same thing in other words, the page of an area that learnsync has no titles for, and GitHub Docs
 * altogether. This step ranks everything the cache knows (course-cache-search.mjs) and, for the skills that still end
 * up without a page that covers them (the gap round), also asks the sites' own searches (course-live-search.mjs).
 *
 * What a search finds is a page that exists, nothing more: the judge decides whether it belongs. No AI is part of this
 * code, and it is pure: the searches are passed in, and a page whose text the cache lacks is named in the report
 * (`unread`), for the caller to read and to merge again with it (`pages`).
 */

import { auditBuiltCourse } from "./course-build.mjs";
import { docFamily, hardFilter } from "./course-candidates.mjs";
import { OTHER_SITES, eachPick } from "./course-format.mjs";
import { termCoverage } from "./course-lexical.mjs";

/**
 * How many pages of each site a skill gets: in the first round, and in a gap round (skills that no page covers). Measured on
 * the skills that the word search had left empty (docs/course-search.md): below that the right page is often missing,
 * above it a longer list hardly brings another one.
 */
export const SEARCH_LIMITS = Object.freeze({
  first: Object.freeze({ learn: 10, github: 15 }),
  gaps: Object.freeze({ learn: 30, github: 30 }),
});

/** Questions to the sites at the same time. Microsoft Learn turns down a client that asks much more than that. */
export const SEARCH_LANES = 3;

const RANK_CONSTANT = 20;
// a page of a documentation area that the exam's own course uses counts this much more (docs/course-search.md)
const OWN_AREA = 1.5;
const MAX_QUERY_CHARS = 300;
const MAX_SENTENCES = 3;
const MAX_HEADINGS = 8;
const MAX_LEARN_HEADINGS = 2;
const SENTENCE_CHARS = [30, 280];

// Learn areas that are not pages a course can pick (paths, courses, certifications, questions and answers, ...)
const NOT_PAGES =
  /^\/(training|credentials|shows|answers|events|users|collections|community|assessments|samples|legal|contribute|lifecycle)(\/|$)/;

const round2 = (n) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------------------
// What is asked
// ---------------------------------------------------------------------------

/** The questions for the cache: the skill with its skill group as context, and the search phrases a model gave. */
export const cacheQuestions = (task, phrases = []) => [
  { text: task.text, context: task.group ?? "" },
  ...phrases.map((text) => ({ text })),
];

const cut = (query) =>
  query.replace(/\s+/g, " ").trim().slice(0, MAX_QUERY_CHARS);

const questions = (list) => [...new Set(list.map(cut))].filter(Boolean);

/**
 * The questions for Microsoft Learn's own search. The skill's wording, the wording with the name of the exam and with
 * the skill group (a skill often names no product: "Configure settings for sharing"), and the search phrases.
 */
export const learnQueries = (task, exam, phrases = []) =>
  questions([
    task.text,
    ...(exam?.name ? [`${exam.name}: ${task.text}`] : []),
    ...(task.group ? [`${task.group}: ${task.text}`] : []),
    ...phrases,
  ]);

/** The questions for GitHub Docs' search, which compares words: the name of the exam only adds noise there. */
export const githubQueries = (task, phrases = []) =>
  questions([
    task.text,
    ...(task.group ? [`${task.group} ${task.text}`] : []),
    ...phrases,
  ]);

/** Whether the course of an exam may list GitHub Docs pages (course-format.mjs decides it, not this file). */
export const wantsGithub = (code) => OTHER_SITES.github.allows({ code });

/** What a GitHub Docs page is known by, whichever edition its address names. */
export const githubKey = (path) =>
  path.replace(/^\/en\/enterprise-cloud@latest\//, "/en/");

/** The documentation areas that a finished course uses more than once: what the exam is about. */
export function familiesOf(course) {
  const count = new Map();
  for (const { pick } of eachPick(course))
    if (pick.target.kind === "docs") {
      const family = docFamily(pick.target.path);
      count.set(family, (count.get(family) ?? 0) + 1);
    }
  return [...count]
    .filter(([, n]) => n > 1)
    .map(([family]) => family)
    .sort();
}

/** Runs `work` for every item, `lanes` at a time. */
async function inLanes(items, lanes, work) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(lanes, items.length) }, async () => {
      while (next < items.length) await work(items[next++]);
    }),
  );
}

/**
 * Searches for every task: in the `cache` ({ learn, github }, course-cache-search.mjs) and, when `live` is given, on
 * the sites as well ({ learn, github }, course-live-search.mjs). GitHub Docs are searched only for an exam whose
 * course may list them. `phrases` is a Map (task key -> search phrases), `families` the exam's own documentation
 * areas. Returns
 *   { found: Map(task key -> { learn: [hit], github: [hit] }), asked, failed: [{ site, task, query, error }] }
 * `asked` counts the questions to the sites. One that still fails after its retries is in `failed`, and a site that
 * is too busy is not asked any further: for those skills only the cache has answered.
 */
export async function searchTasks({
  tasks,
  exam,
  cache,
  live = null,
  phrases = new Map(),
  families = [],
  lanes = SEARCH_LANES,
}) {
  const sites = wantsGithub(exam.code) ? ["learn", "github"] : ["learn"];
  const jobs = [];
  if (live)
    for (const task of tasks) {
      const extra = phrases.get(task.key) ?? [];
      for (const site of sites)
        for (const query of site === "learn"
          ? learnQueries(task, exam, extra)
          : githubQueries(task, extra))
          jobs.push({ site, task: task.key, query, hits: [] });
    }
  const failed = [];
  const busy = new Set();
  await inLanes(jobs, lanes, async (job) => {
    const { site, task, query } = job;
    if (busy.has(site)) {
      failed.push({ site, task, query, error: "not asked: too busy" });
      return;
    }
    try {
      job.hits = await live[site].search(query);
    } catch (error) {
      if (error?.status === 429) busy.add(site);
      failed.push({
        site,
        task,
        query,
        error: error?.message ?? String(error),
      });
    }
  });

  const own = new Set(families);
  const weigh = (hit) => (own.has(docFamily(hit.path)) ? OWN_AREA : 1);
  const found = new Map(
    tasks.map((task) => {
      const asked = cacheQuestions(task, phrases.get(task.key));
      const of = (site) =>
        sites.includes(site)
          ? fuseHits(
              [
                // the sites first: they know the address and the text of a page better than the cache
                ...jobs
                  .filter((job) => job.task === task.key && job.site === site)
                  .map((job) => job.hits),
                ...asked.map((question) => cache[site].search(question)),
              ],
              weigh,
            )
          : [];
      return [task.key, { learn: of("learn"), github: of("github") }];
    }),
  );
  return { found, asked: jobs.length, failed };
}

// ---------------------------------------------------------------------------
// Putting the answers together
// ---------------------------------------------------------------------------

/**
 * One list out of several: a page counts for its place in every list it is on (reciprocal rank fusion), so a page
 * that two questions find comes before one that a single question put a little higher. `weigh(hit)` multiplies what a
 * page has collected. What is known about a page is what the first list says, plus the texts of the others.
 */
export function fuseHits(lists, weigh = () => 1) {
  const all = new Map();
  for (const list of lists)
    list.forEach((hit, place) => {
      const score = 1 / (RANK_CONSTANT + place + 1);
      const known = all.get(hit.key);
      if (!known) {
        all.set(hit.key, {
          score,
          hit: { ...hit, ...(hit.texts ? { texts: [...hit.texts] } : {}) },
        });
        return;
      }
      known.score += score;
      for (const text of hit.texts ?? [])
        if (!known.hit.texts?.includes(text))
          known.hit.texts = [...(known.hit.texts ?? []), text];
      // the general edition's address wins over the Enterprise Cloud one, when the site itself gave it
      if (hit.path === hit.key && !hit.unconfirmed) known.hit.path = hit.path;
    });
  return [...all.values()]
    .map((entry) => ({ ...entry, score: entry.score * weigh(entry.hit) }))
    .sort((a, b) => b.score - a.score || (a.hit.key < b.hit.key ? -1 : 1))
    .map(({ hit }) => hit);
}

/** Markdown (or a search hit's HTML) as the words a reader sees. */
export const plain = (line) =>
  String(line ?? "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/[*`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** The `count` items that fit the skill best, in the order of the page. */
const closest = (items, count) =>
  [...items]
    .sort((a, b) => b.score - a.score || a.place - b.place)
    .slice(0, count)
    .sort((a, b) => a.place - b.place);

/**
 * What a judge may quote from the text of a page (all of it, or the parts a search returned): the opening sentence
 * when the text has the top of the page, and the headings and sentences closest to the skill, in the order of the
 * page. A judge who only sees a title has to guess what the page says.
 */
export function excerptsOf(texts, taskText) {
  const headings = [];
  const sentences = [];
  const fits = (text) => termCoverage(taskText, text, { emptyIs: 0 });
  for (const text of texts ?? []) {
    let title = null; // the first heading of a text is the title of the page
    let opening = false; // right below the title: what the page is about
    for (const line of String(text)
      .replace(/```[\s\S]*?(```|$)/g, "")
      .split(/\r?\n/)) {
      const heading = /^#{1,6}\s+(.*)$/.exec(line);
      if (heading) {
        const words = plain(heading[1]);
        if (title === null) title = words;
        else if (
          words &&
          words !== title &&
          !headings.some((h) => h.text === words)
        )
          headings.push({
            text: words,
            place: headings.length,
            score: fits(words),
          });
        opening = words === title;
        continue;
      }
      if (/^\s*[|>]/.test(line)) continue; // tables and note boxes
      for (const part of plain(
        line.replace(/^\s*(?:[-*+]|(?:\d+\.)+)\s+/, ""),
      ).split(/(?<=[.!?])\s+(?=[A-Z0-9])/)) {
        if (part.length < SENTENCE_CHARS[0] || part.length > SENTENCE_CHARS[1])
          continue;
        if (/[:;,]$/.test(part)) continue; // the start of a list
        if (sentences.some((s) => s.text === part)) continue;
        // the item of a list or a label says less than a whole sentence
        const whole = /[.!?]["')]?$/.test(part);
        sentences.push({
          text: part,
          place: sentences.length,
          first: opening && whole,
          score: fits(part) * (whole ? 1 : 0.5),
        });
        if (whole) opening = false;
      }
    }
  }
  const first = sentences.find((s) => s.first);
  return [
    ...(first ? [{ where: "opening of the page", text: first.text }] : []),
    ...closest(headings, MAX_LEARN_HEADINGS).map(({ text }) => ({
      where: "heading on the page",
      text,
    })),
    ...closest(
      sentences.filter((s) => s !== first),
      MAX_SENTENCES,
    ).map(({ text }) => ({ where: "text of the page", text })),
  ];
}

// ---------------------------------------------------------------------------
// From a hit to a candidate
// ---------------------------------------------------------------------------

/** The title and description that learnsync's catalog has for a Learn page; null for a page it has no text for. */
const catalogPage = (path, pools) => {
  const page = pools.docMeta.get(path);
  return page && !page.fromLink ? page : null;
};

const isModulePath = (path) => /^\/training\/modules\/[^/]+/.test(path);

/**
 * Whether somebody has to look at the page itself before a judge can say anything about it: a Learn page of which the
 * cache has the address only, and a GitHub Docs page that no search of the site has confirmed.
 */
const isUnread = (hit, site, pools) =>
  site === "github"
    ? hit.unconfirmed === true
    : !isModulePath(hit.path) &&
      !NOT_PAGES.test(hit.path) &&
      !hit.texts?.length &&
      !catalogPage(hit.path, pools);

/**
 * The reason a page is not worth reading: its address, or the title it has in a sidebar, already says that it is a
 * generated reference page, a list of questions, an article for one country and so on. Null when it has to be read. A
 * page that has moved or is missing in the address list is read, because the site leads to the page it is now.
 */
const ruledOut = (hit, pools) =>
  hardFilter(
    { kind: "docs", path: hit.path, title: hit.title },
    { ...pools, docPaths: null, movedFrom: new Set() },
  );

/** A page of Microsoft Learn as a candidate, or { dropped: reason }. */
function learnCandidate(hit, { pools, families }) {
  const parts = hit.path.split("/").filter(Boolean);
  if (isModulePath(hit.path)) {
    // a module is placed as a whole, whichever of its units a search found
    const path = `/${parts.slice(0, 3).join("/")}`;
    if (pools.removed.has(path)) return { dropped: "removed" };
    const module = pools.modules.get(path);
    if (!module) return { dropped: "not-in-cache" };
    const reason = hardFilter(
      { kind: "module", path, title: module.title },
      pools,
    );
    if (reason) return { dropped: reason };
    return {
      target: { kind: "module", path },
      title: module.title,
      source: "P4",
      unitSig: module.unitSig,
    };
  }
  if (NOT_PAGES.test(hit.path) || parts.length < 2)
    return { dropped: "not-a-page" };
  const title = catalogPage(hit.path, pools)?.title || hit.title;
  // a page that the site has shown but the address list does not have is new, or in an area the list does not cover;
  // the check of the addresses (course-gates.mjs --urls, course-publish.mjs) has the last word
  const shown = hit.page || hit.texts?.length > 0;
  const reason = hardFilter(
    { kind: "docs", path: hit.path, title },
    shown ? { ...pools, docPaths: null } : pools,
  );
  if (reason) return { dropped: reason };
  if (!title) return { dropped: "no-title" };
  const family = docFamily(hit.path);
  return {
    target: { kind: "docs", path: hit.path },
    title,
    source: "P4",
    family,
    ...(families.size > 0 && !families.has(family)
      ? { foreignFamily: true }
      : {}),
  };
}

/** A page of GitHub Docs as a candidate. */
const githubCandidate = (hit) => ({
  target: { kind: "github", path: hit.path },
  title: hit.title,
  source: "P6",
});

const said = (description) =>
  description ? [{ where: "page description", text: description }] : [];

/** What a judge may quote from a page that was read on its site (readPages of course-page.mjs, with its Markdown). */
export const pageExcerpts = ({ description, markdown }, taskText) => [
  ...said(description),
  ...excerptsOf(markdown ? [markdown] : [], taskText),
];

const excerptsFor = (hit, site, task) =>
  hit.page
    ? pageExcerpts(hit.page, task.text)
    : site === "learn"
      ? excerptsOf(hit.texts, task.text)
      : [
          ...said(hit.intro),
          ...hit.headings
            .slice(0, MAX_HEADINGS)
            .map((text) => ({ where: "heading on the page", text })),
        ];

/** What a hit becomes once its page was read on the site; null when there is no such page any more. */
const withPage = (hit, page) =>
  page === null
    ? null
    : !page || page instanceof Error
      ? hit
      : { ...hit, path: page.path, title: page.title, page };

/**
 * Adds what the searches found to a candidates file. A page the task already has is marked `alsoFound`; every other
 * page is added after the task's candidates, as `P4` (Microsoft Learn) or `P6` (GitHub Docs), with the text the judge
 * may quote (`excerpts`). `judged` holds the "<task>|<path>" pairs that a judge has already decided: they are not
 * offered again. With `onlyNew` the result has only the added pages.
 *
 * `pages` is a Map (path -> page | null | Error, readPages of course-page.mjs) of the pages that were read on the site.
 * `report.unread` lists those that should be and are not there yet. With `holdUnread` such a page keeps its place in
 * the list: read them and merge again until none is left. Without it nobody is going to read them, and the next page
 * takes the place of one that has no title.
 * Returns { candidates, report }; every task stays in the file, also one that nothing was found for.
 */
export function mergeFound({
  candidates,
  found,
  pools,
  limits = SEARCH_LIMITS.first,
  judged = new Set(),
  pages = new Map(),
  holdUnread = false,
  onlyNew = false,
}) {
  const families = new Set(candidates.exam?.families ?? []);
  const unread = new Set();
  const report = {
    tasks: candidates.tasks.length,
    found: 0,
    alreadyCandidates: 0,
    alreadyJudged: 0,
    added: 0,
    addedByKind: { docs: 0, module: 0, github: 0 },
    tasksWithNew: 0,
    tasksWithoutCandidates: [],
    dropped: {},
  };
  const tasks = candidates.tasks.map((task) => {
    const existing = task.candidates.map((c) => ({ ...c }));
    const byPath = new Map(existing.map((c) => [c.target.path, c]));
    // a module counts as there when one of its units is
    for (const c of existing)
      if (c.target.kind === "unit") {
        const module = c.target.path.split("/").slice(0, 4).join("/");
        if (!byPath.has(module)) byPath.set(module, c);
      }
    const hits = found.get(task.key) ?? { learn: [], github: [] };
    const added = [];
    const drop = (reason) => {
      report.dropped[reason] = (report.dropped[reason] ?? 0) + 1;
    };
    for (const site of ["learn", "github"]) {
      const seen = new Set();
      for (const each of hits[site]) {
        if (seen.size >= limits[site]) break;
        if (judged.has(`${task.key}|${each.path}`)) {
          report.alreadyJudged++;
          continue;
        }
        let hit = each;
        if (isUnread(hit, site, pools)) {
          const reason = site === "learn" ? ruledOut(hit, pools) : null;
          if (reason) {
            drop(reason);
            continue;
          }
          if (!pages.has(hit.path)) {
            unread.add(hit.path);
            if (holdUnread) {
              seen.add(hit.path);
              continue;
            }
          }
          hit = withPage(hit, pages.get(hit.path));
        }
        const candidate = !hit
          ? { dropped: "gone" }
          : site === "learn"
            ? learnCandidate(hit, { pools, families })
            : githubCandidate(hit);
        if (candidate.dropped) {
          drop(candidate.dropped);
          continue;
        }
        const { path, kind } = candidate.target;
        if (seen.has(path)) continue;
        if (judged.has(`${task.key}|${path}`)) {
          report.alreadyJudged++;
          continue;
        }
        seen.add(path);
        report.found++;
        const excerpts = excerptsFor(hit, site, task);
        const known = byPath.get(path);
        if (known) {
          // one that an earlier search added is there because it was found
          if (!known.searchRank) known.alsoFound = true;
          if (
            known.target.path === path &&
            !known.excerpts &&
            excerpts.length > 0
          )
            known.excerpts = excerpts;
          report.alreadyCandidates++;
          continue;
        }
        added.push({
          ...candidate,
          rank: added.length + 1,
          score: 0,
          coverage: round2(
            termCoverage(
              task.text,
              [
                candidate.title,
                catalogPage(path, pools)?.description,
                ...excerpts.map((e) => e.text),
              ]
                .filter(Boolean)
                .join(". "),
              { emptyIs: 0 },
            ),
          ),
          matched: [],
          searchRank: seen.size,
          ...(excerpts.length > 0 ? { excerpts } : {}),
        });
        report.added++;
        report.addedByKind[kind]++;
      }
    }
    if (added.length > 0) report.tasksWithNew++;
    if (existing.length + added.length === 0)
      report.tasksWithoutCandidates.push(task.key);
    return { ...task, candidates: onlyNew ? added : [...existing, ...added] };
  });
  const bySource = { P1: 0, P2: 0, P3: 0, P4: 0, P5: 0, P6: 0 };
  for (const task of tasks)
    for (const c of task.candidates)
      bySource[c.source] = (bySource[c.source] ?? 0) + 1;
  return {
    candidates: {
      ...candidates,
      tasks,
      stats: {
        ...(candidates.stats ?? {}),
        candidates: Object.values(bySource).reduce((a, b) => a + b, 0),
        bySource,
      },
    },
    report: { ...report, unread: [...unread] },
  };
}

// ---------------------------------------------------------------------------
// The gap round: the skills that ended up without a page that covers them
// ---------------------------------------------------------------------------

/** The skills no page of `course` covers: they have no page and no pointer to one, or supporting pages only. */
const openSkills = (course) => {
  const { bareTasks, looseTasks } = auditBuiltCourse(course);
  return [...bareTasks, ...looseTasks];
};

/**
 * The candidates file a gap round starts from: the skills that no page of `course` covers (openSkills).
 * `base` is the candidates file the course was built from (its inputs and the exam's product areas go along) and
 * `gaps` the file of an earlier or unfinished gap round, whose candidates are kept unless a judge has decided them.
 */
export function gapCandidates({
  code,
  course,
  base = null,
  gaps = null,
  judged = new Set(),
}) {
  const earlier = new Map((gaps?.tasks ?? []).map((t) => [t.key, t]));
  const tasks = openSkills(course).map((skill) => ({
    key: skill.key,
    text: skill.text,
    domain: skill.domain,
    group: skill.group,
    candidates: (earlier.get(skill.key)?.candidates ?? []).filter(
      (c) => !judged.has(`${skill.key}|${c.target.path}`),
    ),
  }));
  return {
    schemaVersion: base?.schemaVersion ?? 1,
    code,
    round: "gaps",
    inputs: base?.inputs ?? {
      guideHash: null,
      scopeFingerprint: course.inputs?.scopeFingerprint ?? null,
    },
    exam: base?.exam ?? {
      products: [],
      families: familiesOf(course),
      sections: [],
    },
    foundations: [],
    tasks,
    stats: {},
    warnings: [],
  };
}

/** The "<task>|<path>" pairs of judged files (course-judge.mjs merge): what a judge has already decided. */
export function judgedPairs(files) {
  const pairs = new Set();
  for (const file of files)
    for (const task of file?.tasks ?? [])
      for (const item of task.items ?? [])
        pairs.add(`${task.key}|${item.target.path}`);
  return pairs;
}

/**
 * The skills without a page that covers them that nobody has looked for: not in a gap round's file, or there with
 * candidates that no judge has seen. An empty list means that every such skill is left like that on purpose.
 */
export function unsearchedGaps({ course, gaps = null, judged = new Set() }) {
  const looked = new Map((gaps?.tasks ?? []).map((t) => [t.key, t]));
  return openSkills(course).filter((skill) => {
    const task = looked.get(skill.key);
    return (
      !task ||
      task.candidates.some((c) => !judged.has(`${skill.key}|${c.target.path}`))
    );
  });
}
