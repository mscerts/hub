// What a visitor operates on the pages: the search window, the filters of an exam page, the switch of a course page.
// Offline, on the source; how they behave is checked in a browser when they change.
// `node --test tests/scripts/site-controls.test.mjs`
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const source = (file) =>
  readFileSync(join(import.meta.dirname, "../../src/components", file), "utf8");

test("the search results are a list of links, not a selection list that hides the links inside", () => {
  const search = source("ui/SiteSearch.astro");
  assert.doesNotMatch(
    search,
    /combobox|listbox|"option"|aria-activedescendant/,
    "a screen reader does not read out the links to sections inside an option",
  );
  assert.match(search, /<ul data-search-list role="list"/);
  // the keyboard focus is on the link itself, so it shows and Enter opens it
  assert.match(search, /link\?\.focus\(/);
  // elements that the script makes carry no scope attribute: a scoped rule for them never applies
  assert.match(search, /:global\(a:focus-visible\)/);
  assert.match(search, /:global\(mark\)/);
});

test("the search says how many results it found, in a line that is always there", () => {
  const search = source("ui/SiteSearch.astro");
  const status = search.indexOf("data-search-status");
  assert.ok(status > 0);
  assert.equal(search.split('role="status"').length, 2, "one line says it");
  assert.ok(
    status < search.indexOf("data-search-pagination"),
    "the block with the count is hidden until there are results",
  );
});

test("filters and switches that the browser sets again after Back are applied", () => {
  for (const file of [
    "docs/ExamResourceControls.astro",
    "CourseVersions.astro",
  ])
    assert.match(
      source(file),
      /window\.addEventListener\("pageshow", update\)/,
      file,
    );
  // The Certification Poster, whose simple view has no filters: they are cleared there instead.
  assert.match(
    source("../assets/scripts/certification-poster.ts"),
    /window\.addEventListener\("pageshow", \(event\) => \{[^}]*applyFilters\(\);/,
  );
});

test("every assistant of the Ask AI menu gets the question under the name that it reads", () => {
  const addresses = source("docs/DocsPageActions.astro").match(
    /https:\/\/[^`]*(?=\$\{prompt\})/g,
  );
  assert.deepEqual(addresses, [
    "https://chatgpt.com/?q=",
    "https://claude.ai/new?q=",
    // without "text=" Cursor opens with an empty question
    "https://cursor.com/link/prompt?text=",
    "https://github.com/copilot/?prompt=",
  ]);
});

test("Go Back on the page for a wrong address only shows when there is a page to go back to", () => {
  const page = source("../pages/404.astro");
  assert.match(page, /<Btn404 [^>]*id="go-back" hidden \/>/);
  // not delayed by Cloudflare's Rocket Loader: the other buttons would move
  const [, script] = page.match(
    /<script is:inline data-cfasync="false">([\s\S]*?)<\/script>/,
  );
  assert.match(script, /if \(history\.length > 1\) \{[\s\S]*hidden = false;/);
});
