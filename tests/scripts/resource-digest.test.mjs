import assert from "node:assert/strict";
import test from "node:test";
import {
  EXAM_AREAS,
  canonicalPage,
  collectResources,
  diffResources,
  linkCards,
  normalizeHref,
} from "../../scripts/lib/resource-digest.mjs";

// The digest is a pure function of page text: the tests feed it trimmed page
// records and check what comes out. No disk, no network, no clock.

const examPage = (code, text) => ({
  path: `src/content/docs/azure/${code}.mdx`,
  text,
});
const labPage = (code, text) => ({
  path: `src/content/docs/labs/azure/${code}.mdx`,
  text,
});

const card = (title, href) => `<LinkCard title="${title}" href="${href}" />`;

test("canonicalPage maps active exam and lab pages, nothing else", () => {
  assert.equal(
    canonicalPage("src/content/docs/azure/AZ-800.mdx"),
    "/certs/azure/az-800/",
  );
  assert.equal(
    canonicalPage("src/content/docs/labs/security/sc-100.mdx"),
    "/certs/labs/security/sc-100/",
  );
  // Only the eight areas.
  assert.equal(canonicalPage("src/content/docs/courses/az-800.mdx"), null);
  assert.equal(canonicalPage("src/content/docs/vouchers/betaexams.mdx"), null);
  assert.equal(canonicalPage("src/content/docs/guide/intro.mdx"), null);
  assert.equal(
    canonicalPage("src/content/archive/labs/azure/az-800.mdx"),
    null,
  );
  assert.equal(canonicalPage("src/content/blog/post.mdx"), null);
  assert.deepEqual(EXAM_AREAS, [
    "aibusiness",
    "azure",
    "dynamics",
    "github",
    "microsoft365",
    "office",
    "power",
    "security",
  ]);
});

test("draft pages are skipped, active pages are read", () => {
  const withDraft =
    "---\ntitle: X\ndraft: true\n---\n" + card("T", "https://example.com/a");
  const active = "---\ntitle: X\n---\n" + card("T", "https://example.com/a");
  assert.deepEqual(collectResources([examPage("AZ-800", withDraft)]), []);
  assert.equal(
    collectResources([examPage("AZ-800", tabsWrap(active))]).length,
    1,
  );
});

test("only literal external https LinkCards are collected", () => {
  const text = [
    card("Internal", "/certs/prepare/fundamentals/"),
    card("Tracking-free", "http://example.com/insecure"),
    "<LinkCard title={dynamic} href={variable} />",
    '<LinkCard title="Literal" href="https://example.com/ok?WT.mc_id=studentamb_165290" />',
  ].join("\n");
  const collected = collectResources([examPage("AZ-800", tabsWrap(text))]);
  assert.deepEqual(
    collected.map((entry) => entry.url),
    ["https://example.com/ok?WT.mc_id=studentamb_165290"],
  );
});

const tabsWrap = (inner) =>
  `<Tabs>\n  <TabItem label="Text">\n${inner}\n  </TabItem>\n</Tabs>`;

test("comments and frontmatter and code fences are stripped", () => {
  const text = [
    "---\ntitle: AZ-800 Study Materials\ndescription: see https://example.com/frontmatter\n---",
    '{/* <LinkCard title="Commented" href="https://example.com/commented" /> */}',
    '<!-- <LinkCard title="Html" href="https://example.com/html" /> -->',
    '```mdx\n<LinkCard title="Fenced" href="https://example.com/fenced" />\n```',
    card("Real", "https://example.com/real"),
  ].join("\n");
  const collected = collectResources([examPage("AZ-800", tabsWrap(text))]);
  assert.deepEqual(
    collected.map((entry) => entry.url),
    ["https://example.com/real"],
  );
});

test("exam page: the Get Started card outside Tabs is excluded, tab cards kept", () => {
  const text = [
    '<Card title="Get Started">',
    card(
      "Exam",
      "https://learn.microsoft.com/credentials/certifications/exams/az-800",
    ),
    card(
      "Guide",
      "https://learn.microsoft.com/credentials/certifications/resources/study-guides/az-800",
    ),
    "</Card>",
    tabsWrap(card("Tab resource", "https://example.com/tab")),
  ].join("\n");
  assert.deepEqual(
    collectResources([examPage("AZ-800", text)]).map((entry) => entry.url),
    ["https://example.com/tab"],
  );
});

test("lab pages are taken whole: the Get Started scope does not apply", () => {
  const text = [
    '<Card title="Get Started">',
    card("Exam Labs", "/certs/labs/azure/az-800/"),
    "</Card>",
    tabsWrap(card("Lab resource", "https://example.com/lab")),
  ].join("\n");
  assert.deepEqual(
    collectResources([labPage("az-800", text)]).map((entry) => entry.url),
    ["https://example.com/lab"],
  );
});

