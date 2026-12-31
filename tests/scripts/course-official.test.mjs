import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  officialModules,
  takenIn,
  undecidedLines,
  undecidedModules,
} from "../../scripts/lib/course-official.mjs";
import { validateDecisions } from "../../scripts/lib/course-gates.mjs";
import { exampleCourse } from "./helpers/example-course.mjs";

const data = join(import.meta.dirname, "..", "..", "src", "data_files");
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const M = (slug) => `/training/modules/${slug}`;

test("a module of Microsoft's own course that no skill has is undecided until somebody says why it is left out", () => {
  const { course } = exampleCourse();
  assert.deepEqual(officialModules(course), [M("intro-to-github")]);
  assert.deepEqual(undecidedModules(course, null), []);

  course.inputs.scope.modules.push(
    [M("github-billing"), "sig", "links"],
    [M("guided-project-create-a-site"), "sig", "links"],
  );
  // the guided project is for the lab page, so nobody is asked about it
  assert.deepEqual(undecidedModules(course, null), [M("github-billing")]);
  const leftOut = [
    { target: M("github-billing"), reason: "No skill.", at: "2026-12-29" },
  ];
  assert.deepEqual(undecidedModules(course, { leftOut }), []);
});

test("a course of a blueprint survey has no official course, so nothing is undecided", () => {
  const { course } = exampleCourse();
  delete course.inputs.scope;
  assert.deepEqual(officialModules(course), []);
  assert.deepEqual(undecidedModules(course, null), []);
});

test("the lines name the modules and the way to decide, and there are none without a module", () => {
  assert.deepEqual(undecidedLines("GH-900", []), []);
  const lines = undecidedLines("GH-900", [M("a"), M("b")]);
  assert.match(lines[0], /2 module\(s\).*course-add\.mjs GH-900/);
  assert.deepEqual(lines.slice(1), [`  - ${M("a")}`, `  - ${M("b")}`]);
});

test("a module that a skill has after all is not left out any more", () => {
  const entry = (slug) => ({ target: M(slug), reason: "x", at: "2026-12-29" });
  const store = { code: "X", leftOut: [entry("a"), entry("b")] };
  assert.equal(takenIn(store, new Set([M("c")])), store);
  assert.deepEqual(takenIn(store, new Set([M("a")])).leftOut, [entry("b")]);
  assert.deepEqual(takenIn(store, new Set([M("a"), M("b")])), { code: "X" });
});

test("every course shows each module of Microsoft's own course or says why not", () => {
  const problems = [];
  const files = readdirSync(join(data, "courses")).filter(
    (f) => f.endsWith(".json") && !f.endsWith(".previous.json"),
  );
  assert.ok(files.length > 40);
  for (const file of files) {
    const course = readJson(join(data, "courses", file));
    const list = join(data, "course-decisions", `${course.code}.json`);
    const store = existsSync(list) ? readJson(list) : null;
    if (store) problems.push(...validateDecisions(store, course.code));
    problems.push(
      ...undecidedLines(course.code, undecidedModules(course, store)),
    );
    // an entry for a module that Microsoft took out of its course says nothing any more
    for (const { target } of store?.leftOut ?? [])
      if (!officialModules(course).includes(target))
        problems.push(`${file}: ${target} is left out, but not official`);
  }
  assert.deepEqual(problems, []);
});
