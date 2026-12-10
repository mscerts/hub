// scripts/study-guide-history-archived.mjs and withArchivedVersions of scripts/lib/guide-history.mjs: older study
// guide versions read from copies the Internet Archive saved (docs/study-guide-changes.md, "Older versions from the
// Internet Archive"), and how the change page shows them. Offline; the guides are the small fixtures of
// tests/fixtures/study-guide-changes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import {
  emptyHistory,
  readHistory,
  recordVersion,
  serializeHistory,
  validateHistory,
  withArchivedVersions,
  writeHistory,
} from "../../scripts/lib/guide-history.mjs";
import {
  guideAddresses,
  renumberedCourses,
  savedSnapshot,
  snapshotsOfIndex,
} from "../../scripts/study-guide-history-archived.mjs";
import { buildChangePage } from "../../src/utils/guide-changes/render.mjs";
import { domains, guide } from "../fixtures/study-guide-changes/guides.mjs";

const LEARN =
  "https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/dp-700";
const copy = (stamp) => `https://web.archive.org/web/${stamp}/${LEARN}`;
const OLD = () =>
  domains((d) => {
    d[0].groups[0].tasks[0] = "Configure Spark workspace settings by hand";
  });
const OLDER = () =>
  domains((d) => {
    d[0].min = 25;
    d[0].max = 30;
    d[0].groups[0].tasks[0] = "Configure Spark workspace settings by hand";
  });

/** A history the hub recorded itself: one version per [asOf, domains, firstSeen]. */
function ownHistory(...versions) {
  let history = emptyHistory("DP-700");
  for (const [asOf, doms, seen] of versions)
    history = recordVersion(
      history,
      guide({ asOf, domains: doms }),
      seen,
    ).history;
  return history;
}
const snapshot = (day, asOf, doms) => ({
  day,
  url: copy(`${day.replaceAll("-", "")}120000`),
  lines: guide({ asOf, domains: doms }),
});
const at = (iso) => new Date(`${iso}T12:00:00Z`);
const tab = (page, label) => page.tabs.find((t) => t.label === label);

test("a study guide is looked up under the address with /en-us/ and the one without", () => {
  assert.deepEqual(guideAddresses("MB-800"), [
    "learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/mb-800",
    "learn.microsoft.com/credentials/certifications/resources/study-guides/mb-800",
  ]);
});

test("the index keeps answers 200 only, the first copy of a day, oldest first", () => {
  const rows = [
    ["timestamp", "original", "statuscode"],
    ["20250901090000", `${LEARN}`, "200"],
    ["20240419120000", LEARN.replace("https://", "http://"), "200"],
    ["20250901080000", `${LEARN}`, "200"],
    ["20250425120000", `${LEARN}`, "302"],
    ["20250501120000", "https://example.com/dp-700", "200"],
  ];
  assert.deepEqual(snapshotsOfIndex(rows), [
    {
      day: "2024-04-19",
      timestamp: "20240419120000",
      original: LEARN,
      url: copy("20240419120000"),
      raw: `https://web.archive.org/web/20240419120000id_/${LEARN}`,
    },
    {
      day: "2025-09-01",
      timestamp: "20250901080000",
      original: LEARN,
      url: copy("20250901080000"),
      raw: `https://web.archive.org/web/20250901080000id_/${LEARN}`,
    },
  ]);
});

test("archived versions go in front of the hub's own, which are renumbered", () => {
  const own = ownHistory(
    ["2026-12-18", domains(), "2026-12-09"],
    ["2026-12-18", domains(), "2026-12-09"],
  );
  const { history, renumber } = withArchivedVersions(own, [
    snapshot("2025-09-01", "2025-06-01", OLD()),
    snapshot("2024-04-19", "2024-01-15", OLDER()),
    snapshot("2025-10-01", "2025-06-01", OLD()),
    snapshot("2026-12-10", "2026-12-18", domains()),
  ]);
  validateHistory(history);
  assert.deepEqual(
    history.versions.map((v) => [v.n, v.asOf, v.firstSeen, v.archived ?? null]),
    [
      [1, "2024-01-15", "2024-04-19", copy("20240419120000")],
      [2, "2025-06-01", "2025-09-01", copy("20250901120000")],
      [3, "2026-12-18", "2026-12-09", null],
    ],
  );
  assert.deepEqual([...renumber], [[1, 3]]);
});

test("the newest archived version is dropped when it is the hub's first version again", () => {
  const own = ownHistory(["2026-11-20", domains(), "2026-12-09"]);
  const sameDate = withArchivedVersions(own, [
    snapshot("2025-01-01", "2024-06-01", OLD()),
    snapshot("2026-11-25", "2026-11-20", OLD()),
  ]).history;
  assert.deepEqual(
    sameDate.versions.map((v) => [v.asOf, Boolean(v.archived)]),
    [
      ["2024-06-01", true],
      ["2026-11-20", false],
    ],
  );
  assert.deepEqual(sameDate.versions.at(-1).lines, own.versions[0].lines);
  const sameText = withArchivedVersions(
    ownHistory([null, domains(), "2026-12-09"]),
    [snapshot("2026-10-01", null, domains())],
  ).history;
  assert.equal(sameText.versions.length, 1);
  assert.equal(sameText.versions[0].archived, undefined);
});

