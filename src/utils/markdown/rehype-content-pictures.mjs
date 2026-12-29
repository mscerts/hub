import { visit } from "unist-util-visit";
import { COLUMN_WIDTH, contentPicture } from "../content-pictures.mjs";

/** The attributes of an `<img>`: MDX keeps the tags of a page as JSX, Markdown's own pictures are elements. */
function attributesOf(node) {
  if (node.type === "element") {
    return {
      get: (name) => node.properties[name],
      set: (name, value) => {
        node.properties[name] = value;
      },
    };
  }
  const find = (name) =>
    node.attributes.find((attribute) => attribute.name === name);
  return {
    get: (name) => find(name)?.value,
    set: (name, value) => {
      const attribute = find(name);
      if (attribute) attribute.value = value;
      else node.attributes.push({ type: "mdxJsxAttribute", name, value });
    },
  };
}

/** Shows the pictures of public/ on the content pages as their WebP copies (see content-pictures.mjs). */
export default function rehypeContentPictures() {
  return async (tree) => {
    const images = [];
    visit(tree, (node) => {
      if ((node.tagName ?? node.name) === "img") images.push(node);
    });
    for (const node of images) {
      const image = attributesOf(node);
      const picture = await contentPicture(image.get("src"));
      if (!picture) continue;
      const { width, height, copies } = picture;
      const shown = Number(image.get("width")) || width;
      image.set("src", copies.at(-1).path);
      image.set(
        "srcset",
        copies.map((copy) => `${copy.path} ${copy.width}w`).join(", "),
      );
      image.set(
        "sizes",
        shown < COLUMN_WIDTH
          ? `${shown}px`
          : `(min-width: 64rem) ${COLUMN_WIDTH}px, 100vw`,
      );
      if (!image.get("width")) image.set("width", String(shown));
      if (!image.get("height"))
        image.set("height", String(Math.round((shown * height) / width)));
      if (!image.get("loading")) image.set("loading", "lazy");
      if (!image.get("decoding")) image.set("decoding", "async");
    }
  };
}
