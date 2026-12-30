import test from "node:test";
import assert from "node:assert/strict";
import { parseFragment, serializeOuter } from "parse5";
import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { renderTabPanels } from "../../src/utils/render-tabs.mjs";
import {
  examResource,
  resourceLabels,
} from "../../src/utils/exam-resource.mjs";

const panelsOf = (html) =>
  parseFragment(html).childNodes.filter((node) =>
    node.attrs?.some((attr) => attr.name === "data-docs-tabs-content"),
  );
const attr = (node, name) =>
  node.attrs.find((item) => item.name === name)?.value;
const textOf = (node) =>
  node.nodeName === "#text"
    ? node.value
    : (node.childNodes ?? []).map(textOf).join("");
/** A card as LinkCard.astro writes it, as far as the resource list reads it. */
const card = (title, href, attrs = "") =>
  `<a href="${href}" class="docs-link-card flex" ${attrs}><span class="flex min-w-0"><span class="grid"></span><span class="min-w-0"> <span>${title}</span><span>About it</span></span></span></a>`;
const group = (label, content, attrs = "") =>
  `<div data-docs-tabs-content data-docs-tab-label="${label}" ${attrs}>${content}</div>`;

test("exam filters distinguish paid tests, books, hub courses and restricted training", () => {
  assert.deepEqual(
    examResource("Tests", "MeasureUp Assessment", "https://www.measureup.com/"),
    {
      source: "Third-party",
      provider: "MeasureUp",
      format: "Practice test",
      access: "Paid",
    },
  );
  assert.equal(examResource("Text", "KQL", "https://amzn.to/").format, "Book");
  assert.equal(
    examResource("Text", "Study Guide Course", "/certs/courses/az-104/").source,
    "MSFTHub",
  );
  assert.equal(
    examResource("Videos", "ESI", "https://esi.microsoft.com/").access,
    "Restricted",
  );
});

test("a resource is called what it is, not after the tab it stands in", () => {
  const learn = "https://learn.microsoft.com";
  for (const [group, title, href, format] of [
    [
      "Misc",
      "Microsoft Azure Free Account",
      "https://azure.microsoft.com/free",
      "Free account",
    ],
    [
      "Misc",
      "Microsoft 365 E5 Developer Tenant",
      "https://developer.microsoft.com/x",
      "Practice environment",
    ],
    [
      "Misc",
      "KodeKloud Azure Playground",
      "https://kodekloud.com/x",
      "Practice environment",
    ],
    [
      "Misc",
      "Schedule a Certiport Exam",
      "https://certiport.pearsonvue.com/x",
      "Exam booking",
    ],
    [
      "Misc",
      "Microsoft Applied Skills: Load Testing",
      `${learn}/credentials/applied-skills/x`,
      "Applied Skills",
    ],
    [
      "Misc",
      "Study guide for the Applied Skills assessment",
      `${learn}/credentials/applied-skills/resources/study-guides/x`,
      "Study guide",
    ],
    [
      "Misc",
      "Microsoft Agent Academy",
      "https://microsoft.github.io/agent-academy/",
      "Course",
    ],
    [
      "Misc",
      "Python, John Savill",
      "https://www.youtube.com/watch?v=x",
      "Video",
    ],
    ["Misc", "A thing nobody has named", "https://unknown.example/x", "Misc"],
    // "labs" is a word of its own: Whizlabs sells courses
    [
      "Paid",
      "WhizLabs Coursera Course",
      "https://www.coursera.org/x",
      "Course",
    ],
    [
      "Paid",
      "Cloudguides Follow Labs AZ-104",
      "https://www.cloudguides.com/x",
      "Lab",
    ],
    // a page of Microsoft's documentation or help is no course; training and our own courses are
    [
      "Text",
      "AI Agent Orchestration Patterns",
      `${learn}/azure/architecture/x`,
      "Documentation",
    ],
    [
      "Text",
      "Excel Help & Learning",
      "https://support.microsoft.com/excel",
      "Documentation",
    ],
    ["Text", "Manage your tenant", `${learn}/training/paths/x`, "Course"],
    ["Text", "AZ-104 Study Guide Course", "/certs/courses/az-104/", "Course"],
  ])
    assert.equal(examResource(group, title, href).format, format, title);
});

