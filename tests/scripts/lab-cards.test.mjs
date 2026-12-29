// The titles of the cards on the lab pages. Learn often has the same quickstart once per tool; a reader can only
// choose when the title says which tool it is ("Create a private endpoint (Azure CLI)").
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");

/** Every lab page, live and archived, without its commented-out parts. */
const PAGES = ["src/content/docs/labs", "src/content/archive/labs"].flatMap(
  (folder) =>
    readdirSync(join(ROOT, folder), { recursive: true })
      .filter((file) => file.endsWith(".mdx"))
      .map((file) => ({
        name: `${folder}/${file.replaceAll("\\", "/")}`,
        text: readFileSync(join(ROOT, folder, file), "utf8").replace(
          /\{\/\*[\s\S]*?\*\/\}/g,
          "",
        ),
      })),
);

/** The cards of each tab: [[{ title, href }]]. Two inner tabs (AZ-140's labs per directory) are two lists. */
function tabs(text) {
  return text.split(/<TabItem\b/).map((tab) =>
    [...tab.matchAll(/<LinkCard\b([\s\S]*?)\/>/g)].map(([, card]) => ({
      title: /\btitle="([^"]*)"/.exec(card)?.[1] ?? "",
      href: /\bhref="([^"]*)"/.exec(card)?.[1] ?? "",
    })),
  );
}

test("the lab pages are read", () => {
  assert.ok(PAGES.length > 40, `${PAGES.length} lab pages`);
  assert.ok(
    PAGES.some(({ text }) => tabs(text).some((cards) => cards.length > 50)),
  );
});

test("two cards of a tab never have the same title, or one that only a page type or a number tells apart", () => {
  // "Create a private endpoint", "Create a private endpoint (quickstart)" and "Create a private endpoint 2" are one title
  const plain = (title) =>
    title
      .toLowerCase()
      .replace(/\s*\((?:quickstart|tutorial|how-to)\)/, "")
      .replace(/\s+\(?\d\)?$/, "");
  assert.equal(
    plain("Create a linked record (tutorial) 2"),
    plain("Create a linked record"),
  );
  const same = PAGES.flatMap(({ name, text }) =>
    tabs(text).flatMap((cards) => {
      const titles = cards.map(({ title }) => plain(title));
      return cards
        .filter((_, i) => titles.indexOf(titles[i]) !== i)
        .map(({ title }) => `${name}: ${title}`);
    }),
  );
  assert.deepEqual(same, [], "say what differs, for example the tool");
});

test("a lab page links labs, not a whole course", () => {
  const courses = PAGES.flatMap(({ name, text }) =>
    tabs(text)
      .flat()
      .filter(({ href }) => href.includes("/training/courses/"))
      .map(({ title }) => `${name}: ${title}`),
  );
  assert.deepEqual(courses, []);
});
