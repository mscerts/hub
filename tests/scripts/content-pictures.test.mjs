import assert from "node:assert/strict";
import { globSync, readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import remarkDirective from "remark-directive";
import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import sharp from "sharp";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import {
  COLUMN_WIDTH,
  contentPicture,
  contentPictures,
  copyMaker,
  renderCopy,
} from "../../src/utils/content-pictures.mjs";
import rehypeContentPictures from "../../src/utils/markdown/rehype-content-pictures.mjs";

const jsx = (attributes) => ({
  type: "mdxJsxFlowElement",
  name: "img",
  attributes: Object.entries(attributes).map(([name, value]) => ({
    type: "mdxJsxAttribute",
    name,
    value,
  })),
  children: [],
});
const shown = (node) =>
  node.properties ??
  Object.fromEntries(node.attributes.map(({ name, value }) => [name, value]));

async function transform(...children) {
  await rehypeContentPictures()({ type: "root", children });
  return children.map(shown);
}

test("a picture of public/ is shown as its copies, with its size, when the reader gets near", async () => {
  const src = "/summary.png";
  const { width, height, copies } = await contentPicture(src);
  const [tag, markdown] = await transform(jsx({ src, alt: "Welcome" }), {
    type: "element",
    tagName: "img",
    properties: { src, alt: "Welcome" },
  });
  assert.deepEqual(tag, {
    src: copies[1].path,
    alt: "Welcome",
    srcset: `${copies[0].path} ${COLUMN_WIDTH}w, ${copies[1].path} ${2 * COLUMN_WIDTH}w`,
    sizes: `(min-width: 64rem) ${COLUMN_WIDTH}px, 100vw`,
    width: String(width),
    height: String(height),
    loading: "lazy",
    decoding: "async",
  });
  assert.deepEqual(markdown, tag);
  assert.match(copies[0].path, /^\/pictures\/summary-[0-9a-f]{10}-816\.webp$/);
});

test("what a page says about a picture stays", async () => {
  const [small, eager] = await transform(
    jsx({ src: "/dinocat.png", alt: "", width: "200" }),
    jsx({ src: "/summary.png", alt: "", loading: "eager" }),
  );
  assert.equal(small.width, "200");
  assert.equal(small.height, "200");
  assert.equal(small.sizes, "200px");
  assert.equal(eager.loading, "eager");
});

test("other addresses are left alone", async () => {
  for (const src of [
    "https://images.example.com/a.png",
    "//images.example.com/a.png",
    "/aiab.svg",
    "/no-such-picture.png",
    "/../package.png",
  ]) {
    const [image] = await transform(jsx({ src, alt: "" }));
    assert.deepEqual(image, { src, alt: "" });
  }
});

test("the build makes the copies of every picture that a page shows", async () => {
  const made = new Set((await contentPictures()).map(({ src }) => src));
  const parser = unified().use(remarkParse).use(remarkMdx).use(remarkDirective);
  let seen = 0;
  for (const file of globSync("src/content/**/*.mdx")) {
    const text = readFileSync(file, "utf8").replace(
      /^---\r?\n.*?\r?\n---/s,
      "",
    );
    if (!/<img|!\[/.test(text)) continue;
    const sources = [];
    visit(parser.parse(text), (node) => {
      if (node.type === "image") sources.push(node.url);
      if (node.name === "img") sources.push(shown(node).src);
    });
    for (const src of sources) {
      if (!(await contentPicture(src))) continue;
      assert.ok(made.has(src), `${file}: no copy of ${src} is made`);
      seen++;
    }
  }
  assert.ok(seen > 50, `only ${seen} pictures found`);
});

test("the next copies are made while the build asks for one, each of them once", async () => {
  const made = [];
  const render = async (src, width) => {
    made.push(`${src} ${width}`);
    if (src === "/bad.png") throw new Error("not a picture");
    return Buffer.from(src);
  };
  const list = ["/a.png", "/b.png", "/bad.png", "/c.png"].map((src) => ({
    src,
    width: 816,
  }));
  const copyAt = copyMaker(list, 3, render);
  assert.equal(String(await copyAt(0)), "/a.png");
  assert.equal(made.length, 3);
  assert.equal(String(await copyAt(1)), "/b.png");
  await assert.rejects(copyAt(2), /not a picture/);
  assert.equal(String(await copyAt(3)), "/c.png");
  assert.equal(made.length, 4);
  await assert.rejects(copyAt(4), /no picture 4/);
});

test("a copy is never wider than its picture, and much smaller than a large one", async () => {
  for (const { width, copies } of await contentPictures()) {
    assert.ok(copies.every((copy) => copy.width <= width));
    assert.equal(copies.at(-1).width, Math.min(width, 2 * COLUMN_WIDTH));
  }
  const copy = await renderCopy("/summary.png", 2 * COLUMN_WIDTH);
  const { format, width } = await sharp(copy).metadata();
  assert.deepEqual([format, width], ["webp", 2 * COLUMN_WIDTH]);
  assert.ok(copy.length < statSync("public/summary.png").size / 5);
});
