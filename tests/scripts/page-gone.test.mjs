// What the own page of a course says when Microsoft's list no longer has the course (scripts/lib/page-gone.mjs).
import assert from "node:assert/strict";
import test from "node:test";
import { pageState } from "../../scripts/lib/page-gone.mjs";

const learn = "https://learn.microsoft.com";
const address = `${learn}/training/courses/az-104t00`;
// "gone": where Learn sends the address of MS-102T00, of a course for teachers and of an invented one (2026-12-30)
const cases = {
  "there: its own page": [200, `${learn}/en-us/training/courses/az-104t00`],
  "there: its own page, written differently": [
    200,
    `${learn}/training/courses/AZ-104T00/?WT.mc_id=x`,
  ],
  "gone: the list of all courses": [
    200,
    `${learn}/training/browse/?resource_type=course`,
  ],
  "gone: the educator center": [200, `${learn}/training/educator-center/`],
  "gone: another course": [200, `${learn}/training/courses/az-104t01`],
  "gone: not found": [404, address],
  "unknown: a sign-in page": [200, "https://login.microsoftonline.com/common/"],
  "unknown: a refusal": [403, address],
  "unknown: a server error": [503, address],
  "unknown: no answer": [],
};
for (const [name, [status, url]] of Object.entries(cases))
  test(`the page of a missing course, ${name}`, () => {
    assert.equal(pageState({ status, url }, address), name.split(":")[0]);
  });
