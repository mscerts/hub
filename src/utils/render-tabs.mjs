import { parseFragment, serialize } from "parse5";

export function renderTabPanels(html, idPrefix, resourceControls) {
  const fragment = parseFragment(html);
  const panels = fragment.childNodes.filter((node) =>
    node.attrs?.some((attr) => attr.name === "data-docs-tabs-content"),
  );
  if (resourceControls) {
    const groups = [];
    const labels = panels.map((panel) =>
      panel.attrs.find((attr) => attr.name === "data-docs-tab-label"),
    );
    const slug = labels.map((label) => label.value.toLowerCase()).join("-");
    for (const [index, panel] of panels.entries()) {
      const label = labels[index].value;
      const anchor = parseFragment(
        `<span id="docs-tabs-${slug}-${index}-${label.toLowerCase()}"></span>`,
      ).childNodes[0];
      anchor.parentNode = panel;
      panel.childNodes.unshift(anchor);
      if (["Text", "Videos", "Paid"].includes(label)) {
        groups.push(panel);
      }
    }
    const [resourcePanel] = groups;
    if (resourcePanel) {
      const container = parseFragment(
        `<div data-resource-box>${resourceControls}</div>`,
      ).childNodes[0];
      for (const group of groups) {
        const label = group.attrs.find(
          (attr) => attr.name === "data-docs-tab-label",
        ).value;
        const section = parseFragment(
          `<div data-resource-group="${label}" class="mb-4"></div>`,
        ).childNodes[0];
        section.attrs.push(
          ...group.attrs.filter(({ name }) =>
            ["data-resource-format", "data-resource-access"].includes(name),
          ),
        );
        section.childNodes = group.childNodes;
        for (const child of section.childNodes) child.parentNode = section;
        section.parentNode = container;
        container.childNodes.push(section);
      }
      container.parentNode = resourcePanel;
      resourcePanel.childNodes = [container];
      labels[panels.indexOf(resourcePanel)].value = "Resources";
      const removed = new Set(groups.slice(1));
      fragment.childNodes = fragment.childNodes.filter(
        (node) => !removed.has(node),
      );
      for (let index = panels.length - 1; index >= 0; index--) {
        if (removed.has(panels[index])) panels.splice(index, 1);
      }
    }
  }
  const tabs = panels.map((panel, index) => {
    const label =
      panel.attrs.find((attr) => attr.name === "data-docs-tab-label")?.value ||
      `Tab ${index + 1}`;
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

    const fallback = parseFragment("<h3 hidden data-docs-tab-fallback></h3>")
      .childNodes[0];
    fallback.childNodes.push({
      nodeName: "#text",
      value: label,
      parentNode: fallback,
    });
    fallback.parentNode = panel;
    panel.childNodes.unshift(fallback);
    return { label, id };
  });
  return { html: serialize(fragment), tabs };
}