test("running the import again replaces the archived versions of the run before", () => {
  const own = ownHistory(["2026-12-18", domains(), "2026-12-09"]);
  const first = withArchivedVersions(own, [
    snapshot("2025-09-01", "2025-06-01", OLD()),
  ]).history;
  const again = withArchivedVersions(first, [
    snapshot("2024-04-19", "2024-01-15", OLDER()),
    snapshot("2025-09-01", "2025-06-01", OLD()),
  ]);
  assert.deepEqual(
    again.history.versions.map((v) => v.asOf),
    ["2024-01-15", "2025-06-01", "2026-12-18"],
  );
  assert.deepEqual([...again.renumber], [[2, 3]]);
});

test("a history with no version of its own, or a copy that is not a saved copy address, is refused", () => {
  assert.throws(
    () => withArchivedVersions(emptyHistory("DP-700"), []),
    /no version of its own/,
  );
  assert.throws(
    () =>
      withArchivedVersions(
        ownHistory(["2026-12-18", domains(), "2026-12-09"]),
        [{ ...snapshot("2025-01-01", null, OLD()), url: LEARN }],
      ),
    /not a saved copy address/,
  );
});

test("the file keeps where an archived version came from, and validation guards it", () => {
  const { history } = withArchivedVersions(
    ownHistory(["2026-12-18", domains(), "2026-12-09"]),
    [snapshot("2025-09-01", "2025-06-01", OLD())],
  );
  const text = serializeHistory(history);
  assert.match(
    text,
    /"archived": "https:\/\/web\.archive\.org\/web\/20250901120000\//,
  );
  assert.deepEqual(validateHistory(JSON.parse(text)), history);

  const after = structuredClone(history);
  after.versions.push({
    ...structuredClone(history.versions[1]),
    n: 3,
    archived: copy("20251001120000"),
  });
  assert.throws(
    () => validateHistory(after),
    /comes after a version of our own/,
  );

  const newest = structuredClone(history);
  newest.versions.pop();
  assert.throws(() => validateHistory(newest), /newest version is archived/);

  const address = structuredClone(history);
  address.versions[0].archived = LEARN;
  assert.throws(() => validateHistory(address), /not a saved copy address/);
});

