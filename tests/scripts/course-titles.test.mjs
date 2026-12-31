// Tests of the titles on the course cards against Learn's (docs/courses.md > "Titles").
// Fully offline: small catalogs and small course files.
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { main } from "../../scripts/course-titles.mjs";
import { retitle, titleReader } from "../../scripts/lib/course-titles.mjs";
import { exampleCourse } from "./helpers/example-course.mjs";

const temp = mkdtempSync(join(tmpdir(), "course-titles-"));
after(() => rmSync(temp, { recursive: true, force: true }));

const LEARN = "https://learn.microsoft.com";
const doc = (path, title) => ({ url: `${LEARN}${path}`, title });
/** Enough pages of a documentation set for its product name to count as one. */
const pagesOf = (set, product) =>
  Array.from({ length: 5 }, (_, n) =>
    doc(`/${set}/page-${n}`, `Page ${n} - ${product}`),
  );

const titleNow = titleReader({
  docs: [
    ...pagesOf("azure", "Azure Storage"),
    ...pagesOf("azure", "Azure CLI"),
    ...pagesOf("dynamics365", "Supply Chain Management | Dynamics 365"),
    doc("/azure/blobs", "Access tiers for blob data - Azure Storage"),
    doc("/azure/renamed", "Copy blobs with AzCopy v10 - Azure Storage"),
    doc("/azure/kms", "Enable KMS (preview) - Azure Storage"),
    doc("/azure/tools", "Create a vault - Azure CLI"),
    doc("/azure/unseen", "Manage your\u00ad posture\u200b - Azure Storage"),
    doc(
      "/dynamics365/orders",
      "Post orders - Supply Chain Management | Dynamics 365",
    ),
    doc(
      "/power-platform/dependencies",
      '"Check for dependencies | Microsoft Docs" # Intent and product brand in a unique string',
    ),
    doc("/azure/old", "Create a file share (classic) - Azure Storage"),
    doc("/azure/how", "Tutorial: Create a share - Azure Storage"),
    { url: "https://docs.github.com/en/pages", title: "Something else" },
  ],
  modules: [
    { path: "/training/modules/agents", title: "Agents (Microsoft Copilot)" },
    { path: "/training/modules/twice", title: "One" },
    { path: "/training/modules/twice", title: "Another" },
    { path: "/training/modules/sql", title: "Query data - Azure Storage" },
  ],
});

test("a title that says the same is right, whatever its case, its marks and the product at its end", () => {
  for (const [path, title] of [
    ["/azure/blobs", "Access tiers for blob data - Azure Storage"],
    ["/azure/blobs", "Access Tiers for Blob Data"],
    ["/azure/blobs", "Access tiers  for blob-data – Azure Storage"],
    ["/azure/unseen", "Manage your posture"],
    ["/dynamics365/orders", "Post orders"],
    ["/dynamics365/orders", "Post orders - Supply Chain Management"],
    ["/training/modules/agents", "Agents (Microsoft Copilot)"],
    // nothing to compare with: not in the catalog, or an address that two modules share
    ["/dotnet/core/tools", "Any title"],
    ["/training/modules/twice", "Three"],
    ["/en/pages", "GitHub Pages"],
  ])
    assert.equal(titleNow(path, title), null, `${path}: ${title}`);
});

test("another title is Learn's own, as the catalog has it", () => {
  for (const [path, ours, now] of [
    [
      "/azure/renamed",
      "Copy blobs",
      "Copy blobs with AzCopy v10 - Azure Storage",
    ],
    ["/azure/kms", "Enable KMS", "Enable KMS (preview) - Azure Storage"],
    // however many titles end with it, the tool is no product: it tells two pages apart
    ["/azure/tools", "Create a vault", "Create a vault - Azure CLI"],
    [
      "/training/modules/agents",
      "Agents (GitHub Copilot)",
      "Agents (Microsoft Copilot)",
    ],
    // the page shows neither the old name of the site nor the note for Microsoft's writers
    [
      "/power-platform/dependencies",
      '"Check for dependencies | Microsoft Docs" # Intent and product brand in a unique string',
      "Check for dependencies",
    ],
    // nobody sees a zero-width space, so it goes, in Learn's title and in ours
    [
      "/azure/unseen",
      "Manage your posture\u200b",
      "Manage your posture - Azure Storage",
    ],
    // the title of a module has no product at its end
    ["/training/modules/sql", "Query data", "Query data - Azure Storage"],
  ])
    assert.deepEqual(titleNow(path, ours), { title: now }, path);
});

test("a title that a course cannot have is held back for a person", () => {
  assert.match(titleNow("/azure/old", "Create a file share").held, /ended/);
  assert.ok(titleNow("/azure/how", "Create a share").held);
});

