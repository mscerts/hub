// The entries of the voucher and lab index pages (src/utils/content-lists.mjs) and what keeps the Markdown copies open
// to assistants but out of search results. Offline.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { labEntries, voucherEntries } from "../../src/utils/content-lists.mjs";
import { docsCollection } from "./helpers/docs-collection.mjs";

const root = resolve(import.meta.dirname, "../..");
const now = new Date("2026-12-26T12:00:00Z");
const voucher = (id, data) => ({
  id: `vouchers/${id}`,
  data: { title: id, voucherCategory: "50%", ...data },
});

test("the vouchers of a category come by title, with the page's description where the card has no shorter words", () => {
  const docs = [
    voucher("b-offer", { description: "Second." }),
    voucher("a-offer", { description: "First." }),
    voucher("paused", { voucherCategory: undefined }),
    voucher("other", { voucherCategory: "100%" }),
  ];
  assert.deepEqual(voucherEntries(docs, "50%", now), [
    {
      title: "a-offer",
      href: "/certs/vouchers/a-offer/",
      summary: "First.",
      upcoming: false,
      chips: [],
    },
    {
      title: "b-offer",
      href: "/certs/vouchers/b-offer/",
      summary: "Second.",
      upcoming: false,
      chips: [],
    },
  ]);
  assert.deepEqual(voucherEntries(docs, "Special", now), []);
});

test("the last chip is the day an offer starts, or its deadline once it runs", () => {
  const offer = [
    voucher("levelup", {
      voucherStarts: new Date("2026-12-27"),
      voucherEnds: new Date("2027-01-31"),
    }),
  ];
  const on = (day) => voucherEntries(offer, "50%", new Date(day))[0];
  assert.deepEqual(on("2026-12-26T23:59:00Z").chips, [
    "100% off",
    "Eligible partners",
    "Starts Dec 27, 2026",
  ]);
  assert.equal(on("2026-12-26T23:59:00Z").upcoming, true);
  assert.equal(on("2026-12-27T00:00:00Z").upcoming, false);
  assert.equal(
    on("2026-12-27T00:00:00Z").chips.at(-1),
    "Deadline: Jan 31, 2027",
  );
});

test("the lab pages of an area come by code, titled with the exam's official name", () => {
  const docs = [
    { id: "labs/azure/az-900", data: { title: "AZ-900 Hands-on Labs" } },
    { id: "labs/azure/az-104", data: { title: "AZ-104 Hands-on Labs" } },
    { id: "labs/azure/template", data: { title: "Template" } },
    { id: "labs/github/gh-100", data: { title: "GH-100 Hands-on Labs" } },
    {
      id: "labs/azure/az-140",
      data: {
        title: "AZ-140 Hands-on Labs",
        description: "Lab exercises for AZ-140: Virtual Desktop. Includes two.",
      },
    },
    { id: "azure/az-104", data: { title: "AZ-104", examName: "Azure Admin" } },
  ];
  assert.deepEqual(labEntries(docs, "azure"), [
    { title: "AZ-104: Azure Admin", href: "/certs/labs/azure/az-104/" },
    { title: "AZ-140: Virtual Desktop", href: "/certs/labs/azure/az-140/" },
    { title: "AZ-900 Hands-on Labs", href: "/certs/labs/azure/az-900/" },
  ]);
  assert.deepEqual(labEntries(docs, "office"), []);
});

test("every area with lab pages has its list on the lab index", () => {
  const docs = docsCollection("docs");
  const shown = new Set(
    [
      ...docs
        .find((doc) => doc.id === "labs")
        .body.matchAll(/<LabList category="(\w+)"/g),
    ].map((m) => m[1]),
  );
  const areas = new Set(
    docs
      .map((doc) => /^labs\/(\w+)\/[a-z]{2,3}-\d{3}$/.exec(doc.id)?.[1])
      .filter(Boolean),
  );
  assert.deepEqual(
    [...areas].filter((area) => !shown.has(area)),
    [],
  );
});

test("robots.txt lets assistants read the Markdown copies, and a header keeps them out of search results", () => {
  const robots = readFileSync(join(root, "src/pages/robots.txt.ts"), "utf8");
  assert.doesNotMatch(robots, /Disallow/);
  const headers = readFileSync(join(root, "public/_headers"), "utf8");
  assert.match(headers, /^\/\*\.md\n {2}X-Robots-Tag: noindex$/m);
});

test("search engines are told to skip the copies of the site on the hosting service's own addresses", () => {
  const headers = readFileSync(join(root, "public/_headers"), "utf8");
  for (const host of [":project.pages.dev", ":version.:project.pages.dev"])
    assert.ok(
      headers.includes(`\nhttps://${host}/*\n  X-Robots-Tag: noindex\n`),
      host,
    );
  assert.doesNotMatch(headers, /^\/\*\n(?: {2}.*\n)*? {2}X-Robots-Tag/m);
});

test("the description of a paused or ended offer does not promise it", () => {
  const folder = join(root, "src/content/docs/vouchers");
  const paused = readdirSync(folder)
    .map((file) => [file, readFileSync(join(folder, file), "utf8")])
    .filter(([, text]) => !/^voucherCategory:/m.test(text));
  assert.ok(paused.length > 0);
  for (const [file, text] of paused)
    assert.match(
      /^description: (.*)$/m.exec(text)[1],
      /\b(ended|closed|no longer|can't be|not available|unavailable)\b/i,
      `${file}: search engines show this description`,
    );
});
