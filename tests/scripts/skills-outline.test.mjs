import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { pdfLines, parseToUnicode } from "../../scripts/lib/pdf-text.mjs";
import {
  parseSkillsOutline,
  readSkillsOutline,
  skillsOutlineLink,
} from "../../scripts/lib/skills-outline.mjs";
import { parseGuide } from "../../scripts/lib/course-guide.mjs";
import { outlineLines, outlinePdf } from "./helpers/outline-pdf.mjs";

const root = resolve(import.meta.dirname, "../..");
const fixture = (name) =>
  readFileSync(join(root, "tests", "fixtures", "skills-outline", name));

test("pdfLines reads the lines of a Word-like PDF top to bottom, with their size, indent and bullets", () => {
  const lines = pdfLines(outlinePdf(outlineLines("MO-901")));
  assert.deepEqual(
    lines.map((line) => [line.text, line.size, line.bullet]),
    [
      ["Exam MO-901: Microsoft Word 2099 (Microsoft 365", 28, false],
      ["Apps) – Skills Measured", 28, false],
      ["Manage documents (20–25%)", 16, false],
      ["Navigate within documents", 13, false],
      ["• Search for text", 11, true],
      ["• Show and hide formatting symbols and hidden text", 11, true],
      ["Format documents", 13, false],
      ["• Modify built-in document properties", 11, true],
      ["Manage tables and lists (75–80%)", 16, false],
      ["Create tables", 13, false],
      ["• Convert text to tables", 11, true],
      ["• Switch rows and columns", 11, true],
    ],
  );
  // The title's character spacing ends with its q/Q: a later line split into runs is not torn apart.
  assert.ok(lines.every((line) => !/hid den|built -|20 –/.test(line.text)));
});

test("parseToUnicode reads single codes and ranges, an array range included", () => {
  const map = parseToUnicode(`
    2 beginbfchar
    <0003> <0020>
    <01C6> <0078>
    endbfchar
    2 beginbfrange
    <0044> <0046> <0061>
    <0050> <0051> [<0041> <00660069>]
    endbfrange`);
  assert.equal(map.get(0x0003), " ");
  assert.equal(map.get(0x01c6), "x");
  assert.equal(map.get(0x0044), "a");
  assert.equal(map.get(0x0046), "c");
  assert.equal(map.get(0x0050), "A");
  assert.equal(map.get(0x0051), "fi");
});

test("parseSkillsOutline turns an outline into the lines of a study guide's Skills measured section", () => {
  const result = parseSkillsOutline(
    pdfLines(outlinePdf(outlineLines("MO-901"))),
    "MO-901",
  );
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.name, "Microsoft Word 2099 (Microsoft 365 Apps)");
  assert.deepEqual(result.missing, ["updates"]);
  assert.match(result.hash, /^[0-9a-f]{64}$/);
  assert.deepEqual(result.lines, [
    "## Skills measured",
    "### Skills at a glance",
    "- Manage documents (20–25%)",
    "- Manage tables and lists (75–80%)",
    "### Manage documents (20–25%)",
    "#### Navigate within documents",
    "- Search for text",
    "- Show and hide formatting symbols and hidden text",
    "#### Format documents",
    "- Modify built-in document properties",
    "### Manage tables and lists (75–80%)",
    "#### Create tables",
    "- Convert text to tables",
    "- Switch rows and columns",
  ]);
  // The Study Guide Changes page and the course tooling read it like a study guide.
  const tree = parseGuide(result.lines);
  assert.equal(tree.ok, true);
  assert.deepEqual(
    tree.domains.map((domain) => domain.title),
    ["Manage documents", "Manage tables and lists"],
  );
});

test("parseSkillsOutline joins a task or a subgroup that wraps onto a second line", () => {
  const line = (text, extra = {}) => ({
    text,
    size: 11,
    x: 108,
    bullet: false,
    ...extra,
  });
  const result = parseSkillsOutline(
    [
      line(
        "Exam MO-902: Microsoft Excel 2099 (Microsoft 365 Apps) - Skills Measured",
        { size: 28, x: 97 },
      ),
      line("Manage data (100-100%)", { size: 16, x: 72 }),
      line("Prepare workbooks for collaboration and", { size: 13, x: 72 }),
      line("distribution", { size: 13, x: 72 }),
      line("• Perform calculations by using the AVERAGE(), MAX(), MIN(),", {
        bullet: true,
        x: 90,
      }),
      line("and SUM() functions", { x: 108 }),
      line("• Set a print area", { bullet: true, x: 90 }),
    ],
    "MO-902",
  );
  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.lines.slice(4), [
    "#### Prepare workbooks for collaboration and distribution",
    "- Perform calculations by using the AVERAGE(), MAX(), MIN(), and SUM() functions",
    "- Set a print area",
  ]);
});

