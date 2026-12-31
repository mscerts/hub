// The site's search: the names it knows an exam page by (src/utils/search-names.mjs), the order of its results
// (src/utils/search-ranking.ts), and the build's checks that every exam page has its official name and code there and
// every page that is only a record its mark (scripts/verify-public-routes.mjs).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  verifyExamSearchNames,
  verifyPastPages,
} from "../../scripts/verify-public-routes.mjs";
import { searchNames } from "../../src/utils/search-names.mjs";
import { bestSections, rankResults } from "../../src/utils/search-ranking.ts";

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
      code: "AZ-104",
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
    { code: "DP-1000", title: "DP-1000 Study Materials" },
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
  assert.match(shell, /`exam:\$\{searchNames\.code\}`/);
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
  `<title>${title}</title><header data-pagefind-meta="exam:${searchTitle.split(" ")[0]}"><h1 data-docs-title data-pagefind-meta="title:${searchTitle}">x</h1></header>`;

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
  assert.equal(errors.length, 3);
  assert.match(errors[0], /az-104\/: .* the exam code AZ-104/);
  assert.match(
    errors[1],
    /\/certs\/azure\/az-104\/: .*"Microsoft Azure Administrator" \(it gets none\)/,
  );
  assert.match(
    errors[2],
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

test("a page that is only a record comes after the pages that still count, but first for its own name", () => {
  const order = (results, past) =>
    rankResults(
      results.map(([id, score]) => ({ id, score })),
      new Set(past),
    ).map(({ id }) => id);
  // the scores of the site's index on December 29, 2026: the words of a title decide most of them
  assert.deepEqual(
    order(
      [
        ["courses/ai-500", 18.97],
        ["archive/vouchers/ai500beta", 18.87],
        ["azure/ai-500", 18.81],
        ["archive", 0.55],
      ],
      ["archive/vouchers/ai500beta"],
    ),
    ["courses/ai-500", "azure/ai-500", "archive/vouchers/ai500beta", "archive"],
  );
  assert.deepEqual(
    order(
      [
        ["archive/microsoft365/ms-102", 20.7],
        ["changelog/ab-650", 1.96],
      ],
      ["archive/microsoft365/ms-102"],
    ),
    ["archive/microsoft365/ms-102", "changelog/ab-650"],
  );
  const found = [{ id: "a", score: 1 }];
  assert.notEqual(rankResults(found, new Set()), found, "a new list");
});

test("the links under a result are the sections that fit the question best", () => {
  // a page as Pagefind gives it: `sections` are [id, heading, text], a word of a heading weighs 4, any other one 1
  const page = (question, sections, title) => {
    const stems = question
      .toLowerCase()
      .split(" ")
      .map((word) => word.replace(/(y|ies|s|ing)$/, ""));
    const words = [];
    const sub_results = sections.map(([id, heading, text]) => {
      const weighted_locations = [];
      for (const [part, weight] of [
        [heading, 4],
        [text, 1],
      ])
        for (const word of part.split(" ")) {
          const plain = word.toLowerCase().replace(/[^a-z0-9-]/g, "");
          const parts = [plain, ...plain.split("-")];
          if (stems.some((stem) => parts.some((p) => p.startsWith(stem))))
            weighted_locations.push({ location: words.length, weight });
          words.push(word);
        }
      return {
        title: heading,
        url: id ? `/certs/x/#${id}` : "/certs/x/",
        weighted_locations,
      };
    });
    return { raw_content: words.join(" "), sub_results, meta: { title } };
  };
  const links = (question, sections, title) =>
    bestSections(page(question, sections, title), question).map(
      ({ url }) => url.split("#")[1],
    );
  const access = [
    ["", "The page", "conditional access policy"],
    ["audience", "Audience profile", "access access access access access"],
    ["fundamentals", "Fundamentals", "Conditional Access policies"],
    ["implement", "Implement conditional access policies", "text"],
    ["vault", "Configure access to Key Vault", "policy conditions access"],
    ["oauth", "Manage OAuth", "access"],
  ];
  assert.deepEqual(links("conditional access policy", access), [
    "implement",
    "fundamentals",
    "vault",
  ]);
  // words that every section has say nothing, unless there is no other one
  const booking = [
    ["rules", "What to do and how", "how to do it to an end"],
    ["book", "Booking", "the exam-area"],
  ];
  assert.deepEqual(links("how to book an area", booking), ["book", "rules"]);
  assert.deepEqual(links("how to", booking), ["rules", "book"]);
  // the whole page is about the words of its title: "Study" is no "studio", "Exams" is what "exam" asks for
  const areas = [
    ["mentions", "How the areas changed", "AI-103 text analysis"],
    ["area", "Implement text analysis solutions", "x"],
  ];
  const title = "AI-103 Study Guide Changes";
  assert.deepEqual(links("ai-103 text analysis", areas), ["mentions", "area"]);
  assert.deepEqual(links("ai-103 text analysis", areas, title), [
    "area",
    "mentions",
  ]);
  assert.deepEqual(links("ai-103", areas, title), ["mentions", "area"]);
  const studio = [
    ["study", "Exam", "exam"],
    ["studio", "Tools", "studio exam"],
  ];
  assert.deepEqual(links("studio exams", studio, "Study for Exam X"), [
    "studio",
    "study",
  ]);
  // the order of the page among sections that fit alike, and no more than three
  const alike = ["a", "b", "c", "d"].map((id) => [id, `Exam ${id}`, "text"]);
  assert.deepEqual(links("exam", alike), ["a", "b", "c"]);
  // every area of a course has a "Fundamentals" part: the best of them is listed, once
  assert.deepEqual(
    links("access policy", [
      ["first", "Fundamentals", "access"],
      ["second", "Fundamentals", "access policy"],
      ["skill", "Configure access", "text"],
    ]),
    ["second", "skill"],
  );
  assert.deepEqual(bestSections({}, "exam"), []);
});

test("the search box ranks its results with the marked pages, and shows the best sections of each", () => {
  const box = read("src/components/ui/SiteSearch.astro");
  assert.match(box, /api\.search\(query, \{ filters: pastPages \}\)/);
  assert.match(box, /matches = rankResults\(/);
  assert.match(box, /subResults: bestSections\(result, question\)/);
});

test("archived pages and paused offers are marked for the search, and no other page", async () => {
  const dir = mkdtempSync(join(tmpdir(), "past-pages-"));
  const build = (route, mark) => {
    mkdirSync(join(dir, "certs", route), { recursive: true });
    writeFileSync(
      join(dir, "certs", route, "index.html"),
      `<article data-pagefind-body${mark ? ' data-pagefind-filter="past:yes"' : ""}>x</article>`,
    );
  };
  build("archive", false);
  build("archive/azure/az-800", true);
  build("vouchers/datadays", true);
  build("vouchers/levelup", false);
  build("azure/az-104", false);
  assert.deepEqual(await verifyPastPages(dir), { checked: 2, errors: [] });
  build("archive/vouchers/ai500beta", false);
  build("azure/ai-500", true);
  const { errors } = await verifyPastPages(dir);
  assert.equal(errors.length, 2);
  assert.match(
    errors.join("\n"),
    /archive\/vouchers\/ai500beta.*without the mark/,
  );
  assert.match(errors.join("\n"), /certs\/azure\/ai-500.*not archived/);
});

test("a page of the archive and a paused offer are the pages that the shell marks", () => {
  const shell = read("src/components/docs/DocsShell.astro");
  assert.match(shell, /past = archiveNotice !== undefined/);
  assert.match(
    shell,
    /data-pagefind-filter=\{past \? "past:yes" : undefined\}/,
  );
  assert.match(
    read("src/pages/certs/[...slug].astro"),
    /entry\.id\.startsWith\("vouchers\/"\) && !entry\.data\.voucherCategory/,
  );
});
