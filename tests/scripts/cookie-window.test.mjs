// The cookie banner and its dialog with the keyboard. The banner covers the lower part of the screen, but until
// December 30, 2026 it stood at the end of the page: a keyboard reached it after 144 Tab presses on the AZ-104 page,
// and saving a choice sent the reader to the bottom of the page. Offline: reads the components.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (file) =>
  readFileSync(join(root, file), "utf8").replace(/\r\n/g, "\n");

test("the banner comes right after the skip link, before the menus and the content", () => {
  const layout = read("src/layouts/MainLayout.astro");
  const at = (text) => {
    const index = layout.indexOf(text);
    assert.ok(index > 0, `${text} is not in MainLayout.astro`);
    return index;
  };
  const order = [
    'class="skip-to-main"',
    "<CookieConsentBanner />",
    "<Navbar />",
    '<main id="main-content" tabindex="-1"',
    "<FooterSection />",
  ].map(at);
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
  assert.equal(layout.split("<CookieConsentBanner").length, 2);
});

test("a choice leaves the reader where they are", () => {
  const banner = read("src/components/ui/banners/CookieConsentBanner.astro");
  const choices = banner.match(
    /cookieConsentManager\.(?:acceptAll|rejectAll)\(\);/g,
  );
  assert.equal(choices.length, 4);
  // the pressed button is hidden, so each of them hands the focus on
  assert.equal(
    banner.match(
      /cookieConsentManager\.(?:acceptAll|rejectAll)\(\);\s*focusMainContent\(\);/g,
    ).length,
    choices.length,
  );
  // search engines quote the start of a page
  assert.match(banner, /id="cookie-consent-banner"\s+data-nosnippet/);

  const dialog = read("src/components/ui/modals/CookieConsentModal.astro");
  assert.match(
    dialog,
    /if \(previousIsVisible\) previous\.focus\(\{ preventScroll: true \}\);\s*else focusMainContent\(\);/,
  );
  assert.ok(!dialog.includes("cookie-preferences-btn"));

  const helper = read("src/utils/focus-main-content.ts");
  assert.match(helper, /focus\(\{ preventScroll: true \}\)/);
  assert.match(helper, /\.skip-to-main/);
});
