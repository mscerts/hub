// Puts the page of the mega diagram together. Its parts: template.html (the page, its styles and its script), view.mjs
// (the rules of the filters), read.mjs (how the long descriptions are laid out), help.html (the help) and welcome.html
// (the window that opens at the start). The site takes the page from here (src/pages/certs/mega-diagram.astro), and so
// does build.mjs, which writes it to one file.
import fs from "node:fs";
import path from "node:path";

const read = (...name) =>
  fs
    .readFileSync(path.join(import.meta.dirname, ...name), "utf8")
    .replace(/\r\n/g, "\n");

/** A module as an expression with everything it exports, for a page that also works straight from the disk. */
function inline(source) {
  const names = [...source.matchAll(/^export (?:const|function) (\w+)/gm)].map(
    ([, name]) => name,
  );
  return `(() => {\n${source.replace(/^export /gm, "")}\nreturn { ${names.join(", ")} };\n})()`;
}

const picture = (look, ...name) =>
  read("..", "..", ...name)
    .trim()
    .replace("<svg ", `<svg class="${look}" aria-hidden="true" `);

const HUB = "https://msfthub.com";
/** Links to the hub, as the hub's own page has them: without its name, and in the same tab. */
const within = (html) =>
  html.replace(/<a [^>]*>/g, (tag) =>
    tag.includes(`href="${HUB}/`)
      ? tag.replace(HUB, "").replace(/ target="_blank"| rel="noreferrer"/g, "")
      : tag,
  );

/** The whole page for a model (build-model.mjs), as one file that also works straight from the disk. */
export function assemblePage(model, { site = false } = {}) {
  const text = (name) => (site ? within(read(name)) : read(name));
  const parts = {
    "/*__MODEL__*/null": JSON.stringify(model).replace(/</g, "\\u003c"),
    "/*__VIEW__*/null": inline(read("view.mjs")),
    "/*__READ__*/null": inline(read("read.mjs")),
    '/*__HUB__*/ ""': JSON.stringify(site ? "" : HUB),
    "<!--__LOGO__-->":
      picture("logo", "src", "assets", "images", "logo_dark.svg") +
      picture("mark", "public", "favicon.svg"),
    "<!--__HELP__-->": text("help.html").trim(),
    "<!--__WELCOME__-->": text("welcome.html").trim(),
  };
  let page = text("template.html");
  for (const [place, content] of Object.entries(parts)) {
    if (page.split(place).length !== 2)
      throw new Error(`template.html needs ${place} exactly once`);
    page = page.replace(place, () => content);
  }
  return page;
}

/** The same page for the site: what goes into the head and the body of src/pages/certs/mega-diagram.astro. */
export function sitePage(model) {
  const page = assemblePage(model, { site: true });
  const [, head, body] = page.match(
    /<\/title>\n(.*?)<\/head>\n<body>\n(.*)<\/body>\n<\/html>\s*$/s,
  );
  return { head, body };
}
