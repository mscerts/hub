import test from "node:test";
import assert from "node:assert/strict";
import {
  feedPath,
  feedSelections,
  topics,
} from "../../src/utils/news-topics.mjs";
import { readFileSync } from "node:fs";
import { tagName } from "../../src/utils/news-tag.mjs";

test("a tag of a news post is shown by its name, also at the top of its page", () => {
  assert.deepEqual(["ai", "github", "vouchers", "AI"].map(tagName), [
    "AI",
    "GitHub",
    "Vouchers",
    "AI",
  ]);
  const page = (path) =>
    readFileSync(new URL(`../../src/${path}`, import.meta.url), "utf8");
  // the number and the word are one text: on two lines of the page's source, the build joined them ("2articles found")
  assert.match(
    page("pages/news/tag/[tag].astro"),
    /\{`\$\{blogPosts\.length\} \$\{[^`]+\} found`\}/,
  );
  for (const path of [
    "pages/news/tag/[tag].astro",
    "pages/news/[slug].astro",
    "components/ui/cards/CardBlogRecent.astro",
    "utils/social/cards.mjs",
  ])
    assert.match(page(path), /tagName\(tag\)/, path);
});

test("topic subscriptions have stable paths regardless of selection order", () => {
  assert.equal(feedPath([]), "/news/rss");
  assert.equal(feedPath(["guides"]), "/news/feeds/guides.xml");
  assert.equal(
    feedPath(["vouchers", "exams", "vouchers"]),
    "/news/feeds/exams-vouchers.xml",
  );
});

test("every topic combination has a distinct static URL within the build budget", () => {
  const paths = feedSelections().map((selection) =>
    feedPath(selection.map(({ slug }) => slug)),
  );
  assert.equal(new Set(paths).size, 2 ** topics.length - 1);
  assert.ok(
    paths.length <= 255,
    "Review static feed count before adding topics",
  );
  assert.ok(paths.every((path) => /^\/news\/feeds\/[a-z-]+\.xml$/.test(path)));
});
