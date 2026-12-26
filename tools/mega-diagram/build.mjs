// Writes the mega diagram as one file that also works straight from the disk: mega-diagram.html, in this folder, where it
// is committed, or in MEGA_DIAGRAM_OUT (an absolute path). The site does not need it: it builds its own page from the same
// parts (src/pages/certs/mega-diagram.astro).
//   node tools/mega-diagram/build.mjs
// model.json is the data on the page. products-unmatched.txt and products-unmatched-broad.txt list the names in the study
// guides that products.json lacks.
import fs from "node:fs";
import path from "node:path";
import { model, unknownNames } from "./build-model.mjs";
import { assemblePage } from "./page.mjs";

const OUT = path.resolve(process.env.MEGA_DIAGRAM_OUT || import.meta.dirname);
const write = (name, text) => fs.writeFileSync(path.join(OUT, name), text);
fs.mkdirSync(OUT, { recursive: true });
const html = assemblePage(model);
write("mega-diagram.html", html);
write("model.json", JSON.stringify(model));
write("products-unmatched.txt", unknownNames.likely.join("\n") + "\n");
write("products-unmatched-broad.txt", unknownNames.broad.join("\n") + "\n");
console.log(
  `mega-diagram.html: ${model.nodes.length} certifications, ${model.edges.length} lines, ${Math.round(html.length / 1024)} KB. ` +
    `${unknownNames.likely.length} names in the study guides are not in products.json (products-unmatched.txt).`,
);
const short = model.nodes.filter((n) => !n.retired && !n.description);
if (short.length)
  console.log(
    `No long description yet (descriptions.json): ${short.map((n) => n.exams.join(" and ") || n.name).join(", ")}.`,
  );
