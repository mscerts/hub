/**
 * One page, read from the site itself: its title, its description and its text. For a page that a person adds to a
 * course (scripts/course-add.mjs: is it there, and does it say what the quote says?) and for the pages that learnsync's
 * catalog has no text for (course-search.mjs, course-propose.mjs): whole areas of Microsoft Learn are in its address
 * list without a title. Both sites offer the text to programs: Learn as Markdown, GitHub Docs as an API. `fetchImpl`
 * and `wait` are injected, so nothing here needs the network in a test.
 */

import { learnPath } from "./course-scope.mjs";

/** The name the course tooling gives itself when it asks a site for a page. */
export const USER_AGENT = "course-search/1.0";

/** How a course names a GitHub Docs page: its title and the site, as Learn's catalog does for its products. */
export const githubTitle = (title) => `${title} - GitHub Docs`;

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

const text = (value) =>
  String(value ?? "")
    .replace(/<[^>]+>/g, "")
    .replace(/&(?:#(\d+)|(amp|lt|gt|quot|apos|nbsp));/g, (_, code, name) =>
      code ? String.fromCodePoint(Number(code)) : ENTITIES[name],
    )
    .replace(/\s+/g, " ")
    .trim();

const withoutFrontMatter = (markdown) =>
  String(markdown ?? "").replace(/^---\r?\n[\s\S]*?\r?\n---/, "");

/** The words of a Markdown page as a reader sees them: no link targets, images, front matter or markup. */
export const pageText = (markdown) =>
  text(
    withoutFrontMatter(markdown)
      // what stands in code is text, also when it looks like a tag: `jobs.<job_id>.needs`
      .replace(/`([^`]*)`/g, (_, code) =>
        code.replaceAll("<", "&lt;").replaceAll(">", "&gt;"),
      )
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[*`]+/g, ""),
  );

/** A value of the front matter without the quote marks YAML puts around it. */
const unquoted = (value) => {
  const [, mark, inner] = /^(["'])(.*)\1$/.exec(value) ?? [];
  if (!mark) return value;
  return mark === "'"
    ? inner.replaceAll("''", "'")
    : inner.replaceAll('\\"', '"');
};

/** The front matter of Learn's Markdown answer: { title, description, path }; null when it has no title. */
export function parseLearnPage(markdown, asked) {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(markdown ?? ""));
  if (!block) return null;
  const field = (name) =>
    text(
      unquoted(
        new RegExp(`^${name}:[ \\t]*(.*?)[ \\t]*\\r?$`, "m").exec(
          block[1],
        )?.[1] ?? "",
      ),
    );
  const title = field("title").replace(/\s*\|\s*Microsoft Learn$/i, "");
  if (!title) return null;
  return {
    path: learnPath(field("canonicalUrl") || asked) ?? asked,
    title,
    description: field("description"),
  };
}

/** The answer of a site, or null when it has no such page; every other failure is an error with `status`. */
async function ask(url, accept, fetchImpl) {
  const response = await fetchImpl(url, {
    redirect: "follow",
    headers: { accept, "user-agent": USER_AGENT },
  });
  if (response.ok) return response;
  await response.body?.cancel?.();
  if (response.status === 404 || response.status === 410) return null;
  throw Object.assign(new Error(`HTTP ${response.status}`), {
    status: response.status,
    retryAfter: Number(response.headers?.get?.("retry-after")) || null,
  });
}

/**
 * Reads one page. `path` is a Learn path or a GitHub Docs path (`/en/...`). Returns { path, title, description },
 * with the address the site itself gives a page that moved, or null when there is no such page. With `text: true` it
 * also has `text`, the words of the page (its description first); with `markdown: true` a Learn page has `markdown`,
 * the page as Learn writes it.
 */
export async function readPage(
  path,
  {
    fetchImpl = globalThis.fetch,
    text: withText = false,
    markdown: withMarkdown = false,
  } = {},
) {
  const words = (page, markdown) => ({
    ...page,
    ...(withText
      ? { text: `${page.description} ${pageText(markdown)}`.trim() }
      : {}),
  });
  if (!path.startsWith("/en/")) {
    // a module answers in Markdown only at its address with a slash
    const slash = path.startsWith("/training/") ? "/" : "";
    const response = await ask(
      `https://learn.microsoft.com/en-us${path}${slash}?accept=text/markdown`,
      "text/markdown",
      fetchImpl,
    );
    if (!response) return null;
    const markdown = await response.text();
    const page = parseLearnPage(markdown, path);
    return (
      page && {
        ...words(page, markdown),
        ...(withMarkdown
          ? { markdown: withoutFrontMatter(markdown).trim() }
          : {}),
      }
    );
  }
  const github = (what) =>
    ask(
      `https://docs.github.com/api/article/${what}?${new URLSearchParams({ pathname: path })}`,
      what === "meta" ? "application/json" : "text/markdown",
      fetchImpl,
    );
  const meta = await (await github("meta"))?.json();
  if (!meta?.title) return null;
  // the last breadcrumb is the page itself, at the address it has today
  const now = meta.breadcrumbs?.at?.(-1)?.href;
  const page = {
    path: typeof now === "string" && now.startsWith("/en/") ? now : path,
    title: githubTitle(text(meta.title)),
    description: text(meta.intro),
  };
  return withText ? words(page, await (await github("body"))?.text()) : page;
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * Reads several pages, each address once. Returns Map(path -> what readPage says, or the Error of a page that could
 * not be read). Microsoft Learn answers 429 (too many requests) to a client that reads more than about three pages at a
 * time, so they are read one after the other with a pause between them, and a site that is busy is asked again after
 * the time it names (`Retry-After`), at most a minute, up to `retries` times. A site that is still too busy then is
 * left alone: its other pages come back as errors, for a later run.
 */
export async function readPages(
  paths,
  {
    fetchImpl,
    text: withText,
    markdown,
    pauseMs = 250,
    retries = 3,
    wait = sleep,
  } = {},
) {
  const pages = new Map();
  const tooBusy = new Set();
  const siteOf = (path) => (path.startsWith("/en/") ? "github" : "learn");
  for (const path of new Set(paths)) {
    if (tooBusy.has(siteOf(path))) {
      pages.set(
        path,
        Object.assign(new Error("not read: the site is too busy"), {
          status: 429,
        }),
      );
      continue;
    }
    if (pages.size && pauseMs) await wait(pauseMs);
    for (let attempt = 0; ; attempt++) {
      try {
        pages.set(
          path,
          await readPage(path, { fetchImpl, text: withText, markdown }),
        );
        break;
      } catch (error) {
        const busy = error.status === 429 || error.status >= 500;
        if (!busy || attempt >= retries) {
          pages.set(path, error);
          if (error.status === 429) tooBusy.add(siteOf(path));
          break;
        }
        await wait(Math.min(60, error.retryAfter ?? 2 ** (attempt + 1)) * 1000);
      }
    }
  }
  return pages;
}
