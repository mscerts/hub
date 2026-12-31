import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanBookmarkTitle,
  examOfPath,
  normalizeBookmarkPath,
  savedExams,
} from "../../src/utils/bookmarks-format.mjs";

test("normalizeBookmarkPath strips query/hash and enforces trailing slash", () => {
  assert.equal(normalizeBookmarkPath(""), "/");
  assert.equal(normalizeBookmarkPath("/"), "/");
  assert.equal(
    normalizeBookmarkPath("/certs/azure/az-104?tab=text#section"),
    "/certs/azure/az-104/",
  );
  assert.equal(
    normalizeBookmarkPath("/certs/courses/ab-731/"),
    "/certs/courses/ab-731/",
  );
});

test("cleanBookmarkTitle strips site suffixes and preserves fallback", () => {
  assert.equal(
    cleanBookmarkTitle("AZ-104 Study Materials | Microsoft Certification Hub"),
    "AZ-104 Study Materials",
  );
  assert.equal(cleanBookmarkTitle("News | MSFTHub"), "News");
  assert.equal(cleanBookmarkTitle("   "), "Microsoft Certification Hub");
});

test("examOfPath knows the exam of an exam page, its labs, its course and its study guide changes", () => {
  for (const path of [
    "/certs/azure/az-104/",
    "/certs/azure/az-104",
    "/certs/labs/azure/az-104/",
    "/certs/courses/az-104/",
    "/certs/changelog/az-104/",
    "/certs/archive/azure/az-104/",
  ])
    assert.equal(examOfPath(path), "az-104", path);
  assert.equal(examOfPath("/certs/studyguides/dp-1000/"), "dp-1000");
  for (const path of [
    "/",
    "/certs/",
    "/certs/vouchers/betaexams/",
    "/certs/guide/overview/",
    "/news/az-104/",
    "/certs/courses/az-104-review/",
  ])
    assert.equal(examOfPath(path), undefined, path);
});

test("savedExams: each exam once, whichever of its pages are saved", () => {
  const saved = (...paths) => savedExams(paths.map((path) => ({ path })));
  assert.deepEqual(
    saved(
      "/certs/security/sc-200/",
      "/certs/courses/az-104/",
      "/certs/vouchers/levelup/",
      "/certs/azure/az-104/",
    ),
    ["az-104", "sc-200"],
  );
  assert.deepEqual(saved(), []);
});
