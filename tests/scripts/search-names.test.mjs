// The names the site's search knows an exam page by (src/utils/search-names.mjs), and the build's check that every exam
// page has its official name there (scripts/verify-public-routes.mjs).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { verifyExamSearchNames } from "../../scripts/verify-public-routes.mjs";
import { searchNames } from "../../src/utils/search-names.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (path) => readFileSync(join(root, path), "utf8");

const CERTIFICATIONS = [
  {
    title: "Microsoft Certified: Azure Administrator Associate",
    exams: ["AZ-104"],
  },
  { title: "Microsoft Office Specialist: Expert", exams: ["MO-1", "MO-2"] },
  { title: "Microsoft Office Specialist: Word Expert", exams: ["MO-1"] },
  { title: "Microsoft Certified Educator", exams: [] },
];

test("an exam page is known by its title, the official exam name and the certification", () => {
  assert.deepEqual(
    searchNames(
      "AZ-104",
      {
        title: "AZ-104 Study Materials",
        examName: "Microsoft Azure Administrator",
      },
      CERTIFICATIONS,
    ),
    {
      title: "AZ-104 Study Materials: Microsoft Azure Administrator",
      certification: "Microsoft Certified: Azure Administrator Associate",
    },
  );
});

test("an exam that counts for several certifications gets all of them", () => {
  assert.equal(
    searchNames("MO-1", { title: "MO-1 Study Materials" }, CERTIFICATIONS)
      .certification,
    "Microsoft Office Specialist: Expert, Microsoft Office Specialist: Word Expert",
  );
});

test("a page without an exam name or a certification keeps its title", () => {
  assert.deepEqual(
    searchNames(
      "DP-1000",
      { title: "DP-1000 Study Materials" },
      CERTIFICATIONS,
    ),
    { title: "DP-1000 Study Materials" },
  );
});

test("the tracker still has the fields the names are read from", () => {
  const { certifications } = JSON.parse(
    read("src/data_files/learn-exams.json"),
  );
  assert.ok(certifications.length > 0);
  for (const { title, exams } of certifications) {
    assert.equal(typeof title, "string");
    assert.ok(Array.isArray(exams), title);
  }
});

test("live and archived exam pages give the names to the shell", () => {
  for (const page of [
    "src/pages/certs/[...slug].astro",
    "src/pages/certs/archive/[...slug].astro",
  ])
    assert.match(
      read(page),
      /searchNames\(examCode, entry\.data, learnExams\.certifications\)/,
      page,
    );
  const shell = read("src/components/docs/DocsShell.astro");
  assert.match(shell, /`title:\$\{searchNames\.title\}`/);
  assert.match(shell, /`certification:\$\{searchNames\.certification\}`/);
});

/** A built site and its sources with the given exam pages: `name` in the frontmatter, `html` in the built page. */
function scratch(pages) {
  const dir = mkdtempSync(join(tmpdir(), "search-names-"));
  for (const { code, name, html, draft } of pages) {
    const docs = join(dir, "docs", "azure");
    mkdirSync(docs, { recursive: true });
    writeFileSync(
      join(docs, `${code}.mdx`),
      `---\ntitle: ${code} Study Materials\n${name ? `examName: ${name}\n` : ""}${draft ? "draft: true\n" : ""}---\n\nText\n`,
    );
    if (html === undefined) continue;
    const built = join(dir, "dist", "certs", "azure", code.toLowerCase());
    mkdirSync(built, { recursive: true });
    writeFileSync(join(built, "index.html"), html);
  }
  return [join(dir, "dist"), join(dir, "docs")];
}
/** A built page: what the site's search gets, and the <title> that search engines show. */
const page = (searchTitle, title) =>
  `<title>${title}</title><h1 data-docs-title data-pagefind-meta="title:${searchTitle}">x</h1>`;

test("the build check accepts pages that have their name, also with escaped characters", async () => {
  const result = await verifyExamSearchNames(
    ...scratch([
      {
        code: "AZ-104",
        name: "Microsoft Azure Administrator",
        html: page(
          "AZ-104 Study Materials: Microsoft Azure Administrator",
          "AZ-104: Microsoft Azure Administrator Study Materials | MSFTHub",
        ),
      },
      {
        code: "AZ-105",
        name: "'Copilot & \"Agents\"'",
        html: page(
          "AZ-105 Study Materials: Copilot &#38; &#34;Agents&#34;",
          "AZ-105: Copilot &amp; &quot;Agents&quot; Study Materials | MSFTHub",
        ),
      },
      { code: "AZ-106", html: "<h1>no exam name in the frontmatter</h1>" },
      { code: "AZ-107", name: "Not built", draft: true },
    ]),
  );
  assert.deepEqual(result, { checked: 2, errors: [] });
});

test("the build check names a page whose exam name is missing or another one", async () => {
  const { errors } = await verifyExamSearchNames(
    ...scratch([
      {
        code: "AZ-104",
        name: "Microsoft Azure Administrator",
        html: "<title>AZ-104: Microsoft Azure Administrator Study Materials | MSFTHub</title><h1 data-docs-title>AZ-104 Study Materials</h1>",
      },
      {
        code: "AZ-105",
        name: "New Name",
        html: page(
          "AZ-105 Study Materials: Old Name",
          "AZ-105: New Name Study Materials | MSFTHub",
        ),
      },
    ]),
  );
  assert.equal(errors.length, 2);
  assert.match(
    errors[0],
    /\/certs\/azure\/az-104\/: .*"Microsoft Azure Administrator" \(it gets none\)/,
  );
  assert.match(
    errors[1],
    /"New Name" \(it gets "AZ-105 Study Materials: Old Name"\)/,
  );
});

test("the build check names a page whose title for search engines has only the code", async () => {
  const { errors } = await verifyExamSearchNames(
    ...scratch([
      {
        code: "AZ-104",
        name: "Microsoft Azure Administrator",
        html: page(
          "AZ-104 Study Materials: Microsoft Azure Administrator",
          "AZ-104 Study Materials | Microsoft Certification Hub",
        ),
      },
    ]),
  );
  assert.deepEqual(errors, [
    '/certs/azure/az-104/: the page\'s title "AZ-104 Study Materials | Microsoft Certification Hub" doesn\'t say the exam name "Microsoft Azure Administrator"',
  ]);
});
