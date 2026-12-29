// The header of the site: its home link, the two panels (bookmarks, communities) and the theme button. Offline:
// `node --test tests/scripts/site-header.test.mjs`
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import vm from "node:vm";

const source = (file) =>
  readFileSync(
    join(
      import.meta.dirname,
      "../../src/components/sections/navbar&footer",
      file,
    ),
    "utf8",
  );
const header = source("NavbarMegaMenu.astro");
const drawer = source("MobileNavigationDrawer.astro");

test("the link of the logo says where it goes", () => {
  const link = /<a\b[^>]*href=\{homeUrl\}[^>]*>/.exec(header)[0];
  assert.match(link, /aria-label="Microsoft Certification Hub home page"/);
});

test("the panels of the header are lists of links after their button, not menus", () => {
  // a menu promises the arrow keys, which these lists do not have: the Tab key goes through them
  for (const [name, text] of Object.entries({ header, drawer })) {
    assert.doesNotMatch(text, /role="menu(item)?"/, name);
    for (const panel of ["reddit-menu", "bookmarks-menu"]) {
      const tag = new RegExp(`<div\\s+id="(?:mobile-)?${panel}"[^>]*>`).exec(
        text,
      );
      assert.ok(tag, `${name}: ${panel}`);
      assert.match(tag[0], /role="region"\s+aria-label="[^"]+"/, name);
    }
  }
  // the next stop of the Tab key after a button of the header is its panel
  for (const panel of ["reddit-menu", "bookmarks-menu"]) {
    const from = header.indexOf(`id="${panel}-toggle"`);
    const between = header.slice(
      header.indexOf("</button>", from),
      header.indexOf(`id="${panel}"`),
    );
    assert.ok(from > 0 && between.length > 0, panel);
    assert.doesNotMatch(between, /<(a|button|input)\b/, panel);
  }
});

test("closing a panel with Escape gives the focus back to its button, and leaving it with the Tab key closes it", () => {
  const script = header.slice(header.indexOf("const TOGGLE"));
  assert.match(
    script,
    /event\.key !== "Escape"[\s\S]*?contains\(document\.activeElement\);\s*setOpen\(toggle, false\);\s*if \(inside\) toggle\.focus\(\);/,
  );
  assert.match(script, /addEventListener\("focusout"/);
});

/** The theme script of the header in a page without a screen; `storage` stands for the browser's localStorage. */
function themePage(storage) {
  const code =
    /<script is:inline>\s*(const HSThemeAppearance[\s\S]*?)<\/script>/.exec(
      header,
    )[1];
  const attributes = {};
  const clicks = [];
  const button = {
    setAttribute: (name, value) => (attributes[name] = value),
    querySelectorAll: () => [],
    addEventListener: (type, listener) => clicks.push(listener),
  };
  const classes = new Set();
  const html = {
    dataset: {},
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
    },
  };
  const window = {
    matchMedia: () => ({ matches: true, addEventListener() {} }),
    addEventListener() {},
    dispatchEvent() {},
  };
  const context = {
    window,
    document: {
      documentElement: html,
      head: { appendChild() {} },
      createElement: () => ({ setAttribute() {}, remove() {} }),
      querySelector: (selector) => (selector === "html" ? html : null),
      querySelectorAll: (selector) =>
        selector === "[data-theme-cycle]" ? [button] : [],
    },
    CustomEvent: class {},
    setTimeout: (run) => run(),
  };
  Object.defineProperty(context, "localStorage", { get: storage });
  vm.runInNewContext(code, context);
  return {
    click: () => clicks.forEach((listener) => listener()),
    shown: () => `${html.dataset.theme} | ${attributes["aria-label"]}`,
  };
}

const STEPS = [
  "dark | Theme: Dark. Switch to Light theme",
  "light | Theme: Light. Switch to System theme",
  "dark | Theme: System. Switch to Dark theme",
  "dark | Theme: Dark. Switch to Light theme",
];

test("the theme button goes through the three themes and remembers the choice", () => {
  const stored = new Map();
  const storage = () => ({
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, value),
    removeItem: (key) => stored.delete(key),
  });
  const page = themePage(storage);
  for (const step of STEPS) {
    assert.equal(page.shown(), step);
    page.click();
  }
  assert.equal(stored.get("hs_theme"), "light");
  assert.equal(themePage(storage).shown(), STEPS[1]);
});

test("the theme button also works in a browser that blocks the storage", () => {
  const page = themePage(() => {
    throw new Error("The operation is insecure.");
  });
  for (const step of STEPS) {
    assert.equal(page.shown(), step);
    page.click();
  }
});
