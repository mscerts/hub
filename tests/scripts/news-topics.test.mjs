import test from "node:test";
import assert from "node:assert/strict";
import {
  feedPath,
  feedSelections,
  topics,
} from "../../src/utils/news-topics.mjs";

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
