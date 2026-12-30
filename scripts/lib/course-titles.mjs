/**
 * The titles on the cards of our courses, kept as Microsoft writes them now (docs/courses.md > "Titles"). A card has
 * the title that learnsync's catalogs gave the page when the course was built. Microsoft renames pages and products all
 * the time, and nothing told the card: seven weeks later 300 pages had another title on Learn than on ours. Pure: no I/O.
 */

import { eachConcept } from "./course-audience.mjs";
import { eachPick } from "./course-format.mjs";
import { handsOnReason } from "./course-handson.mjs";
import { notShown } from "./course-not-shown.mjs";
import { learnPath } from "./course-scope.mjs";

const LEARN = "https://learn.microsoft.com/";
/** How many titles of a documentation set end with the same words before they count as the name of a product. */
const PRODUCT_PAGES = 5;
/** Words at the end of a title that say how or what a page is about: dozens of titles end with "- Azure CLI". */
const NO_PRODUCT =
  /\b(cli|powershell|portal|bicep|terraform|template|overview|preview|classic)\b/;

/** Characters nobody sees: some of Learn's titles end with a zero-width space. */
const UNSEEN = /[\u00ad\u200b-\u200f\u2060\ufeff]/g;

/** The title as the page shows it: a catalog title can have the site's old name and a note for Microsoft's writers. */
const shown = (title) =>
  title
    .replace(UNSEEN, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(["'])(.+)\1 #.*$/, "$2")
    .replace(/ ?\| Microsoft Docs["']?$/, "");

/** What a reader reads: a title that differs only in case, punctuation or spaces is no new title. */
const words = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, " ")
    .trim();

/** "Post orders - Supply Chain Management | Dynamics 365" has three parts, and the last two name products. */
const partsOf = (title) => title.split(/\s+[-–|]\s+/);
const setOf = (path) => path.split("/")[1];

/** Reads the name of the product off the end of a title: (path, title) => the title without it. */
function productReader(titles) {
  const counts = new Map();
  for (const [path, title] of titles)
    for (const part of partsOf(title).slice(1)) {
      const key = `${setOf(path)}|${words(part)}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  return (path, title) => {
    const parts = partsOf(title);
    while (
      parts.length > 1 &&
      !NO_PRODUCT.test(words(parts.at(-1))) &&
      counts.get(`${setOf(path)}|${words(parts.at(-1))}`) >= PRODUCT_PAGES
    )
      parts.pop();
    return parts.join(" ");
  };
}

/**
 * What Learn calls a page now. `docs` is learnsync's documentation catalog ([{ url, title }]) and `modules` its module
 * catalog ([{ path, title }]). Returns (path, title) => null when the title still says the same (and has no character
 * that nobody sees), else { title }: the catalog's title with the product, the way the builder takes it. A course
 * cannot hold every title: { title, held } says that the new one marks the page as ended, as a FAQ page or as an
 * exercise, so a person has to decide about the page.
 *
 * Most titles end with the name of the product, and whether the catalog has it depends on where it found the title:
 * that alone is no new title. An address that two modules share has no title that can be trusted.
 */
export function titleReader({ docs = [], modules = [] }) {
  const official = new Map();
  const add = (path, title) => {
    const known = official.get(path);
    if (known !== undefined && known !== title) official.set(path, null);
    else official.set(path, title);
  };
  for (const { url, title } of docs)
    if (url?.startsWith(LEARN) && title?.trim())
      add(learnPath(url), shown(title));
  const products = productReader([...official].filter(([, title]) => title));
  for (const { path, title } of modules)
    if (path && title?.trim()) add(path, shown(title));

  return (path, ours) => {
    const title = official.get(path);
    if (!title) return null;
    const kind = path.startsWith("/training/modules/") ? "module" : "docs";
    const plain = (text) =>
      words(kind === "docs" ? products(path, text) : text);
    if (plain(title) === plain(ours) && ours === ours.replace(UNSEEN, ""))
      return null;
    const unwanted = notShown({ kind, title, path });
    const held =
      unwanted?.reason === "classic"
        ? "Microsoft marks the page as ended"
        : (unwanted?.what ?? handsOnReason({ kind, path, title }));
    return held ? { title, held } : { title };
  };
}

/**
 * Gives every title in a course file or a decision list the words Learn uses now (`titleNow` of titleReader): the
 * picks, the fundamentals, the pointers, the pages of the audience profile, the titles a decision remembers. Returns
 * { value, changes, held }, the lists as [{ path, from, to }] with each page once; `value` is a copy.
 */
export function retitle(value, titleNow) {
  const copy = structuredClone(value);
  const changes = new Map();
  const held = new Map();
  const check = (holder, path) => {
    if (typeof holder.title !== "string") return;
    const now = titleNow(path, holder.title);
    if (!now) return;
    const change = { path, from: holder.title, to: now.title };
    if (now.held) held.set(path, { ...change, why: now.held });
    else {
      if (!changes.has(path)) changes.set(path, change);
      holder.title = now.title;
    }
  };
  for (const { pick } of eachPick(copy)) check(pick, pick.target.path);
  for (const domain of copy.domains ?? [])
    for (const group of domain.groups ?? [])
      for (const task of group.tasks ?? [])
        for (const pointer of [
          ...(task.overlaps ?? []),
          ...(task.docOverlaps ?? []),
        ])
          check(pointer, pointer.path);
  for (const concept of eachConcept(copy.audience))
    for (const pick of concept.picks ?? [])
      if (pick.kind === "learn") check(pick, pick.path);
  for (const decision of copy.decisions ?? []) check(decision, decision.target);
  return {
    value: copy,
    changes: [...changes.values()],
    held: [...held.values()],
  };
}
