// Puts the one-file diagram together. Its parts: template.html (the page, its styles and its script), view.mjs (the
// rules of the filters), help.html (the help) and welcome.html (the window that opens at the start). build.mjs
// writes the result to mega-diagram.html, and the test compares that file with what this makes of the parts.
import fs from "node:fs";
import path from "node:path";

const part = (name) =>
  fs
    .readFileSync(path.join(import.meta.dirname, name), "utf8")
    .replace(/\r\n/g, "\n");

/** A module as an expression with everything it exports, for a page that also works straight from the disk. */
function inline(source) {
  const names = [...source.matchAll(/^export (?:const|function) (\w+)/gm)].map(
    ([, name]) => name,
  );
  return `(() => {\n${source.replace(/^export /gm, "")}\nreturn { ${names.join(", ")} };\n})()`;
}

/** The whole page for a model (build-model.mjs). */
export function assemblePage(model) {
  const parts = {
    "/*__MODEL__*/null": JSON.stringify(model).replace(/</g, "\\u003c"),
    "/*__VIEW__*/null": inline(part("view.mjs")),
    "<!--__HELP__-->": part("help.html").trim(),
    "<!--__WELCOME__-->": part("welcome.html").trim(),
  };
  let page = part("template.html");
  for (const [place, text] of Object.entries(parts)) {
    if (page.split(place).length !== 2)
      throw new Error(`template.html needs ${place} exactly once`);
    page = page.replace(place, () => text);
  }
  return page;
}
