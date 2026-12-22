// Builds the model (build-model.mjs) and writes the one-file diagram, mega-diagram.html, into
// MEGA_DIAGRAM_OUT (an absolute path, default: this folder, where the page is committed).
//   node tools/mega-diagram/build.mjs
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const HERE = import.meta.dirname;
const OUT = process.env.MEGA_DIAGRAM_OUT
  ? path.resolve(process.env.MEGA_DIAGRAM_OUT)
  : HERE;
execFileSync(process.execPath, [path.join(HERE, "build-model.mjs")], {
  stdio: "inherit",
});
const model = fs
  .readFileSync(path.join(OUT, "model.json"), "utf8")
  .replace(/</g, "\\u003c");
const html = fs
  .readFileSync(path.join(HERE, "template.html"), "utf8")
  .replace("/*__MODEL__*/null", () => model);
fs.writeFileSync(path.join(OUT, "mega-diagram.html"), html);
console.log(`wrote mega-diagram.html (${Math.round(html.length / 1024)} KB)`);