test("parseSkillsOutline refuses another exam's outline, a file without weights and an unreadable file", () => {
  const other = parseSkillsOutline(
    pdfLines(outlinePdf(outlineLines("MO-310"))),
    "MO-210",
  );
  assert.equal(other.ok, false);
  assert.match(
    other.reason,
    /^not the skills outline of MO-210 \(its title is "Exam MO-310: /,
  );
  assert.equal(other.hash, null);

  const noWeights = outlineLines("MO-901").map((line) => ({
    ...line,
    text: line.text.replace(/ \(\d+–\d+%\)$/, ""),
    runs: undefined,
  }));
  assert.match(
    parseSkillsOutline(pdfLines(outlinePdf(noWeights)), "MO-901").reason,
    /no skill group with a weight/,
  );

  assert.match(
    readSkillsOutline(Buffer.from("<html>not found</html>"), "MO-901").reason,
    /no text found/,
  );
});

test("Microsoft's MO-111 outline is read in full and in the words of the PDF", () => {
  const result = readSkillsOutline(fixture("MO-111.pdf"), "MO-111");
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.name, "Microsoft Word Expert (Microsoft 365 Apps)");
  const tree = parseGuide(result.lines);
  assert.equal(tree.ok, true);
  assert.deepEqual(
    tree.domains.map((domain) => [domain.title, domain.weight]),
    [
      ["Manage document options and settings", { min: 20, max: 25 }],
      ["Use advanced editing and formatting features", { min: 20, max: 25 }],
      ["Create custom document elements", { min: 20, max: 25 }],
      ["Use advanced Word features", { min: 25, max: 30 }],
    ],
  );
  assert.equal(result.lines.filter((line) => /^#### /.test(line)).length, 14);
  assert.equal(result.lines.filter((line) => /^- /.test(line)).length - 4, 47);
  for (const task of [
    "- Find and replace text by using wildcards and special characters",
    "- Use language-specific features",
    "- Change the Normal template default font",
  ]) {
    assert.ok(result.lines.includes(task), task);
  }
  assert.ok(
    result.lines.every((line) => !/\s{2}|\s$/.test(line)),
    "no doubled or trailing spaces",
  );
});

test("skillsOutlineLink finds the PDF that a Learn exam or certification page calls its skills outline", () => {
  const page = `
    <a href="https://arch-center.azureedge.net/Credentials/choose-your-microsoft-credential.pdf">Choose your Microsoft Credential</a>
    <a href="https://arch-center.azureedge.net/Learning/Credentials/MO-110_OD_MOS365_Word.pdf" data-linktype="external">
      Download exam skills outline</a>`;
  assert.equal(
    skillsOutlineLink(page),
    "https://arch-center.azureedge.net/Learning/Credentials/MO-110_OD_MOS365_Word.pdf",
  );
  // The certification page's wording, and a file name that does not match the exam (Learn's MO-210 link).
  assert.equal(
    skillsOutlineLink(
      '<a href="https://arch-center.azureedge.net/Learning/Credentials/microsoft-certified-security-operations-analyst-skills-measured.pdf">Exam MO-210 skills outline</a>',
    ),
    "https://arch-center.azureedge.net/Learning/Credentials/microsoft-certified-security-operations-analyst-skills-measured.pdf",
  );
  assert.equal(
    skillsOutlineLink(
      '<a href="/files/outline.pdf">Exam MO-901 <b>skills outline</b></a>',
      "http://127.0.0.1:9/en-us/x/",
    ),
    "http://127.0.0.1:9/files/outline.pdf",
  );
  assert.equal(
    skillsOutlineLink('<a href="/outline.html">Exam skills outline</a>'),
    null,
  );
  assert.equal(skillsOutlineLink('<a href="/a.pdf">Study guide</a>'), null);
});
