import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  posterScaler,
  sheetScale,
  zoomsEvenly,
} from "../../src/utils/cert-poster-scale.mjs";

const read = (path) =>
  readFile(new URL(`../../${path}`, import.meta.url), "utf8");

/**
 * A page with the one thing the module measures: a box holding an element of 10em by 10rem in 16px text.
 * `drawn(zoom)` is the size a browser gives that element.
 */
function withPage(drawn, run) {
  const added = [];
  const before = globalThis.document;
  globalThis.document = {
    createElement: () => {
      const element = {
        style: {},
        children: [],
        append: (...items) => element.children.push(...items),
        remove: () => added.splice(added.indexOf(element), 1),
        getBoundingClientRect: () =>
          drawn(Number(element.children[0].style.zoom ?? 1)),
      };
      return element;
    },
    body: { append: (element) => added.push(element) },
  };
  try {
    return run(added);
  } finally {
    globalThis.document = before;
  }
}
const CHROME = (zoom) => ({ width: 160 * zoom, height: 160 * zoom });
// Safari: rem stays as it is, and no text under 9px.
const SAFARI = (zoom) => ({ width: 10 * Math.max(16 * zoom, 9), height: 160 });
// Chrome with a smallest text size of 12px in its settings.
const LARGE_TEXT = (zoom) => ({
  width: 10 * Math.max(16 * zoom, 12),
  height: 160 * zoom,
});
// A browser that does not know CSS zoom.
const NO_ZOOM = () => ({ width: 160, height: 160 });
const element = (width, height) => ({
  style: { zoom: "", transform: "", width: "", height: "" },
  offsetWidth: width,
  offsetHeight: height,
});

test("CSS zoom is used only where it makes everything smaller alike", () => {
  const evenly = (drawn) =>
    withPage(drawn, (added) => {
      const result = zoomsEvenly();
      assert.equal(added.length, 0, "the measured box is taken away again");
      return result;
    });
  assert.equal(evenly(CHROME), true);
  assert.equal(evenly(SAFARI), false);
  assert.equal(evenly(LARGE_TEXT), false);
  assert.equal(evenly(NO_ZOOM), false);
});

test("where zoom works the poster is zoomed and nothing else is touched", () => {
  withPage(CHROME, () => {
    const poster = element(2400, 2000);
    const room = element(1200, 1000);
    const scaler = posterScaler(poster, room);
    assert.equal(scaler.transforms, false);
    scaler.to(0.5);
    assert.deepEqual(poster.style, {
      zoom: "0.5",
      transform: "",
      width: "",
      height: "",
    });
    scaler.to(1);
    assert.equal(poster.style.zoom, "");
    assert.deepEqual(room.style, element().style);
  });
});

test("elsewhere it is transformed, and its room takes the size it is drawn at", () => {
  withPage(SAFARI, () => {
    const poster = element(2400, 2000);
    const room = element(1200, 1000);
    const scaler = posterScaler(poster, room);
    assert.equal(scaler.transforms, true);
    scaler.to(0.5);
    assert.equal(poster.style.zoom, "");
    assert.equal(poster.style.transform, "scale(0.5)");
    assert.equal(room.style.width, "1200px");
    assert.equal(room.style.height, "1000px");
    scaler.to(1);
    assert.deepEqual(poster.style, element().style);
    assert.deepEqual(room.style, element().style);
  });
});

test("the downloaded poster runs the same code from the module's own text", async () => {
  const source = await read("src/utils/cert-poster-scale.mjs");
  assert.doesNotMatch(source, /^\s*import\b/m);
  assert.doesNotMatch(source, /<\/script/i);
  const script = await read("src/assets/scripts/certification-poster.ts");
  assert.match(
    script,
    /scaleSource\.replaceAll\("export function", "function"\)/,
  );
  // Written the way certification-poster.ts writes it into the file.
  const scaler = new Function(
    "document",
    `${source.replaceAll("export function", "function")}; return posterScaler;`,
  );
  withPage(SAFARI, () => {
    const poster = element(2400, 2000);
    scaler(globalThis.document)(poster, element(0, 0)).to(0.25);
    assert.equal(poster.style.transform, "scale(0.25)");
  });
});

test("a printed poster fits one sheet and is never made bigger", () => {
  for (const [width, height] of [
    [2436, 2166],
    [2436, 2565],
    [2436, 700],
    [700, 2166],
  ]) {
    const scale = sheetScale(width, height);
    assert.ok(width * scale <= 930.001 && height * scale <= 680.001);
    assert.ok(scale < 1);
  }
  assert.equal(sheetScale(400, 300), 1);
});

test("nothing else scales the poster", async () => {
  const script = await read("src/assets/scripts/certification-poster.ts");
  assert.doesNotMatch(script, /style\.zoom\b/);
  assert.doesNotMatch(script, /style\.transform\b/);
});
