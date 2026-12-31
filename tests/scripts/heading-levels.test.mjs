import assert from "node:assert/strict";
import { test } from "node:test";
import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import remarkHeadingLevels from "../../src/utils/markdown/remark-heading-levels.mjs";

/** The cards and tabs of a page in their order, with the level the plugin gives them. */
function levels(source) {
  const processor = unified()
    .use(remarkParse)
    .use(remarkMdx)
    .use(remarkHeadingLevels);
  const tree = processor.runSync(processor.parse(source));
  const found = [];
  visit(tree, "mdxJsxFlowElement", ({ name, attributes }) => {
    const level = attributes.filter((attribute) => attribute.name === "level");
    if (level.length > 1) found.push(`${name} has two levels`);
    else if (level.length === 1) found.push(`${name} ${level[0].value}`);
  });
  return found;
}

test("cards and tabs right under the title of a page are second-level headings", () => {
  const exam = `<Card title="Get Started">

  <LinkCard title="Exam" href="https://example.org/"/>

</Card>

---

<Tabs>
  <TabItem label="Text">
    <CardGrid>
    </CardGrid>
  </TabItem>
</Tabs>
`;
  assert.deepEqual(levels(exam), ["Card 2", "Tabs 2"]);
});

test("below a heading they are one level deeper, also in the versions of a course and in other tabs", () => {
  const course = `<CourseVersions>
<Fragment slot="current">

## Skill area

<Card title="In an area">
</Card>

### Skill group

#### Skill

<Tabs>
  <TabItem label="Learning">
    x
  </TabItem>
</Tabs>

<h3 id="group">Reworded <del>group</del></h3>

<Tabs>
  <TabItem label="Learning">
    <Tabs>
      <TabItem label="Inner">x</TabItem>
    </Tabs>
  </TabItem>
</Tabs>

</Fragment>
</CourseVersions>

## Next area

<Tabs>
  <TabItem label="Learning">

### In a tab

<Card title="Under it">
</Card>

  </TabItem>
</Tabs>

<Card title="After the tabs">
</Card>
`;
  assert.deepEqual(levels(course), [
    "Card 3",
    "Tabs 5",
    "Tabs 4",
    "Tabs 5",
    "Tabs 3",
    "Card 4",
    "Card 3",
  ]);
});

test("a level that a page gives stays, and no heading is deeper than the sixth level", () => {
  const page = `###### Deep

<Card title="A">
</Card>

<Card title="B" level="3">
</Card>
`;
  assert.deepEqual(levels(page), ["Card 6", "Card 3"]);
});
