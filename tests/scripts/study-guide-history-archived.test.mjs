// scripts/study-guide-history-archived.mjs and withArchivedVersions of scripts/lib/guide-history.mjs: older study
// guide versions read from copies the Internet Archive saved (docs/study-guide-changes.md, "Older versions from the
// Internet Archive"), and how the change page shows them. Offline; the guides are the small fixtures of
// tests/fixtures/study-guide-changes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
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
  showsVersion,
  validateHistory,
  withArchivedVersions,
  writeHistory,
} from "../../scripts/lib/guide-history.mjs";
import { parseStudyGuide } from "../../scripts/new-exam-check.mjs";
import {
  ArchiveBusy,
  guideAddresses,
  lastOlderCopy,
  renumberedCourses,
  run,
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
    const importSaved = (...options) => {
      const done = spawnSync(
        process.execPath,
        [
          resolve(
            import.meta.dirname,
            "../../scripts/study-guide-history-archived.mjs",
          ),
          "PL-600",
          ...["--saved", saved, "--dir", dir, "--courses", courses],
          ...options,
        ],
        { encoding: "utf8", timeout: 30000 },
      );
      assert.equal(done.status, 0, done.stderr + done.stdout);
      return done.stdout;
    };
    // The newest copy already shows an older version, so the one before it is not even looked at ...
    const output = importSaved("--write");
    assert.match(output, /PL-600: 2 saved copies before 2026-12-09/);
    assert.doesNotMatch(output, /2026-02-01/);
    // ... unless every copy is asked for. Without --write nothing is written.
    const before = readFileSync(join(dir, "PL-600.json"), "utf8");
    const all = importSaved("--all");
    assert.match(all, /2026-02-01: skipped, the skills section is empty/);
    assert.match(all, /dry run/);
    assert.equal(readFileSync(join(dir, "PL-600.json"), "utf8"), before);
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

test("the last older copy is found in a few looks, wherever the change lies", async () => {
  for (let count = 0; count <= 40; count++)
    for (let older = 0; older <= count; older++) {
      const copies = Array.from({ length: count }, (_, i) => i);
      const looked = new Set();
      const found = await lastOlderCopy(copies, async (i) => {
        looked.add(i);
        return i < older ? "older" : "ours";
      });
      assert.equal(found, older ? older - 1 : null, `${older} of ${count}`);
      assert.ok(looked.size <= 11, `${looked.size} looks at ${count} copies`);
    }
});

test("copies that cannot be read are passed over, and none is overlooked because of them", async () => {
  // every way five copies can be unreadable (x), with the change at any place
  for (let mask = 0; mask < 32; mask++)
    for (let older = 0; older <= 5; older++) {
      const states = [0, 1, 2, 3, 4].map((i) =>
        mask & (1 << i) ? null : i < older ? "older" : "ours",
      );
      const found = await lastOlderCopy(
        [0, 1, 2, 3, 4],
        async (i) => states[i],
      );
      const expected = states.lastIndexOf("older");
      assert.equal(found, expected < 0 ? null : expected, states.join());
    }
});

test("a page shows a version by its date, or by the same lines when the guide has no date", () => {
  const own = ownHistory(["2026-12-18", domains(), "2026-12-09"]).versions[0];
  assert.equal(
    showsVersion(guide({ asOf: "2026-12-18", domains: OLD() }), own),
    true,
  );
  assert.equal(
    showsVersion(guide({ asOf: "2025-06-01", domains: domains() }), own),
    false,
  );
  const undated = ownHistory([null, domains(), "2026-12-09"]).versions[0];
  assert.equal(
    showsVersion(guide({ asOf: null, domains: domains() }), undated),
    true,
  );
  assert.equal(
    showsVersion(guide({ asOf: null, domains: OLD() }), undated),
    false,
  );
  assert.equal(showsVersion(["## Study resources"], own), false);
});

/**
 * A made-up archive of PL-600's study guide in a scratch folder, and the import run against it: 60 copies, the
 * hub's own version ("ours") on the page from copy `changed` on, the version dated January 15, 2024 before.
 */
function fakeArchive(t, { changed = 41, busyAt = Infinity, missing } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "archived-run-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const dir = join(folder, "history");
  const courses = join(folder, "courses");
  const cache = join(folder, "cache");
  for (const d of [dir, courses]) mkdirSync(d);
  const ours = readFileSync(
    resolve(
      import.meta.dirname,
      "../fixtures/new-exam/study-guide-pl-600.html",
    ),
    "utf8",
  );
  const older = ours
    .replaceAll("September 23, 2024", "January 15, 2024")
    .replace("<li>", "<li>(formerly) ");
  assert.notEqual(older, ours);
  writeHistory(
    dir,
    recordVersion(
      emptyHistory("PL-600"),
      parseStudyGuide(ours, "PL-600").lines,
      "2026-10-15",
    ).history,
  );
  const stamps = Array.from({ length: 60 }, (_, i) => {
    const day = new Date(Date.UTC(2026, 7, 1 + i)).toISOString().slice(0, 10);
    return `${day.replaceAll("-", "")}120000`;
  });
  const asked = [];
  const get = async (url) => {
    if (asked.length >= busyAt)
      throw new ArchiveBusy("the archive answered 429");
    asked.push(url);
    if (url.includes("/cdx/"))
      return url.includes("en-us")
        ? JSON.stringify([
            ["timestamp", "original", "statuscode"],
            ...stamps.map((stamp) => [
              stamp,
              `https://${guideAddresses("PL-600")[0]}`,
              "200",
            ]),
          ])
        : "";
    const at = stamps.indexOf(/\/web\/(\d{14})id_\//.exec(url)[1]);
    return at === missing ? null : at < changed ? older : ours;
  };
  const lines = [];
  t.mock.method(console, "log", (line) => lines.push(line));
  t.mock.method(console, "error", (line) => lines.push(line));
  return {
    asked,
    cache,
    get,
    history: () => readHistory(dir, "PL-600"),
    file: () => readFileSync(join(dir, "PL-600.json"), "utf8"),
    output: () => lines.splice(0).join("\n"),
    run: (args, how = get) =>
      run(
        [...args, "--dir", dir, "--courses", courses, "--cache", cache],
        how ?? undefined,
      ),
    dir,
  };
}

test("the import asks the archive for its list and a few copies, and adds the version before ours", async (t) => {
  const archive = fakeArchive(t);
  assert.equal(await archive.run(["PL-600", "--write"]), 0);
  assert.ok(archive.asked.length <= 14, `${archive.asked.length} requests`);
  assert.deepEqual(
    archive.history().versions.map((v) => [v.asOf, v.firstSeen, !!v.archived]),
    // copy 41 of 60 (counted from August 1) is the last one before the change
    [
      ["2024-01-15", "2026-09-10", true],
      ["2024-09-23", "2026-10-15", false],
    ],
  );
  assert.match(archive.output(), /Added a version to: PL-600$/);
  const page = buildChangePage(archive.history(), { now: at("2026-12-10") });
  assert.match(
    tab(page, "Previous").html,
    /Dated January 15, 2024\. From a .+copy of Microsoft's page<\/a> that the Internet Archive saved on September 10, 2026; we first saw the next version on October 15, 2026\./,
  );

  // Every page it got is kept: running it again needs nothing from the archive and changes nothing.
  const written = archive.file();
  const requests = archive.asked.length;
  assert.equal(await archive.run(["PL-600", "--write"]), 0);
  assert.equal(archive.asked.length, requests);
  assert.equal(archive.file(), written);
});

test("an archive that refuses more requests stops the run, which goes on from there the next time", async (t) => {
  const archive = fakeArchive(t, { busyAt: 5 });
  const before = archive.file();
  assert.equal(await archive.run(["PL-600", "MB-800", "--write"]), 1);
  assert.equal(archive.file(), before);
  assert.equal(archive.asked.length, 5);
  assert.match(
    archive.output(),
    /PL-600: the archive answered 429[\s\S]*Added a version to: none\nNot done, because the archive refuses more requests now: PL-600, MB-800\. Run the same command again later/,
  );
  // three of the five requests were copies, and they are kept with the list
  assert.equal(
    readdirSync(archive.cache).filter((f) => f.endsWith(".htm")).length,
    3,
  );
  assert.ok(existsSync(join(archive.cache, "PL-600-copies.json")));
});

test("a copy that the archive lists but has no page for is passed over, and not kept", async (t) => {
  // copy 40 is the last one before the change: without its page the one before it is the last older copy
  const archive = fakeArchive(t, { missing: 40 });
  assert.equal(await archive.run(["PL-600", "--write"]), 0);
  assert.equal(archive.history().versions[0].firstSeen, "2026-09-09");
  assert.match(
    archive.output(),
    /2026-09-10: skipped, the archive has no page for this copy/,
  );
  assert.ok(!existsSync(join(archive.cache, "PL-600-20260910120000.htm")));
});

test("when the copies only show our own version, the history stays as it is", async (t) => {
  const archive = fakeArchive(t, { changed: 0 });
  // a version that an earlier import added is not lost either
  const kept = withArchivedVersions(archive.history(), [
    {
      day: "2024-03-01",
      url: `https://web.archive.org/web/20240301120000/https://${guideAddresses("PL-600")[0]}`,
      lines: guide({ asOf: "2024-01-15", domains: OLD() }),
    },
  ]).history;
  writeHistory(archive.dir, kept);
  const before = archive.file();
  assert.equal(await archive.run(["PL-600", "--write"]), 0);
  assert.equal(archive.file(), before);
  assert.match(archive.output(), /No older version found: PL-600$/);
});

/** The script's own way to ask, with a made-up network and waits that are written down instead of waited for. */
function fakeNetwork(t, answer) {
  const waits = [];
  const requests = [];
  t.mock.method(globalThis, "setTimeout", (done, ms) => {
    waits.push(ms);
    queueMicrotask(done);
  });
  t.mock.method(globalThis, "fetch", async (url, { headers }) => {
    requests.push({ url, agent: headers["User-Agent"] });
    return answer(url, requests.length);
  });
  return { waits, requests };
}
const answerWith = (url, text, { status = 200, headers = {} } = {}) => ({
  ok: status === 200,
  status,
  url,
  headers: new Headers(headers),
  text: async () => text,
});
/** No second argument for `run`: the script asks the (made-up) network itself. */
const overTheNetwork = null;

test("the script waits between its requests, and as long as the archive tells it to", async (t) => {
  const archive = fakeArchive(t);
  const { waits, requests } = fakeNetwork(t, async (url, n) =>
    n === 3
      ? answerWith(url, "", { status: 429, headers: { "retry-after": "120" } })
      : answerWith(url, await archive.get(url)),
  );
  assert.equal(await archive.run(["PL-600", "--write"], overTheNetwork), 0);
  assert.equal(archive.history().versions[0].asOf, "2024-01-15");
  assert.ok(waits.includes(120000), "the wait that the archive asked for");
  // one wait before every request but the first, of about six seconds
  assert.ok(waits.filter((ms) => ms > 5000).length >= requests.length - 1);
  assert.equal(requests[2].url, requests[3].url);
  assert.match(requests[0].agent, /msfthub-study-guide-history/);
});

test("the script gives up after a few refusals, and at once when it is not welcome", async (t) => {
  for (const [status, tries] of [
    [429, 4],
    [503, 4],
    [403, 1],
  ])
    await t.test(`${status}`, async (t) => {
      const archive = fakeArchive(t);
      const { requests } = fakeNetwork(t, async (url) =>
        answerWith(url, "", { status }),
      );
      assert.equal(await archive.run(["PL-600", "MB-800"], overTheNetwork), 1);
      assert.equal(requests.length, tries);
      assert.match(
        archive.output(),
        /refuses more requests now: PL-600, MB-800\./,
      );
    });
});

test("a copy that leads to another day, or to nothing, is no copy", async (t) => {
  const archive = fakeArchive(t);
  fakeNetwork(t, async (url) => {
    if (url.includes("/20260910120000id_/"))
      return answerWith(url.replace("20260910120000", "20260101120000"), "?");
    if (url.includes("/20260909120000id_/"))
      return answerWith(url, "", { status: 404 });
    return answerWith(url, await archive.get(url));
  });
  assert.equal(await archive.run(["PL-600", "--write"], overTheNetwork), 0);
  assert.equal(archive.history().versions[0].firstSeen, "2026-09-08");
});
