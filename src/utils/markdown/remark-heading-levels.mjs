// People who use a screen reader move from heading to heading, so the headings of a page go down one level at a time.
// The title of a Card and the names of Tabs are headings too. This plugin gives each of them the level below the
// heading it stands under (2 right under the title of the page), so nobody has to write one into a page. The Markdown
// copies follow the same rule (serializeMdx.ts).
const TITLED = new Set(["Card", "Tabs"]);

/** The level of a heading: `#### Skill`, or `<h4 id="...">` as on a course page with two versions. */
const headingLevel = (node) =>
  node.type === "heading"
    ? node.depth
    : Number(node.name?.match(/^h([1-6])$/)?.[1]);

/** Sets the levels inside `parent`, which stands under a heading of level `last`. Returns the level of its last heading. */
function setLevels(parent, last) {
  for (const node of parent.children ?? []) {
    const heading = headingLevel(node);
    if (heading) last = heading;
    else if (node.type === "mdxJsxFlowElement" && TITLED.has(node.name)) {
      const own = node.attributes.find(({ name }) => name === "level");
      const level = Number(own?.value ?? Math.min(last + 1, 6));
      if (!own)
        node.attributes.push({
          type: "mdxJsxAttribute",
          name: "level",
          value: String(level),
        });
      setLevels(node, level);
    } else last = setLevels(node, last);
  }
  return last;
}

export default function remarkHeadingLevels() {
  return (tree) => {
    setLevels(tree, 1);
  };
}
