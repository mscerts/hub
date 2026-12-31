// The <title> of the pages (src/utils/page-title.mjs): the pages of an exam say its name, as their shared links do.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cleanBookmarkTitle } from "../../src/utils/bookmarks-format.mjs";
import { pageTitle } from "../../src/utils/page-title.mjs";
import { cardsFor } from "../../src/utils/social/cards.mjs";

const cards = cardsFor(
  {
    docs: [
      {
        id: "azure/az-104",
        data: {
          title: "AZ-104 Study Materials",
          examName: "Microsoft Azure Administrator",
        },
      },
      { id: "labs/azure/az-104", data: { title: "AZ-104 Hands-on Labs" } },
      { id: "courses/az-104", data: { title: "AZ-104 Study Guide Course" } },
      { id: "azure/az-105", data: { title: "AZ-105 Study Materials" } },
      { id: "guide/overview", data: { title: "Overview" } },
      {
        id: "vouchers/betaexams",
        data: { title: "Beta Exams", voucherCategory: "Special" },
      },
    ],
    archive: [],
    blog: [],
  },
  new Date("2026-12-26"),
);
const titleOf = (path, title) => pageTitle(title, cards.get(path)?.title);

test("the exam, lab, course and change pages of an exam say its name", () => {
  for (const [path, title, expected] of [
    [
      "/certs/azure/az-104/",
      "AZ-104 Study Materials",
      "AZ-104: Microsoft Azure Administrator Study Materials | MSFTHub",
    ],
    [
      "/certs/labs/azure/az-104/",
      "AZ-104 Hands-on Labs",
      "AZ-104: Microsoft Azure Administrator Hands-on Labs | MSFTHub",
    ],
    [
      "/certs/courses/az-104/",
      "AZ-104 Study Guide Course",
      "AZ-104: Microsoft Azure Administrator Study Guide Course | MSFTHub",
    ],
    [
      "/certs/changelog/az-104/",
      "AZ-104 Study Guide Changes",
      "AZ-104: Microsoft Azure Administrator Study Guide Changes | MSFTHub",
    ],
  ])
    assert.equal(titleOf(path, title), expected);
});

test("every other page keeps its own title", () => {
  for (const [path, title] of [
    ["/certs/azure/az-105/", "AZ-105 Study Materials"], // no official name recorded
    ["/certs/guide/overview/", "Overview"],
    ["/certs/vouchers/betaexams/", "Beta Exams"],
    ["/certs/nowhere/", "A page without a card"],
  ])
    assert.equal(
      titleOf(path, title),
      `${title} | Microsoft Certification Hub`,
    );
});

test("a saved bookmark leaves the name of the site out of both kinds of title", () => {
  assert.equal(
    cleanBookmarkTitle(
      titleOf("/certs/azure/az-104/", "AZ-104 Study Materials"),
    ),
    "AZ-104: Microsoft Azure Administrator Study Materials",
  );
  assert.equal(
    cleanBookmarkTitle(titleOf("/certs/guide/overview/", "Overview")),
    "Overview",
  );
});

test("the pages use it, and the start page says what the site offers", () => {
  const read = (path) =>
    readFileSync(new URL(`../../src/pages/${path}`, import.meta.url), "utf8");
  for (const page of ["certs/[...slug].astro", "certs/changelog/[code].astro"])
    assert.match(
      read(page),
      /title=\{pageTitle\([\w.]+\.title, card\?\.title\)\}/,
      page,
    );
  assert.match(
    read("index.astro"),
    /<MainLayout\s+title="Microsoft Certification Hub: Study Materials, Labs and Vouchers"/,
  );
});