test("destinations group once; url and title come from the first card, pages sort", () => {
  const same =
    "https://learn.microsoft.com/training/courses/az-800t00?WT.mc_id=studentamb_165290";
  const collected = collectResources([
    examPage("AZ-801", tabsWrap(card("Course on AZ-801", same))),
    examPage("AZ-800", tabsWrap(card("Course on AZ-800", same))),
  ]);
  // Files are processed in path order, so the first card in that order wins.
  assert.deepEqual(collected, [
    {
      url: same,
      title: "Course on AZ-800",
      pages: ["/certs/azure/az-800/", "/certs/azure/az-801/"],
    },
  ]);
});

test("the same destination under a locale segment or without tracking is one group", () => {
  const collected = collectResources([
    examPage(
      "AZ-800",
      tabsWrap(
        card(
          "A",
          "https://learn.microsoft.com/en-us/training/courses/az-800t00",
        ),
      ),
    ),
    examPage(
      "AZ-801",
      tabsWrap(
        card(
          "B",
          "https://learn.microsoft.com/training/courses/az-800t00?WT.mc_id=studentamb_165290",
        ),
      ),
    ),
  ]);
  assert.equal(collected.length, 1);
  assert.equal(collected[0].pages.length, 2);
  // The href as first written (here with the locale) is what the entry keeps.
  assert.equal(
    collected[0].url,
    "https://learn.microsoft.com/en-us/training/courses/az-800t00",
  );
});

test("meaningful query parameters and fragments are part of the destination", () => {
  const plain = normalizeHref("https://learn.microsoft.com/api/catalog/?uid=a");
  const other = normalizeHref("https://learn.microsoft.com/api/catalog/?uid=b");
  const fragmented = normalizeHref("https://example.com/guide#u44");
  assert.notEqual(plain, other);
  assert.notEqual(fragmented, normalizeHref("https://example.com/guide"));
  // Parameter order is not a difference.
  assert.equal(
    normalizeHref("https://example.com/p?a=1&b=2"),
    normalizeHref("https://example.com/p?b=2&a=1"),
  );
  // The tracking parameter is stripped, but only on a Microsoft host; on
  // another host's site it is a query value like any other.
  assert.equal(
    normalizeHref("https://learn.microsoft.com/p?WT.mc_id=x"),
    normalizeHref("https://learn.microsoft.com/p"),
  );
  assert.notEqual(
    normalizeHref("https://example.com/p?WT.mc_id=x"),
    normalizeHref("https://example.com/p"),
  );
  // The output href is preserved as written.
  const collected = collectResources([
    examPage(
      "AZ-800",
      tabsWrap(
        card("T", "https://example.com/p?WT.mc_id=studentamb_165290#top"),
      ),
    ),
  ]);
  assert.equal(
    collected[0].url,
    "https://example.com/p?WT.mc_id=studentamb_165290#top",
  );
});

test("only a leading Microsoft locale segment and only the Microsoft tracking parameter are normalized", () => {
  // A leading locale on a Microsoft host is the same page without it.
  assert.equal(
    normalizeHref(
      "https://learn.microsoft.com/en-us/training/courses/az-800t00",
    ),
    normalizeHref("https://learn.microsoft.com/training/courses/az-800t00"),
  );
  // A locale deeper in the path is part of the page address, not a locale.
  assert.notEqual(
    normalizeHref(
      "https://learn.microsoft.com/training/en-us/courses/az-800t00",
    ),
    normalizeHref("https://learn.microsoft.com/training/courses/az-800t00"),
  );
  // On any other host nothing is stripped, leading locale included.
  assert.notEqual(
    normalizeHref("https://example.com/en-us/guide"),
    normalizeHref("https://example.com/guide"),
  );
  // External path case is part of the address: a GitHub branch or file name
  // keeps its casing, and two different casings are two different pages.
  const branch = normalizeHref(
    "https://github.com/MicrosoftLearning/AZ-800-Administering-Windows-Server-Hybrid-Core-Infrastructure/blob/master/Instructions/Labs/LAB_01ConfigureADDS.md",
  );
  assert.equal(
    branch,
    normalizeHref(
      "https://github.com/MicrosoftLearning/AZ-800-Administering-Windows-Server-Hybrid-Core-Infrastructure/blob/master/Instructions/Labs/LAB_01ConfigureADDS.md",
    ),
  );
  assert.notEqual(
    branch,
    normalizeHref(
      "https://github.com/MicrosoftLearning/AZ-800-Administering-Windows-Server-Hybrid-Core-Infrastructure/blob/master/instructions/labs/lab_01configureadds.md",
    ),
  );
  assert.notEqual(
    normalizeHref("https://github.com/teriaavibes/AZ-800-Repo"),
    normalizeHref("https://github.com/teriaavibes/az-800-repo"),
  );
  // www. and its absence are different domains, not spelling.
  assert.notEqual(
    normalizeHref("https://www.example.com/guide"),
    normalizeHref("https://example.com/guide"),
  );
  // A trailing slash is a different address than its bare path.
  assert.notEqual(
    normalizeHref("https://example.com/guide/"),
    normalizeHref("https://example.com/guide"),
  );
  // Lowercase host, uppercase path.
  assert.equal(
    normalizeHref("https://EXAMPLE.com/Guide#Top"),
    normalizeHref("https://example.com/Guide#Top"),
  );
});