test("the courses of the exam follow their version to its new number", () => {
  const dir = mkdtempSync(join(tmpdir(), "archived-courses-"));
  try {
    const course = (n) =>
      `{\n  "code": "DP-700",\n  "inputs": {\n    "guideVersion": {\n      "n": ${n},\n      "asOf": "2026-12-18"\n    }\n  }\n}\n`;
    writeFileSync(join(dir, "DP-700.json"), course(1));
    writeFileSync(join(dir, "DP-700.next.json"), course(2));
    writeFileSync(join(dir, "DP-600.json"), course(1));
    const changed = renumberedCourses(
      dir,
      "DP-700",
      new Map([
        [1, 3],
        [2, 4],
      ]),
    );
    assert.deepEqual(
      changed.map((c) => [c.file.endsWith(".next.json"), c.text]),
      [
        [false, course(3)],
        [true, course(4)],
      ],
    );
    assert.equal(readFileSync(join(dir, "DP-600.json"), "utf8"), course(1));
    assert.deepEqual(renumberedCourses(dir, "DP-700", new Map([[1, 1]])), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the change page says which versions come from saved copies", () => {
  const { history } = withArchivedVersions(
    ownHistory(["2026-12-18", domains(), "2026-12-09"]),
    [
      snapshot("2024-04-19", "2024-01-15", OLDER()),
      snapshot("2025-09-01", "2025-06-01", OLD()),
    ],
  );
  const page = buildChangePage(history, { now: at("2026-12-10") });
  assert.deepEqual(
    page.tabs.map((t) => t.label),
    ["Changes", "Current", "Upcoming", "Previous", "History"],
  );
  assert.match(tab(page, "Changes").note, /takes effect on December 18, 2026/);
  const historyHtml = tab(page, "History").html;
  assert.match(
    historyHtml,
    /We started recording on December 9, 2026\. The versions before that come from copies of Microsoft's page that the Internet Archive saved/,
  );
  assert.match(historyHtml, /April 19, 2024<\/strong>: oldest version we have/);
  assert.match(
    historyHtml,
    /September 1, 2025<\/strong>: a new version \(skills measured as of June 1, 2025\) was on Microsoft's page/,
  );
  assert.match(
    historyHtml,
    /Microsoft published it at some point between the two/,
  );
  assert.match(
    historyHtml,
    /href="https:\/\/web\.archive\.org\/web\/20250901120000\//,
  );
  assert.doesNotMatch(historyHtml, /first version recorded/);
  assert.match(
    tab(page, "Previous").html,
    /Dated January 15, 2024\. From a <a href="https:\/\/web\.archive\.org\/web\/20240419120000\/[^"]+"[^>]*>copy of Microsoft's page<\/a> that the Internet Archive saved on April 19, 2024; a copy saved on September 1, 2025 shows the next version\./,
  );
});

test("an undated change after a saved copy is dated by the two days that bound it", () => {
  const { history } = withArchivedVersions(
    ownHistory([null, domains(), "2026-12-09"]),
    [snapshot("2025-09-01", null, OLD())],
  );
  const page = buildChangePage(history, { now: at("2026-12-10") });
  assert.match(
    tab(page, "Changes").note,
    /The study guide changed between September 1, 2025 and December 9, 2026\./,
  );
  assert.match(
    tab(page, "Previous").html,
    /saved on September 1, 2025; we first saw the next version on December 9, 2026\./,
  );
});

test("a saved copy is named by its exam and timestamp, and keeps the Learn address it was saved from", () => {
  const plain =
    "https://learn.microsoft.com/credentials/certifications/resources/study-guides/mb-800";
  const page = `<a href="https://web.archive.org/web/20260916013546/${plain}">x</a>`;
  assert.deepEqual(savedSnapshot("MB-800-20260916013546.htm", "MB-800", page), {
    day: "2026-09-16",
    timestamp: "20260916013546",
    original: plain,
    url: `https://web.archive.org/web/20260916013546/${plain}`,
    raw: `https://web.archive.org/web/20260916013546id_/${plain}`,
    file: "MB-800-20260916013546.htm",
  });
  // No link of the archive in the page: the address with /en-us/.
  assert.equal(
    savedSnapshot("mb-800-20260714205750.html", "MB-800", "").original,
    "https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/mb-800",
  );
  // A link of another copy does not count: the timestamp must be the file's.
  assert.equal(
    savedSnapshot(
      "MB-800-20260714205750.htm",
      "MB-800",
      `https://web.archive.org/web/20260101000000/${plain}`,
    ).original,
    "https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/mb-800",
  );
  for (const name of [
    "MB-820-20260916013546.htm",
    "MB-800.htm",
    "MB-800-2026091601.htm",
    "MB-800-20260916013546.txt",
    "mb-800 (1).htm",
  ])
    assert.equal(savedSnapshot(name, "MB-800", ""), null, name);
});

test("--saved reads the saved copies of the exam made before the hub's record, and nothing from the archive", () => {
  const root = mkdtempSync(join(tmpdir(), "archived-saved-"));
  try {
    const dir = join(root, "history");
    const saved = join(root, "saved");
    const courses = join(root, "courses");
    for (const d of [dir, saved, courses]) mkdirSync(d);
    let history = emptyHistory("PL-600");
    history = recordVersion(
      history,
      guide({ asOf: "2026-12-18", domains: domains() }),
      "2026-12-09",
    ).history;
    writeHistory(dir, history);
    const html = readFileSync(
      resolve(
        import.meta.dirname,
        "../fixtures/new-exam/study-guide-pl-600.html",
      ),
      "utf8",
    );
    writeFileSync(join(saved, "PL-600-20260301120000.html"), html);
    // Saved on the first day of the hub's record: not older, so left out.
    writeFileSync(join(saved, "PL-600-20261209120000.html"), html);
    writeFileSync(join(saved, "PL-900-20260301120000.html"), html);
    // A copy whose skills section the reader could not follow (its heading and nothing under it) is skipped.
    const cut = (page, from, to) =>
      page.slice(0, page.indexOf("</h2>", page.indexOf(from)) + 5) +
      page.slice(page.indexOf(to));
    const empty = cut(
      cut(html, '<h2 id="skills-measured-as-of', '<h2 id="study-resources"'),
      '<h2 id="skills-measured-prior',
      '<h2 id="ms--additional-resources',
    );
    writeFileSync(join(saved, "PL-600-20260201120000.html"), empty);
    const run = spawnSync(
      process.execPath,
      [
        resolve(
          import.meta.dirname,
          "../../scripts/study-guide-history-archived.mjs",
        ),
        "PL-600",
        "--saved",
        saved,
        "--dir",
        dir,
        "--courses",
        courses,
        "--write",
      ],
      { encoding: "utf8", timeout: 30000 },
    );
    assert.equal(run.status, 0, run.stderr + run.stdout);
    assert.match(run.stdout, /PL-600: 2 saved copies before 2026-12-09/);
    assert.match(
      run.stdout,
      /2026-02-01: skipped, the skills section is empty/,
    );
    const written = readHistory(dir, "PL-600");
    assert.deepEqual(
      written.versions.map((v) => [v.n, !!v.archived, v.firstSeen]),
      [
        [1, true, "2026-03-01"],
        [2, false, "2026-12-09"],
      ],
    );
    // The version keeps the address of the copy it was read from.
    assert.match(
      JSON.stringify(written.versions[0]),
      /web\.archive\.org\/web\/20260301120000\//,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
