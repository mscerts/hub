import test from "node:test";
import assert from "node:assert/strict";
import { parseFragment, serializeOuter } from "parse5";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { renderTabPanels } from "../../src/utils/render-tabs.mjs";
import { examResource } from "../../src/utils/exam-resource.mjs";

const panelsOf = (html) =>
  parseFragment(html).childNodes.filter((node) =>
    node.attrs?.some((attr) => attr.name === "data-docs-tabs-content"),
  );
const attr = (node, name) =>
  node.attrs.find((item) => item.name === name)?.value;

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
  assert.match(html, /data-docs-tab-fallback="">Text &amp; docs<\/h3>/);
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
