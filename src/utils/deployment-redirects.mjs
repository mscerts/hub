import { writeFile } from "node:fs/promises";

/**
 * Where an address leads that stops at a folder without a page, as "/certs/azure/" or "/certs/labs/azure/" do when
 * somebody cuts the end off. The exam and the lab index open the area's tab: their lists carry the area's name as the
 * anchor (WikiList.astro, LabList.astro). An unknown folder is taken for an exam area, and the build fails when the index
 * has no list for it (verify-public-routes.mjs).
 */
export function folderPage(folder) {
  const [first, second] = folder.split("/");
  if (first === "archive") {
    const section = {
      labs: "#archived-labs",
      vouchers: "#archived-voucher-offers",
    };
    return `/certs/archive/${section[second] ?? ""}`;
  }
  if (first === "labs") return `/certs/labs/#${second}`;
  if (first === "guide") return "/certs/guide/introduction/";
  if (first === "prepare") return "/certs/prepare/studymaterials/";
  // reached from the exam pages, without an index of their own
  if (["courses", "studyguides", "changelog"].includes(first)) return "/certs/";
  return `/certs/#${first}`;
}

// Folders that never had an address without /certs/.
const NEW_FOLDERS = ["archive", "changelog", "studyguides"];

// The retired /wiki-next prefix goes to the certification index, not deep links.
export function redirectRules(redirects, pathnames) {
  const rules = new Map();
  const add = (source, target) => {
    if (source === target) return;
    rules.set(source, target);
    if (!source.endsWith(".md")) {
      rules.set(source.replace(/\/$/, "") + "/", target);
      rules.set(source.replace(/\/$/, ""), target);
    }
  };
  const pages = pathnames
    .map((path) => "/" + path.replace(/^\//, "").replace(/index\.html$/, ""))
    .filter(
      (path) =>
        path.startsWith("/certs/") && path.endsWith("/") && path !== "/certs/",
    );
  for (const page of pages) {
    const folders = page.split("/").slice(2, -2);
    while (folders.length) {
      const folder = folders.join("/");
      if (!pages.includes(`/certs/${folder}/`)) {
        add(`/certs/${folder}/`, folderPage(folder));
        if (!NEW_FOLDERS.includes(folders[0]))
          add(`/${folder}/`, folderPage(folder));
      }
      folders.pop();
    }
  }
  const docs = pages.filter(
    (path) =>
      !path.startsWith("/certs/archive/") &&
      // Study Guide Changes pages are new: no legacy address to keep, no Markdown endpoint.
      !path.startsWith("/certs/changelog/") &&
      path !== "/certs/guide/markdown/" &&
      // The Mega Diagram is no document either: it never had another address and has no Markdown endpoint.
      path !== "/certs/mega-diagram/" &&
      // The generated course pages (courses/<exam code>/, docs/courses.md) are new: they never had a bare or
      // /wiki/ address, and their aliases would use up Cloudflare's limit of 2000 static redirects.
      // (A code of four digits is that of a blueprint survey.) The hub's own study guides
      // (studyguides/<exam code>/) are new too.
      !/^\/certs\/(courses|studyguides)\/[a-z]{2,3}-\d{3,4}\/$/.test(path),
  );
  for (const target of docs) {
    const id = target.slice("/certs/".length, -1);
    for (const prefix of ["/", "/wiki/"]) {
      add(`${prefix}${id}/`, target);
      add(`${prefix}${id}.md`, `/certs/${id}.md`);
    }
  }
  for (const [source, value] of Object.entries(redirects)) {
    if (source === "/wiki-next" || source.startsWith("/wiki-next/")) continue;
    const target = typeof value === "string" ? value : value.destination;
    add(source, target);
    // An archived page takes over its previous canonical HTML and Markdown
    // URLs, including the historical wiki prefixes.
    if (
      source.startsWith("/certs/") &&
      !source.endsWith(".md") &&
      target.startsWith("/certs/archive/")
    ) {
      const old = source.slice("/certs/".length).replace(/\/$/, "");
      for (const prefix of ["/", "/wiki/"]) {
        add(`${prefix}${old}/`, target);
        add(`${prefix}${old}.md`, target.replace(/\/$/, ".md"));
      }
      // The Study Guide Changes page of an archived exam is no longer built
      // (src/pages/certs/changelog/[code].astro): its address leads to the
      // archived exam page, whose change card had linked it.
      const code =
        /^(?:aibusiness|azure|dynamics|github|microsoft365|office|power|security)\/([a-z]{2,3}-\d{3})$/.exec(
          old,
        )?.[1];
      if (code) add(`/certs/changelog/${code}/`, target);
    }
    // Renamed Markdown documents follow the same destination when it has a Markdown endpoint.
    if (target.startsWith("/certs/") && docs.includes(target)) {
      const old = source.replace(/\/$/, "");
      const markdown = target.replace(/\/$/, ".md");
      add(`${old}.md`, markdown);
      if (!old.startsWith("/certs/")) {
        add(`/wiki${old}/`, target);
        add(`/wiki${old}.md`, markdown);
      }
    }
  }
  add("/wiki/", "/certs/");
  add("/wiki-next/", "/certs/");
  rules.set("/wiki-next/*", "/certs/");
  return (
    [...rules].map(([source, target]) => `${source} ${target} 301`).join("\n") +
    "\n"
  );
}

export default function deploymentRedirects() {
  let redirects;
  return {
    name: "deployment-redirects",
    hooks: {
      "astro:config:done": ({ config }) => {
        redirects = config.redirects;
      },
      "astro:build:done": async ({ pages, dir }) => {
        await writeFile(
          new URL("_redirects", dir),
          redirectRules(
            redirects,
            pages.map(({ pathname }) => pathname),
          ),
        );
      },
    },
  };
}