test("collectResources is deterministic and serializable", () => {
  const files = [
    examPage("AZ-800", tabsWrap(card("B", "https://example.com/b"))),
    labPage("az-800", tabsWrap(card("A", "https://example.com/a"))),
  ];
  assert.deepEqual(
    collectResources(files),
    collectResources([...files].reverse()),
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(collectResources(files))),
    collectResources(files),
  );
});

test("diffResources: null is silent, [] is a real empty snapshot", () => {
  const after = [
    {
      url: "https://example.com/a",
      title: "A",
      pages: ["/certs/azure/az-800/"],
    },
  ];
  assert.deepEqual(diffResources(null, after), []);
  assert.deepEqual(diffResources([], after), after);
});

test("diffResources reports new destinations and new page associations only", () => {
  const before = [
    {
      url: "https://example.com/kept",
      title: "Kept",
      pages: ["/certs/azure/az-800/"],
    },
    {
      url: "https://example.com/gone",
      title: "Gone",
      pages: ["/certs/azure/az-800/"],
    },
  ];
  const after = [
    {
      url: "https://example.com/kept",
      title: "Kept",
      pages: ["/certs/azure/az-800/", "/certs/azure/az-801/"],
    },
    {
      url: "https://example.com/new",
      title: "New",
      pages: ["/certs/azure/az-801/"],
    },
  ];
  assert.deepEqual(diffResources(before, after), [
    {
      url: "https://example.com/kept",
      title: "Kept",
      pages: ["/certs/azure/az-801/"],
    },
    {
      url: "https://example.com/new",
      title: "New",
      pages: ["/certs/azure/az-801/"],
    },
  ]);
});

test("diffResources ignores title changes, reorder, moves and spelling of the href", () => {
  const before = [
    {
      url: "https://learn.microsoft.com/p?WT.mc_id=studentamb_165290",
      title: "Old title",
      pages: ["/certs/azure/az-800/"],
    },
    {
      url: "https://learn.microsoft.com/en-us/training/courses/az-800t00",
      title: "Course",
      pages: ["/certs/azure/az-800/"],
    },
  ];
  const after = [
    {
      url: "https://learn.microsoft.com/p",
      title: "New title",
      pages: ["/certs/azure/az-800/"],
    },
    {
      url: "https://learn.microsoft.com/training/courses/az-800t00?WT.mc_id=studentamb_165290",
      title: "Renamed",
      pages: ["/certs/azure/az-800/"],
    },
  ];
  assert.deepEqual(diffResources(before, after), []);
});

test("diffResources is deterministic in shape and order", () => {
  const after = collectResources([
    examPage("AZ-801", tabsWrap(card("Z", "https://example.com/z"))),
    labPage("az-800", tabsWrap(card("A", "https://example.com/a"))),
  ]);
  // The silent baseline returns a real [] (not a shape of `after`), and an
  // empty previous snapshot is a legitimate one: everything in `after` is an
  // addition.
  assert.deepEqual(diffResources(null, after), []);
  const additions = diffResources([], after);
  assert.ok(additions.length > 0);
  for (const entry of additions) {
    assert.equal(typeof entry.url, "string");
    assert.equal(typeof entry.title, "string");
    assert.ok(Array.isArray(entry.pages));
  }
});

test("linkCards and normalizeHref hold up on their own", () => {
  assert.deepEqual(linkCards('<LinkCard title="T" href="https://a.b/c" />'), [
    { href: "https://a.b/c", title: "T" },
  ]);
  assert.deepEqual(linkCards("<LinkCard title='T' href='https://a.b/c' />"), [
    { href: "https://a.b/c", title: "T" },
  ]);
  assert.deepEqual(linkCards('<LinkCard href="https://a.b/c" />'), [
    { href: "https://a.b/c", title: "https://a.b/c" },
  ]);
  assert.equal(normalizeHref("http://example.com/p"), null);
  assert.equal(normalizeHref("not a url"), null);
  assert.equal(normalizeHref("/certs/azure/az-800/"), null);
});