test("no resource of an exam page only says Misc", () => {
  const root = join(import.meta.dirname, "../..");
  let cards = 0;
  for (const file of globSync("src/content/{docs,archive}/*/*.mdx", {
    cwd: root,
  })) {
    const page = readFileSync(join(root, file), "utf8").replace(
      /\{\/\*[\s\S]*?\*\/\}/g,
      "",
    );
    for (const [, own, content] of page.matchAll(
      /<TabItem([^>]*\blabel="Misc"[^>]*)>([\s\S]*?)<\/TabItem>/g,
    ))
      for (const [, attributes] of content.matchAll(
        /<LinkCard\s([^>]*?)\/>/g,
      )) {
        const read = (name, text = attributes) =>
          text.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
        const written = "data-resource-format";
        const format =
          read(written) ??
          read(written, own) ??
          examResource("Misc", read("title"), read("href")).format;
        cards++;
        assert.ok(
          format && format !== "Misc",
          `${file}: "${read("title")}" only says "Misc". Say what it is, with a line in the table "kinds" of src/utils/exam-resource.mjs or with ${written} on the card.`,
        );
      }
  }
  assert.ok(cards > 60, `${cards} cards read`);
});

test("exam resources stay visible and preserve old tab targets", () => {
  const labels = ["Text", "Videos", "Tests", "Paid", "Misc"];
  const markup = labels
    .map(
      (label) =>
        `<div data-docs-tabs-content data-docs-tab-label="${label}"><a href="/${label.toLowerCase()}">${label}</a></div>`,
    )
    .join("");
  for (const path of [
    "/certs/courses/az-104/",
    "/certs/archive/azure/az-800/",
    "/certs/labs/azure/az-104/",
  ]) {
    assert.equal(renderTabPanels(markup, "tabs", path).tabs.length, 5);
  }
  const { html, tabs, resourceBox } = renderTabPanels(
    markup,
    "pilot",
    "/certs/azure/az-104/",
  );
  assert.deepEqual(tabs, []);
  assert.doesNotMatch(html, /role="tabpanel"|data-docs-tabs-content/);
  const box = parseFragment(html);
  assert.equal(resourceBox, true);
  for (const [index, label] of labels.entries()) {
    const group = box.childNodes[index];
    assert.equal(attr(group, "data-resource-group"), label);
    assert.equal(attr(group, "hidden"), undefined);
    assert.match(
      serializeOuter(group),
      new RegExp(`href="/${label.toLowerCase()}"`),
    );
    assert.ok(
      html.includes(
        `id="docs-tabs-text-videos-tests-paid-misc-${index}-${label.toLowerCase()}"`,
      ),
    );
  }
});

test("every group of an exam page has its name as a heading, and the row of links leads to it", () => {
  const { html, groups } = renderTabPanels(
    group("Text", card("Microsoft Learn", "https://learn.microsoft.com/x")) +
      group("Videos", '<div class="grid"></div>') +
      group("Tests", "<aside><p>No practice assessment yet.</p></aside>") +
      group("Paid", "<!-- nothing yet -->") +
      group("Misc &amp; more", card("KC7", "https://kc7cyber.com/")),
    "docs-tabs-1",
    "/certs/security/sc-200/",
  );
  const boxes = parseFragment(html).childNodes;
  assert.deepEqual(
    boxes.map((box) =>
      box.childNodes.filter(({ tagName }) => tagName === "h3").map(textOf),
    ),
    // a group without a resource or a note has no heading and no link
    [["Text"], [], ["Tests"], [], ["Misc & more"]],
  );
  assert.deepEqual(
    groups.map(({ label }) => label),
    ["Text", "Tests", "Misc & more"],
  );
  const ids = boxes.map((box) => attr(box, "id"));
  for (const { id } of groups) assert.ok(ids.includes(id), id);
});