test("a course file gets the new titles everywhere, and each page is named once", () => {
  const pick = (path, title) => ({ target: { kind: "docs", path }, title });
  const course = {
    audience: {
      lists: [
        {
          kind: "prerequisite",
          items: [
            {
              picks: [
                { kind: "learn", path: "/azure/renamed", title: "Copy blobs" },
                { kind: "external", href: "https://a.example", title: "Else" },
              ],
            },
          ],
        },
      ],
    },
    domains: [
      {
        title: "Domain",
        groups: [
          {
            title: "Group",
            foundations: [pick("/azure/kms", "Enable KMS")],
            tasks: [
              {
                key: "d/g/a",
                picks: [
                  pick("/azure/renamed", "Copy blobs"),
                  pick("/azure/old", "Create a file share"),
                ],
              },
              {
                key: "d/g/b",
                picks: [],
                overlaps: [
                  {
                    path: "/training/modules/agents",
                    title: "Agents (GitHub Copilot)",
                  },
                ],
                docOverlaps: [{ path: "/azure/renamed", title: "Copy blobs" }],
              },
            ],
          },
        ],
      },
    ],
  };
  const before = structuredClone(course);
  const { value, changes, held } = retitle(course, titleNow);
  assert.deepEqual(course, before, "the course itself is left alone");
  assert.deepEqual(changes.map((c) => c.path).sort(), [
    "/azure/kms",
    "/azure/renamed",
    "/training/modules/agents",
  ]);
  assert.deepEqual(
    held.map((c) => c.path),
    ["/azure/old"],
  );
  const text = JSON.stringify(value);
  assert.doesNotMatch(text, /"Copy blobs"|"Enable KMS"|GitHub Copilot/);
  assert.match(text, /"title":"Create a file share"/);
  assert.match(text, /"title":"Else"/);
  assert.deepEqual(retitle(value, titleNow).changes, []);
});

test("a decision list gets them too, or the next rebuild brings the old title back", () => {
  const { value, changes } = retitle(
    {
      decisions: [
        { target: "/azure/renamed", decision: "accept", title: "Copy blobs" },
        { target: "/azure/renamed", decision: "reject" },
      ],
    },
    titleNow,
  );
  assert.equal(changes.length, 1);
  assert.equal(
    value.decisions[0].title,
    "Copy blobs with AzCopy v10 - Azure Storage",
  );
  assert.ok(!("title" in value.decisions[1]));
});

const MODULE = "/training/modules/intro-to-github";

/** A folder with the example course and a learnsync checkout in which its module has this title. */
function world(title) {
  const root = mkdtempSync(join(temp, "world-"));
  const courses = join(root, "src", "data_files", "courses");
  const data = join(root, "learnsync", "data");
  for (const dir of [courses, data]) mkdirSync(dir, { recursive: true });
  const file = join(courses, "GH-900.json");
  writeFileSync(file, `${JSON.stringify(exampleCourse().course, null, 2)}\n`);
  writeFileSync(join(data, "docs-catalog.json"), "[]");
  writeFileSync(
    join(data, "learn-catalog.json"),
    JSON.stringify({ modules: [{ path: MODULE, title }] }),
  );
  const run = async (...argv) => {
    const lines = [];
    const log = (line) => lines.push(line);
    const env = { LEARNSYNC_DIR: join(root, "learnsync") };
    const code = await main(argv, { root, env, log, error: log });
    return { code, out: lines.join("\n") };
  };
  return { read: () => readFileSync(file, "utf8"), run };
}

test("the command prints the new titles, and writes them only with --write", async () => {
  const w = world("Get to know GitHub");
  const before = w.read();
  const dry = await w.run("gh-900");
  assert.equal(dry.code, 0);
  assert.match(dry.out, /GH-900 \| \/training\/modules\/intro-to-github/);
  assert.match(dry.out, /1 of \d+ pages have a new title .*--write/);
  assert.equal(w.read(), before);

  assert.equal((await w.run("--write")).code, 0);
  assert.equal(
    w.read(),
    before.replaceAll("Introduction to GitHub", "Get to know GitHub"),
  );
  assert.match((await w.run()).out, /^0 of \d+ pages have a new title/);
});

test("an exam without a course and a missing catalog are said, with nothing written", async () => {
  const w = world("Get to know GitHub");
  const before = w.read();
  const unknown = await w.run("AZ-999", "--write");
  assert.equal(unknown.code, 2);
  assert.match(unknown.out, /There is no course for AZ-999/);
  const lines = [];
  const code = await main(["--write"], {
    root: temp,
    env: { LEARNSYNC_DIR: join(temp, "nowhere") },
    error: (line) => lines.push(line),
  });
  assert.equal(code, 2);
  assert.match(lines.join("\n"), /Cannot read learnsync's catalogs/);
  assert.equal(w.read(), before);
});
