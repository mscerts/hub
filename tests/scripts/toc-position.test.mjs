// The sums behind "On this page" (src/utils/toc-position.mjs). Offline: `node --test tests/scripts/toc-position.test.mjs`.
import assert from "node:assert/strict";
import test from "node:test";
import { activeHeading, listScroll } from "../../src/utils/toc-position.mjs";

test("activeHeading is the last heading that has reached the line", () => {
  assert.equal(activeHeading([-900, -40, 169, 700], 170), 2);
  assert.equal(activeHeading([-900, -40, 171, 700], 170), 1);
  assert.equal(activeHeading([-900, -400], 170), 1);
  // above the first heading the reader is on the way to it
  assert.equal(activeHeading([420, 900], 170), 0);
  // every section is in a closed tab
  assert.equal(activeHeading([], 170), -1);
});

test("listScroll brings an entry to the middle of the list, and leaves the list alone while the entry is near it", () => {
  const list = { top: 64, height: 600 };
  // the middle of the list is at 364
  assert.equal(listScroll(list, { top: 354, height: 20 }, 1000), null);
  assert.equal(listScroll(list, { top: 214, height: 20 }, 1000), null);
  assert.equal(listScroll(list, { top: 504, height: 20 }, 1000), null);
  assert.equal(listScroll(list, { top: 854, height: 20 }, 1000), 1500);
  assert.equal(listScroll(list, { top: -146, height: 20 }, 1000), 500);
  // a list that is not shown (the phone's list while it is closed)
  assert.equal(
    listScroll({ top: 0, height: 0 }, { top: 0, height: 0 }, 0),
    null,
  );
});