test("a card says in plain text who made it, what it is and what it costs", () => {
  const { html } = renderTabPanels(
    group(
      "Text",
      card(
        "Microsoft Learn",
        "https://learn.microsoft.com/training/courses/az-104t00",
      ) +
        card("AZ-104 Study Guide Course", "/certs/courses/az-104/") +
        card(
          "The Definitive Guide to KQL",
          "https://amzn.to/4jyHkVF",
          'data-resource-source="Microsoft"',
        ),
    ) +
      group(
        "Videos",
        card("John Savill - Study Cram", "https://www.youtube.com/watch?v=1") +
          card("A series", "https://www.youtube.com/playlist?list=1"),
        'data-resource-access="Restricted"',
      ),
    "docs-tabs-1",
    "/certs/azure/az-104/",
  );
  const cards = (node) => [
    ...(node.tagName === "a" ? [node] : []),
    ...(node.childNodes ?? []).flatMap(cards),
  ];
  const labels = (node) =>
    attr(node, "data-resource-labels") !== undefined
      ? textOf(node)
      : (node.childNodes ?? [])
          .filter(({ attrs }) => attrs)
          .map(labels)
          .find(Boolean);
  const list = parseFragment(html).childNodes.flatMap(cards);
  const words = (line) => line.replaceAll("\u00a0", " ");
  assert.deepEqual(list.map(labels).map(words), [
    // the name says already that it is Microsoft's
    "Microsoft Learn · Course · Free",
    "MSFTHub · Course · Free",
    "Microsoft · Amazon · Book · Paid",
    "Third-party · John Savill · Video · Restricted",
    "Third-party · YouTube · Video · Restricted",
  ]);
  // the filters read the same words from the card
  assert.deepEqual(
    ["source", "provider", "format", "access"].map((facet) =>
      attr(list[2], `data-resource-${facet}`),
    ),
    ["Microsoft", "Amazon", "Book", "Paid"],
  );
  assert.doesNotMatch(html, /<button/);
  // the line wraps only between two labels, and the dot stays with the label before it
  assert.equal(
    resourceLabels({
      source: "Third-party",
      provider: "Udemy",
      format: "Course,Video",
      access: "Paid,Free preview",
    }),
    "Third-party\u00a0· Udemy\u00a0· Course,\u00a0Video\u00a0· Paid,\u00a0Free\u00a0preview",
  );
});

test("wrapped mobile tabs keep a visible selected-state border", () => {
  const source = readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      "../../src/components/docs/preline/Tabs.astro",
    ),
    "utf8",
  );
  const triggerClass = source.match(/class="([^"]+)"\s*>\s*\{label\}/)?.[1];
  assert.ok(triggerClass, "tab trigger class is present");
  assert.match(triggerClass, /aria-selected:border-primary/);
  assert.match(triggerClass, /sm:aria-selected:border-primary/);
  assert.match(triggerClass, /aria-selected:bg-muted/);
  assert.match(triggerClass, /sm:aria-selected:bg-transparent/);
});

test("server tabs label and hide panels before scripts run, preserving escaped text and rich HTML", () => {
  const { html, tabs } = renderTabPanels(
    '<div data-docs-tabs-content data-docs-tab-label="Text &amp; docs"><p>A <strong>resource</strong></p></div><div data-docs-tabs-content data-docs-tab-label="Videos"><a href="https://example.org/">Watch</a></div>',
    "group-1",
  );
  const panels = panelsOf(html);
  assert.deepEqual(tabs, [
    { label: "Text & docs", id: "group-1-panel-0" },
    { label: "Videos", id: "group-1-panel-1" },
  ]);
  assert.equal(attr(panels[0], "hidden"), undefined);
  assert.equal(attr(panels[1], "hidden"), "");
  assert.equal(attr(panels[0], "aria-labelledby"), "group-1-panel-0-tab");
  assert.match(html, /<strong>resource<\/strong>/);
  assert.match(
    html,
    /<h2 hidden="" data-docs-tab-fallback="" class="[^"]+">Text &amp; docs<\/h2>/,
  );
});

