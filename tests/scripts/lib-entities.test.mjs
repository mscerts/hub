// The shared decoder of character references (scripts/lib/entities.mjs). Offline.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { decodeEntities } from "../../scripts/lib/entities.mjs";

const SCRIPTS = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "scripts",
);

test("names, decimal and hexadecimal numbers are decoded, in any letter case", () => {
  assert.equal(
    decodeEntities(
      "Tom &amp; Jerry&rsquo;s &quot;guide&quot; &ndash; 2 &lt; 3",
    ),
    'Tom & Jerry’s "guide" – 2 < 3',
  );
  assert.equal(
    decodeEntities("&#65;&#x42;&#X43; it&#39;s &#039;fine&#x27; &AMP; &Copy;"),
    "ABC it's 'fine' & ©",
  );
  assert.equal(decodeEntities("&#128512;&#x1F600;"), "\u{1F600}\u{1F600}");
});

test("a no-break space becomes a plain one by name and stays what it is by number", () => {
  assert.equal(decodeEntities("a&nbsp;b"), "a b");
  assert.equal(decodeEntities("a&#160;b"), "a\u00a0b");
});

test("each reference is decoded once, so escaped markup stays text", () => {
  assert.equal(decodeEntities("&amp;lt;b&amp;gt;"), "&lt;b&gt;");
  assert.equal(decodeEntities("&amp;#39; &amp;amp;"), "&#39; &amp;");
});

test("a name that is not in the table stays as it is written", () => {
  assert.equal(
    decodeEntities("&nosuch; &constructor; &toString; AT&T; a & b;"),
    "&nosuch; &constructor; &toString; AT&T; a & b;",
  );
});

test("a number that is no character is dropped and never stops the script", () => {
  assert.equal(decodeEntities("a&#0;b"), "ab");
  assert.equal(decodeEntities("&#1114112;&#x110000;&#99999999999;"), "");
  assert.equal(decodeEntities("&#xD83D;&#57343;"), "");
  assert.equal(decodeEntities(`&#${"9".repeat(400)};`), "");
});

test("no text gives no text", () => {
  assert.equal(decodeEntities(undefined), "");
  assert.equal(decodeEntities(null), "");
  assert.equal(decodeEntities(42), "42");
});

test("no script has a decoder of its own", () => {
  const own = readdirSync(SCRIPTS, { recursive: true })
    .map((file) => String(file).replaceAll("\\", "/"))
    .filter((file) => file.endsWith(".mjs") && file !== "lib/entities.mjs")
    .filter((file) =>
      /\bfromCodePoint\(/.test(readFileSync(join(SCRIPTS, file), "utf8")),
    );
  assert.deepEqual(own, []);
});
