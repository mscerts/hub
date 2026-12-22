// Tests of the mega diagram (tools/mega-diagram): the committed page is built by hand
// (node tools/mega-diagram/build.mjs), so it must not fall behind its template or the
// relationships it draws. Statuses and dates in it are as old as the last build.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Script } from "node:vm";

const read = (path) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const REBUILD = "run node tools/mega-diagram/build.mjs and commit the page";

const page = read("tools/mega-diagram/mega-diagram.html");
const template = read("tools/mega-diagram/template.html");
const [before, after] = template.split("/*__MODEL__*/null");

test("the committed diagram is built from its template", () => {
  assert.ok(after, "the template has no place for the model");
  assert.ok(page.startsWith(before) && page.endsWith(after), REBUILD);
  for (const [, code] of page.matchAll(/<script>([\s\S]*?)<\/script>/g))
    new Script(code);
});

test("the committed diagram shows every relationship as the file has it", () => {
  const model = JSON.parse(page.match(/const MODEL = (\{.*\});\r?\n/)[1]);
  const shown = new Map(
    model.edges
      .filter((edge) => edge.level)
      .map((edge) => [`${edge.from} ${edge.to}`, edge]),
  );
  const { relations } = JSON.parse(read("src/data_files/cert-relations.json"));
  const facts = (level, reverseLevel, interest, text, mutual, unreviewed) => ({
    level,
    reverseLevel: reverseLevel ?? null,
    interest: interest ?? "",
    text,
    mutual: mutual === true,
    unreviewed: unreviewed === true,
  });
  for (const r of relations) {
    const edge = shown.get(`${r.from} ${r.to}`);
    assert.ok(edge, `${r.pair} is not on the diagram: ${REBUILD}`);
    assert.deepEqual(
      facts(
        edge.level,
        edge.reverseLevel,
        edge.interest,
        edge.context,
        edge.mutual,
        edge.unreviewed,
      ),
      facts(
        r.level,
        r.reverseLevel,
        r.interest,
        r.text,
        r.mutual,
        r.unreviewed,
      ),
      `${r.pair}: ${REBUILD}`,
    );
  }
  assert.equal(shown.size, relations.length, REBUILD);
});
