// A double click on the pages that change under the pointer (src/utils/double-click.mjs): the roadmap shows the next
// question after one click, and the poster draws its lists anew.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  clickSeries,
  ignoreStrayClicks,
} from "../../src/utils/double-click.mjs";

const click = (timeStamp, detail = 1, clientX = 100, clientY = 100) => ({
  timeStamp,
  detail,
  clientX,
  clientY,
});

test("the second click of a double click counts only on the control the first one hit", () => {
  const counts = clickSeries();
  assert.equal(counts("answer", click(1000)), true);
  assert.equal(counts("next question's answer", click(1150, 2)), false);
  assert.equal(counts("the one after it", click(1300, 3)), false);
  // A slow double click, as the visitor has set it, is still one.
  assert.equal(counts("next question's answer", click(2100, 4)), false);
  // Clicked on purpose, after a look.
  assert.equal(counts("next question's answer", click(3000)), true);
});

test("a phone that counts every tap as the first is held to the time", () => {
  const counts = clickSeries();
  assert.equal(counts("answer", click(1000)), true);
  assert.equal(
    counts("next question's answer", click(1200, 1, 108, 94)),
    false,
  );
  assert.equal(counts("next question's answer", click(1600, 1, 108, 94)), true);
});

test("quick clicks count when they are meant", () => {
  const counts = clickSeries();
  // Several times on one button.
  for (const n of [1, 2, 3, 4])
    assert.equal(counts("Back", click(1000 + n * 120, n)), true);
  // On two buttons next to each other, in a hurry.
  assert.equal(counts("one answer", click(5000, 1, 100, 100)), true);
  assert.equal(counts("the answer below", click(5150, 2, 100, 145)), true);
  // From the keyboard or a script, at any speed.
  assert.equal(counts("answer", click(6000, 0, 0, 0)), true);
  assert.equal(counts("another answer", click(6010, 0, 0, 0)), true);
  // Enter on a link in Firefox.
  assert.equal(counts("answer", click(7000, 1, 0, 0)), true);
  assert.equal(counts("another answer", click(7010, 1, 0, 0)), true);
});

/** What the page's listeners get of a click on an element. */
const pageOf = () => {
  let listener;
  ignoreStrayClicks({
    addEventListener: (type, heard, capture) => {
      assert.equal(type, "click");
      assert.equal(capture, true, "before the page's own listeners");
      listener = heard;
    },
  });
  return (target, event) => {
    const done = [];
    listener({
      ...event,
      target,
      preventDefault: () => done.push("prevented"),
      stopImmediatePropagation: () => done.push("stopped"),
    });
    return done;
  };
};
/** An element that lies in the given controls, by tag. */
const inside = (controls) => ({
  closest: (selector) =>
    selector
      .split(", ")
      .map((tag) => controls[tag])
      .find(Boolean) ?? null,
});

test("a click that does not count reaches nothing", () => {
  const press = pageOf();
  assert.deepEqual(press(inside({ a: "answer" }), click(1000)), []);
  assert.deepEqual(press(inside({ a: "exam card" }), click(1200, 2)), [
    "prevented",
    "stopped",
  ]);
  // Beside every control (a word selected with a double click) nothing is held back.
  assert.deepEqual(press(inside({}), click(3000)), []);
  assert.deepEqual(press(inside({}), click(3200, 2)), []);
});

test("a label and its box are one control", () => {
  const press = pageOf();
  const label = "Retired";
  for (const n of [1, 2, 3]) {
    // The click on the label's text, then the one the browser gives the box.
    assert.deepEqual(press(inside({ label }), click(1000 + n * 150, n)), []);
    assert.deepEqual(
      press(inside({ label, input: "box" }), click(1000 + n * 150, n)),
      [],
    );
  }
});

test("the roadmap and the poster ignore stray clicks", () => {
  for (const file of [
    "src/components/CertRoadmap.astro",
    "src/assets/scripts/certification-poster.ts",
  ])
    assert.match(
      readFileSync(new URL(`../../${file}`, import.meta.url), "utf8"),
      /^\s*ignoreStrayClicks\(root\);$/m,
      file,
    );
});
