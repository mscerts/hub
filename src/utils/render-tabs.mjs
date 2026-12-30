import { parseFragment, serialize } from "parse5";
import {
  examResource,
  RESOURCE_FACETS,
  resourceLabels,
} from "./exam-resource.mjs";

const EXAM_PAGE =
  /^\/certs\/(?:aibusiness|azure|dynamics|github|microsoft365|office|power|security)\/[a-z]+-\d+\/?$/i;

const attribute = (node, name) =>
  node.attrs?.find((attr) => attr.name === name)?.value;
const hasClass = (node, name) =>
  (attribute(node, "class") ?? "").split(/\s+/).includes(name);
const textOf = (node) =>
  node.nodeName === "#text"
    ? node.value
    : (node.childNodes ?? []).map(textOf).join("");
const find = (node, matches) => [
  ...(matches(node) ? [node] : []),
  ...(node.childNodes ?? []).flatMap((child) => find(child, matches)),
];

/** A node with one text in it, made for this parent. */
function textElement(markup, text, parentNode) {
  const [node] = parseFragment(markup).childNodes;
  node.childNodes.push({ nodeName: "#text", value: text, parentNode: node });
  node.parentNode = parentNode;
  return node;
}

/**
 * Writes the properties of a resource into its card: as attributes for the filters (ExamResourceControls.astro), and
 * as a line of text for the reader. What the page says on the card or on its tab wins over what the address tells.
 */
function labelCard(card, group, groupLabel) {
  const [copy] = find(
    card,
    (node) => hasClass(node, "min-w-0") && !hasClass(node, "flex"),
  );
  const title = copy?.childNodes.find((node) => node.tagName);
  if (!title) return;
  const defaults = examResource(
    groupLabel,
    textOf(title).trim(),
    attribute(card, "href"),
  );
  const resource = {};
  for (const facet of RESOURCE_FACETS) {
    const name = `data-resource-${facet}`;
    resource[facet] =
      attribute(card, name) ?? attribute(group, name) ?? defaults[facet];
    card.attrs = [
      ...card.attrs.filter((attr) => attr.name !== name),
      { name, value: resource[facet] },
    ];
  }
  copy.childNodes.push(
    textElement(
      '<span data-resource-labels data-pagefind-ignore class="mt-1.5 block text-xs leading-normal font-medium text-muted-foreground"></span>',
      resourceLabels(resource),
      copy,
    ),
  );
}

/** The tabs of an exam page as one list: every group with its name as a heading, and a line of labels on every card. */
function renderResourceGroups(fragment, panels, level) {
  const labels = panels.map((panel) => attribute(panel, "data-docs-tab-label"));
  const slug = labels.join("-").toLowerCase();
  const groups = [];
  for (const [index, panel] of panels.entries()) {
    const label = labels[index];
    const id = `docs-tabs-${slug}-${index}-${label.toLowerCase()}`;
    panel.attrs = [
      ...panel.attrs.filter(({ name }) => name.startsWith("data-resource-")),
      { name: "data-resource-group", value: label },
      { name: "id", value: id },
      { name: "class", value: "mb-8 scroll-mt-24" },
    ];
    const cards = find(panel, (node) => hasClass(node, "docs-link-card"));
    // an empty grid of cards is no content
    if (cards.length === 0 && !textOf(panel).trim()) continue;
    for (const card of cards) labelCard(card, panel, label);
    panel.childNodes.unshift(
      textElement(
        `<h${level + 1} data-pagefind-ignore class="m-0 text-lg font-semibold text-foreground"></h${level + 1}>`,
        label,
        panel,
      ),
    );
    groups.push({ label, id });
  }
  return { html: serialize(fragment), resourceBox: true, groups, tabs: [] };
}

/**
 * Prepares the panels of a set of tabs (Tabs.astro): their IDs, their roles and which one is open. On an exam page
 * they become the groups of one list instead (`resourceBox`).
 * @param {string} html the rendered panels
 * @param {string} idPrefix
 * @param {string} [pathname] the address of the page
 * @param {number} [level] the level of the names of the tabs as headings (Tabs.astro)
 * @returns {{ html: string, tabs: { label: string, id: string }[], resourceBox?: boolean,
 *   groups?: { label: string, id: string }[] }}
 */
export function renderTabPanels(html, idPrefix, pathname = "", level = 2) {
  const fragment = parseFragment(html);
  const panels = fragment.childNodes.filter((node) =>
    node.attrs?.some((attr) => attr.name === "data-docs-tabs-content"),
  );
  if (EXAM_PAGE.test(pathname))
    return renderResourceGroups(fragment, panels, level);
  const tabs = panels.map((panel, index) => {
    const label = attribute(panel, "data-docs-tab-label") || `Tab ${index + 1}`;
    const id = `${idPrefix}-panel-${index}`;
    const attributes = new Map(
      panel.attrs.map(({ name, value }) => [name, value]),
    );
    attributes.set("id", id);
    attributes.set("role", "tabpanel");
    attributes.set("aria-labelledby", `${id}-tab`);
    attributes.set("tabindex", "0");
    if (index === 0) attributes.delete("hidden");
    else attributes.set("hidden", "");
    panel.attrs = [...attributes].map(([name, value]) => ({ name, value }));
    panel.childNodes.unshift(
      textElement(
        // the name of the tab for a reader without scripts, for paper and for the search
        `<h${level} hidden data-docs-tab-fallback class="mt-8 mb-2 text-xl leading-[1.3] font-bold text-foreground"></h${level}>`,
        label,
        panel,
      ),
    );
    return { label, id };
  });
  return { html: serialize(fragment), tabs };
}
