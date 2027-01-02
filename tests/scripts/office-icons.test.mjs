import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync("src/data_files/docs-sidebar.ts", "utf8");

test("every Office exam page has the icon of its app", () => {
  const icons = Object.fromEntries(
    [...source.matchAll(/"(mo-\d)": "(simple-icons:[a-z]+)"/g)].map((m) => [
      m[1],
      m[2],
    ]),
  );
  for (const file of readdirSync("src/content/docs/office")) {
    const page = readFileSync(`src/content/docs/office/${file}`, "utf8");
    const app = /^examName:.*?(Word|Excel|PowerPoint)/m.exec(page)?.[1];
    assert.ok(app, `${file} names no Office app`);
    assert.equal(
      icons[file.slice(0, 4).toLowerCase()],
      `simple-icons:microsoft${app.toLowerCase()}`,
      file,
    );
  }
});