test("outer tab preparation does not relabel or re-ID nested groups", () => {
  const inner = renderTabPanels(
    '<div data-docs-tabs-content data-docs-tab-label="Inner">Inner body</div>',
    "inner",
  );
  const outer = renderTabPanels(
    `<div data-docs-tabs-content data-docs-tab-label="Outer"><div data-docs-tabs><div data-docs-tabs-content-wrapper>${inner.html}</div></div></div>`,
    "outer",
  );
  assert.equal(outer.tabs.length, 1);
  assert.match(outer.html, /id="inner-panel-0"/);
  assert.match(outer.html, /id="outer-panel-0"/);
});

test("Microsoft's course recordings, readiness zone and exam prep videos share the Microsoft Learn filter", () => {
  for (const [title, href, format] of [
    [
      "Microsoft Learn AZ-104 Course on YouTube",
      "https://aka.ms/AZ-104onYouTube",
      "Course,Video",
    ],
    [
      "Microsoft Learn Exam Readiness Zone",
      "https://learn.microsoft.com/shows/exam-readiness-zone/x",
      "Video",
    ],
    [
      "Microsoft Learn Exam Prep Videos",
      "https://aka.ms/AB730-ExamPrep",
      "Video",
    ],
  ]) {
    assert.deepEqual(
      examResource("Videos", title, href),
      {
        source: "Microsoft",
        provider: "Microsoft Learn",
        format,
        access: "Free",
      },
      title,
    );
  }
});

test("what a resource of another website costs is only said when somebody has looked", () => {
  const cost = (group, href, title = "A resource") =>
    examResource(group, title, href).access;
  // nobody has looked at this website: "Free" was a guess, and wrong for three of the ten websites it was said of
  assert.equal(cost("Videos", "https://unknown.example/x"), "Check provider");
  assert.equal(cost("Misc", "https://www.kodekloud.com/x"), "Check provider");
  // a website with free and paid material: the free card says so itself (AZ-900, AZ-104, AZ-700)
  assert.equal(
    cost("Videos", "https://learn.cloudlee.io/p/x"),
    "Check provider",
  );
  for (const code of ["AZ-900", "AZ-104", "AZ-700"])
    assert.match(
      readFileSync(
        new URL(`../../src/content/docs/azure/${code}.mdx`, import.meta.url),
        "utf8",
      ),
      /href="https:\/\/(?:learn\.cloudlee\.io\/p\/getting-started-with-azure|www\.netacad\.com\/[^"]+)"[^>]*data-resource-access="Free"/,
      code,
    );
  for (const [href, access] of [
    ["https://kc7cyber.com/", "Free"],
    ["https://www.youtube.com/watch?v=x", "Free"],
    ["https://github.com/someone/notes", "Free"],
    ["https://fabricforge.ai/catalog/", "Paid,Free trial"],
    ["https://www.exampro.co/x", "Paid,Free preview"],
    ["https://learn.microsoft.com/training/x", "Free"],
    ["https://github.com/microsoft/x", "Free"],
    ["/certs/courses/az-104/", "Free"],
  ])
    assert.equal(cost("Videos", href), access, href);
  // what stands in the Paid tab is paid, whatever the website
  assert.equal(cost("Paid", "https://unknown.example/x"), "Paid");
  assert.equal(cost("Paid", "https://www.exampro.co/az-104"), "Paid");
});

test("non-panel content is preserved and labels cannot inject HTML", () => {
  const result = renderTabPanels(
    '<!-- note --><p>Before</p><div data-docs-tabs-content data-docs-tab-label="&lt;script&gt;alert(1)&lt;/script&gt;">Body</div>',
    "safe",
  );
  assert.match(result.html, /<p>Before<\/p>/);
  const elements = (node) => [
    node,
    ...(node.childNodes ?? []).flatMap(elements),
  ];
  assert.equal(
    elements(parseFragment(result.html)).some(
      (node) => node.tagName === "script",
    ),
    false,
  );
  assert.equal(result.tabs[0].label, "<script>alert(1)</script>");
  assert.deepEqual(renderTabPanels("", "empty"), { html: "", tabs: [] });
});
