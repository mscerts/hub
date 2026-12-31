import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import {
  NEWS_RE,
  buildReport,
  classify,
  config,
  examCodes,
  hubPages,
  issueTitle,
  loadGuides,
  parseFeed,
  plain,
  readWatchList,
  titlePhrases,
  topicMatches,
  videoKind,
} from "../../scripts/channel-watch.mjs";

const root = resolve(import.meta.dirname, "../..");
const script = join(root, "scripts/channel-watch.mjs");
// A trimmed copy of the real feed of John Savill's channel (2026-12-10): a Tech in Five, a weekly update, a study
// cram, two overviews and a Short.
const FIXTURE = readFileSync(
  join(root, "tests/fixtures/channel-watch/feed.xml"),
  "utf8",
);
const CHANNEL = "UCpIn7ox7j7bH_OFj7tYouOQ";
const ZWSP = String.fromCharCode(0x200b);

// --- Helpers ------------------------------------------------------------------------------------------------------

/** A hub with exam pages and study guides, in a temp folder. */
async function makeHub(dir) {
  const docs = join(dir, "docs");
  const archive = join(dir, "archive");
  const history = join(dir, "history");
  for (const folder of [
    join(docs, "security"),
    join(docs, "azure"),
    join(archive, "azure"),
    history,
  ])
    await mkdir(folder, { recursive: true });
  await writeFile(join(docs, "security", "SC-300.mdx"), "---\n---\n");
  await writeFile(join(docs, "azure", "AZ-900.mdx"), "---\n---\n");
  await writeFile(join(docs, "azure", "AZ-700.mdx"), "---\n---\n");
  await writeFile(join(archive, "azure", "AZ-500.mdx"), "---\n---\n");
  const guide = (code, lines) =>
    writeFile(
      join(history, `${code}.json`),
      JSON.stringify({
        schemaVersion: 1,
        code,
        versions: [
          { n: 1, asOf: "2026-01-01", firstSeen: "2026-01-01", lines },
        ],
      }),
    );
  await guide("SC-300", [
    "## Skills measured as of January 1, 2026",
    "### Audience profile",
    "- You configure Conditional Access in the audience profile, which never counts",
    "### Implement access management (25–30%)",
    "#### Plan and implement Conditional Access",
    "- Plan Conditional Access policy assignments",
    "- Implement continuous access evaluation",
  ]);
  await guide("AZ-900", [
    "## Skills measured as of January 1, 2026",
    "### Describe Azure architecture (35–40%)",
    "- Describe Microsoft Entra Conditional Access",
    "- Describe availability zones",
  ]);
  await guide("AZ-700", [
    "## Skills measured as of January 1, 2026",
    "- Select an ExpressRoute connectivity model",
    "- Design and implement database constraints, including PRIMARY KEY and DEFAULT",
  ]);
  // A retired exam's guide is never suggested.
  await guide("AZ-500", ["- Configure ExpressRoute encryption"]);
  return { docs, archive, history };
}

/** A local stand-in for YouTube's feed endpoint: `respond(channelId)` gives `{ status, body }`. */
async function feedServer(respond) {
  const server = createServer((req, res) => {
    const id = new URL(req.url, "http://localhost").searchParams.get(
      "channel_id",
    );
    const { status = 200, body = "" } = respond(id) ?? {};
    res.writeHead(status, { "Content-Type": "text/xml" });
    res.end(body);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${server.address().port}/feeds/videos.xml`;
  return { url, close: () => new Promise((done) => server.close(done)) };
}

function runScript(env) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [script], {
      env: { ...process.env, GITHUB_ACTIONS: "", ...env },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) => done({ code, stdout, stderr }));
  });
}

const outputs = async (file) =>
  Object.fromEntries(
    (await readFile(file, "utf8").catch(() => ""))
      .split("\n")
      .filter(Boolean)
      .map((line) => [
        line.slice(0, line.indexOf("=")),
        line.slice(line.indexOf("=") + 1),
      ]),
  );

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), "channel-watch-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const hub = await makeHub(dir);
  const watch = join(dir, "watched-channels.json");
  await writeFile(
    watch,
    JSON.stringify({
      channels: [{ id: CHANNEL, name: "John Savill's Technical Training" }],
    }),
  );
  let n = 0;
  const env = (server, extra = {}) => {
    n += 1;
    return {
      FEED_BASE_URL: server.url,
      WATCH_FILE: watch,
      TRACKER_FILE: join(dir, "channel-videos.json"),
      HISTORY_DIR: hub.history,
      DOCS_DIR: hub.docs,
      ARCHIVE_DIR: hub.archive,
      REPORT_FILE: join(dir, `report-${n}.md`),
      ERROR_FILE: join(dir, `error-${n}.md`),
      GITHUB_OUTPUT: join(dir, `output-${n}`),
      GITHUB_STEP_SUMMARY: join(dir, `summary-${n}.md`),
      FETCH_ATTEMPTS: "1",
      RETRY_BASE_MS: "0",
      ...extra,
    };
  };
  return { dir, hub, watch, env, tracker: join(dir, "channel-videos.json") };
}

// --- Titles -------------------------------------------------------------------------------------------------------

test("exam codes are read from a title, also with a non-breaking hyphen, each once", () => {
  assert.deepEqual(examCodes("AZ-900 and AZ‑900 vs SC-300, AB-1234"), [
    "AZ-900",
    "SC-300",
    "AB-1234",
  ]);
  assert.deepEqual(examCodes("Azure Weekly Update"), []);
});

test("a title is about an exam when it names a code or says study cram, exam or certification", () => {
  assert.equal(
    classify("AZ-900 (Azure Fundamentals) Study Cram - 2027 Edition").exam,
    true,
  );
  assert.deepEqual(classify("Microsoft Certification Exam Prep").terms.sort(), [
    "certification",
    "exam prep",
  ]);
  assert.equal(classify("Azure Bastion Premium").exam, false);
  // A word that only contains "exam" is not one.
  assert.equal(classify("An example of resiliency").exam, false);
});

test("news formats are never reported, whatever they mention", () => {
  for (const title of [
    "Azure Weekly Update - 4th December 2026",
    "Microsoft AI Update November 2026",
    "Tech in Five - What's the fuss with cryptography right now?",
    "Ignite 2026 Summary",
    "Azure State of the Union 2026",
  ])
    assert.match(title, NEWS_RE, title);
  assert.doesNotMatch("Building agents with Copilot Studio", NEWS_RE);
});

// --- The feed -----------------------------------------------------------------------------------------------------

test("the real feed is read: ids, titles, dates, Shorts, and the channel id the header writes without UC", () => {
  const feed = parseFeed(FIXTURE);
  assert.equal(feed.ok, true);
  assert.equal(feed.channelId, CHANNEL.slice(2));
  assert.equal(feed.title, "John Savill's Technical Training");
  assert.equal(feed.videos.length, 6);
  const cram = feed.videos.find((v) => v.id === "ukzA54oxToc");
  assert.equal(
    cram.title,
    "AZ-900 (Azure Fundamentals) Study Cram - 2027 Edition",
  );
  assert.match(cram.published, /^2026-11-30T/);
  assert.deepEqual(
    feed.videos.filter((v) => v.short).map((v) => v.id),
    ["WaNfKRSJ_2c"],
  );
  // The apostrophe arrives as an entity in the feed.
  assert.ok(feed.videos.some((v) => v.title.includes("What's the fuss")));
});

test("a document that is not a channel feed is not read", () => {
  assert.equal(parseFeed("<html><body>Error 404</body></html>").ok, false);
  assert.equal(parseFeed("").ok, false);
});

// --- Topic videos -------------------------------------------------------------------------------------------------

test("the guides are the current skill lines of the live exam pages, without the audience profile", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "channel-watch-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const hub = await makeHub(dir);
  const guides = loadGuides(hub.history, hubPages(hub.docs, hub.archive));
  assert.deepEqual(
    guides.map((g) => g.code),
    ["AZ-700", "AZ-900", "SC-300"],
  );
  const sc300 = guides.find((g) => g.code === "SC-300").lines;
  assert.ok(sc300.includes("Plan Conditional Access policy assignments"));
  assert.ok(!sc300.some((line) => /audience profile/.test(line)));
  assert.ok(!sc300.some((line) => /Skills measured/.test(line)));
});

test("a product named in a title is matched to the skill lines that name it", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "channel-watch-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const hub = await makeHub(dir);
  const guides = loadGuides(hub.history, hubPages(hub.docs, hub.archive));
  const ca = topicMatches(
    "Quick overview of Conditional Access Policy Plans",
    guides,
  );
  assert.deepEqual(
    ca.map((m) => m.code),
    ["SC-300", "AZ-900"],
  );
  assert.deepEqual(ca[0].phrases, ["conditional access policy"]);
  assert.deepEqual(ca[0].lines, ["Plan Conditional Access policy assignments"]);
  // A single product name, not suggested for a retired exam.
  assert.deepEqual(
    topicMatches("ExpressRoute Gateway Scalable", guides).map((m) => m.code),
    ["AZ-700"],
  );
  // A rare lowercase phrase counts.
  assert.deepEqual(
    topicMatches("Understanding Azure Availability Zone Mappings", guides).map(
      (m) => m.code,
    ),
    ["AZ-900"],
  );
  // A SQL keyword in capitals is not the title's "Default", and a generic word alone matches nothing.
  assert.deepEqual(
    topicMatches("Azure Enclave - Secure by Default", guides),
    [],
  );
  assert.deepEqual(topicMatches("Azure Security Overview", guides), []);
});

test("a phrase named in too many guides says nothing about an exam", () => {
  const guides = Array.from({ length: 13 }, (_, i) => ({
    code: `XX-${100 + i}`,
    lines: ["Implement Conditional Access policies"],
  }));
  assert.deepEqual(topicMatches("Conditional Access deep dive", guides), []);
  assert.equal(
    topicMatches("Conditional Access deep dive", guides.slice(0, 12)).length,
    12,
  );
});

test("title phrases leave out stop words at the edges and all-generic phrases", () => {
  const phrases = titlePhrases("Deep Dive on Microsoft Entra Private Access");
  assert.ok(phrases.includes("microsoft entra private access"));
  assert.ok(phrases.includes("entra"));
  assert.ok(!phrases.includes("deep dive"));
  // Every word generic: no phrase of its own.
  assert.ok(!phrases.includes("private access"));
  assert.ok(!phrases.includes("microsoft"));
  assert.deepEqual(phrases.forms.get("entra"), ["Entra"]);
});

test("a video is news, an exam video, a topic video or other", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "channel-watch-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const hub = await makeHub(dir);
  const guides = loadGuides(hub.history, hubPages(hub.docs, hub.archive));
  const kind = (title, short = false) =>
    videoKind({ title, short }, guides).kind;
  assert.equal(kind("Azure Weekly Update - 4th December 2026"), "news");
  assert.equal(kind("Conditional Access overview #shorts", true), "news");
  assert.equal(kind("AZ-900 Study Cram"), "exam");
  assert.equal(kind("Continuous Access Evaluation Deep Dive"), "topic");
  assert.equal(kind("M365 Resilience Overview"), "other");
});

test("a word that few guides hold in lower case is a hint for a video without a match, never a suggestion", () => {
  // the two real skill lines about passkeys, and a word that says nothing
  const guides = [
    {
      code: "GH-900",
      lines: [
        "Describe how to secure accounts with two-factor authentication (2FA) and passkeys",
      ],
    },
    {
      code: "SC-300",
      lines: [
        "Implement and manage authentication methods, including certificate-based authentication, Temporary Access Pass, Microsoft Authenticator, and passkeys (FIDO2)",
        "Upgrade a tenant",
      ],
    },
    { code: "MB-820", lines: ["Create installation and upgrade codeunits"] },
    { code: "MD-102", lines: ["Deploy and upgrade Windows clients"] },
    { code: "AZ-802", lines: ["Plan an in-place upgrade"] },
  ];
  const video = { title: "Tech in Ten - What are Passkeys?" };
  const verdict = videoKind(video, guides);
  assert.equal(verdict.kind, "other");
  assert.deepEqual(verdict.matches, []);
  assert.deepEqual(
    verdict.hints.map((hint) => [hint.word, hint.exams.map((e) => e.code)]),
    [["passkeys", ["GH-900", "SC-300"]]],
  );
  // more guides than MAX_HINT_EXAMS: the word says nothing about an exam
  assert.deepEqual(
    videoKind({ title: "Azure Files Performance Upgrade" }, guides).hints,
    [],
  );
  // a video that has a match needs no hint
  assert.equal(
    videoKind({ title: "Microsoft Authenticator and Passkeys" }, guides).hints,
    undefined,
  );

  const report = buildReport(
    [
      {
        channel: { name: "A channel" },
        video: {
          ...video,
          id: "abcdefghijk",
          published: "2026-12-21T00:00:00Z",
        },
        why: verdict,
      },
    ],
    new Map([
      ["GH-900", { area: "github", archived: false }],
      ["SC-300", { area: "security", archived: false }],
    ]),
  );
  assert.match(report, /the check found no product or feature of the title/);
  assert.ok(!/no exam page's study guide names/.test(report));
  assert.ok(
    report.includes(
      `  - hint, "passkeys": **GH${ZWSP}-900**, hub page /certs/github/gh-900/ (Videos tab), skill: Describe how to secure accounts with two-factor authentication (2FA) and passkeys`,
    ),
  );
});

// --- Files and text -----------------------------------------------------------------------------------------------

test("the watch list must name real channel ids, once each", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "channel-watch-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "w.json");
  const write = (data) => writeFile(file, JSON.stringify(data));
  await write({ channels: [] });
  assert.throws(() => readWatchList(file), /at least one channel/);
  await write({ channels: [{ id: "NTFAQGuy", name: "x" }] });
  assert.throws(() => readWatchList(file), /not a YouTube channel id/);
  await write({
    channels: [
      { id: CHANNEL, name: "a" },
      { id: CHANNEL, name: "b" },
    ],
  });
  assert.throws(() => readWatchList(file), /listed twice/);
  await write({ channels: [{ id: CHANNEL, name: "a" }] });
  assert.equal(readWatchList(file).length, 1);
});

test("the committed watch list is valid and names John Savill's channel", () => {
  const channels = readWatchList(
    join(root, "src/data_files/watched-channels.json"),
  );
  assert.ok(channels.some((c) => c.id === CHANNEL));
});

test("feed text is made safe for an issue", () => {
  assert.equal(
    plain("Hi @team see #12 and GH-300"),
    `Hi @${ZWSP}team see #${ZWSP}12 and GH${ZWSP}-300`,
  );
  assert.equal(
    plain("**bold** <b>[x](y)</b> `c`"),
    "\\*\\*bold\\*\\* \\<b\\>\\[x\\](y)\\</b\\> \\`c\\`",
  );
});

test("the issue title names one video, or the count and the first two", () => {
  assert.equal(issueTitle([{ title: "A" }]), "New video to review: A");
  assert.equal(
    issueTitle([{ title: "A" }, { title: "B" }, { title: "C" }]),
    "New videos to review (3): A; B +1 more",
  );
  assert.ok(issueTitle([{ title: "x".repeat(400) }]).length <= 200);
});

// --- Runs ---------------------------------------------------------------------------------------------------------

test("end to end: a silent baseline, a quiet run, then one issue for the new videos that are not news", async (t) => {
  const { env, tracker } = await setup(t);
  let body = FIXTURE;
  const server = await feedServer(() => ({ body }));
  t.after(server.close);

  // First run: baseline, no issue.
  let e = env(server);
  let run = await runScript(e);
  assert.equal(run.code, 0, run.stderr);
  let out = await outputs(e.GITHUB_OUTPUT);
  assert.equal(out.changes_found, "false");
  assert.equal(out.baseline_updated, "true");
  assert.equal(out.feed_read, "true");
  const recorded = JSON.parse(await readFile(tracker, "utf8"));
  const videos = recorded.channels[CHANNEL].videos;
  assert.equal(videos.length, 6);
  assert.equal(videos.find((v) => v.id === "WaNfKRSJ_2c").kind, "news");
  assert.equal(videos.find((v) => v.id === "ukzA54oxToc").kind, "exam");
  assert.equal(videos.find((v) => v.id === "BPuEMmylXzM").kind, "topic");
  assert.equal(videos.find((v) => v.id === "OzCKCAV3eWU").kind, "other");
  assert.ok(existsSync(e.GITHUB_STEP_SUMMARY));

  // Second run: nothing new, nothing written.
  const before = await readFile(tracker, "utf8");
  e = env(server);
  run = await runScript(e);
  out = await outputs(e.GITHUB_OUTPUT);
  assert.equal(out.changes_found, "false");
  assert.equal(out.baseline_updated, "false");
  assert.equal(await readFile(tracker, "utf8"), before);

  // Four videos the tracker does not know: one issue with the cram, the topic and the other video, not the update.
  const known = JSON.parse(before);
  const unknown = ["ukzA54oxToc", "BPuEMmylXzM", "OzCKCAV3eWU", "H48lWXcFkHg"];
  known.channels[CHANNEL].videos = known.channels[CHANNEL].videos.filter(
    (v) => !unknown.includes(v.id),
  );
  await writeFile(tracker, JSON.stringify(known));
  e = env(server);
  run = await runScript(e);
  assert.equal(run.code, 0, run.stderr);
  out = await outputs(e.GITHUB_OUTPUT);
  assert.equal(out.changes_found, "true");
  assert.equal(out.baseline_updated, "true");
  assert.equal(
    out.issue_title,
    "New videos to review (3): AZ-900 (Azure Fundamentals) Study Cram - 2027 Edition; Quick overview of Conditional Access Policy Plans +1 more",
  );
  const report = await readFile(e.REPORT_FILE, "utf8");
  assert.match(report, /## Exam videos[\s\S]*Study Cram - 2027 Edition/);
  assert.match(
    report,
    new RegExp(`AZ${ZWSP}-900:\\*\\* hub page /certs/azure/az-900/`),
  );
  assert.match(report, /## Topic videos[\s\S]*Conditional Access Policy Plans/);
  assert.match(
    report,
    new RegExp(
      `\\*\\*SC${ZWSP}-300\\*\\* \\(conditional access policy\\): hub page /certs/security/sc-300/`,
    ),
  );
  assert.match(report, /skill: Plan Conditional Access policy assignments/);
  assert.match(
    report,
    /## Other videos\n[\s\S]*M365 Resilience Overview \(2026-11-23\)/,
  );
  assert.doesNotMatch(report, /Weekly Update/);
  assert.match(report, /https:\/\/www\.youtube\.com\/watch\?v=BPuEMmylXzM/);
});

test("a feed that cannot be fetched is counted once a day, never evidence, and alerts only after several days", async (t) => {
  const { env, tracker } = await setup(t);
  let status = 200;
  const server = await feedServer(() =>
    status === 200 ? { body: FIXTURE } : { status },
  );
  t.after(server.close);
  await runScript(env(server)); // baseline
  const videos = JSON.parse(await readFile(tracker, "utf8")).channels[CHANNEL]
    .videos.length;

  status = 500;
  for (let day = 1; day <= 3; day++) {
    for (let run = 1; run <= 6; run++) {
      const name = `day ${day}, run ${run}`;
      const e = env(server, {
        FETCH_FAILURE_DAYS: "3",
        TODAY: `2027-01-0${day}`,
      });
      const result = await runScript(e);
      const out = await outputs(e.GITHUB_OUTPUT);
      assert.equal(out.feed_read, "false");
      assert.equal(out.changes_found, "false");
      assert.equal(out.baseline_updated, String(run === 1), name);
      assert.equal(out.extraction_failed, String(day === 3 && run === 1), name);
      assert.equal(out.feed_problem, String(day === 3), name);
      assert.equal(result.code, 0);
      if (day === 3 && run === 1)
        assert.match(
          await readFile(e.ERROR_FILE, "utf8"),
          /HTTP 500\), 3 day\(s\) in a row/,
        );
    }
  }
  const state = JSON.parse(await readFile(tracker, "utf8")).channels[CHANNEL];
  assert.equal(state.problem, 3);
  assert.equal(state.problemOn, "2027-01-03");
  assert.equal(state.videos.length, videos);

  // The feed is back: the counter resets and the run may close the failure issue.
  status = 200;
  const e = env(server);
  await runScript(e);
  const out = await outputs(e.GITHUB_OUTPUT);
  assert.equal(out.feed_read, "true");
  assert.equal(out.extraction_failed, "false");
  const after = JSON.parse(await readFile(tracker, "utf8")).channels[CHANNEL];
  assert.equal(after.problem, 0);
  assert.equal("problemOn" in after, false);
});

test("a feed that answers with something else alerts sooner than one that cannot be fetched", async (t) => {
  const { env } = await setup(t);
  const server = await feedServer(() => ({
    body: "<html>consent page</html>",
  }));
  t.after(server.close);
  const first = env(server, { TODAY: "2027-01-01" });
  await runScript(first);
  assert.equal((await outputs(first.GITHUB_OUTPUT)).extraction_failed, "false");
  const second = env(server, { TODAY: "2027-01-02" });
  await runScript(second);
  assert.equal((await outputs(second.GITHUB_OUTPUT)).extraction_failed, "true");
  assert.match(await readFile(second.ERROR_FILE, "utf8"), /not an Atom feed/);
});

test("a feed of another channel is refused", async (t) => {
  const { env } = await setup(t);
  const other = FIXTURE.replace(
    /<yt:channelId>pIn7ox7j7bH_OFj7tYouOQ</,
    "<yt:channelId>xxxxxxxxxxxxxxxxxxxxxx<",
  );
  const server = await feedServer(() => ({ body: other }));
  t.after(server.close);
  const e = env(server, { DEFINITE_FAILURE_DAYS: "1" });
  await runScript(e);
  assert.match(await readFile(e.ERROR_FILE, "utf8"), /another channel/);
});

test("too many new videos at once stop the run without writing, and force_baseline accepts them", async (t) => {
  const { env, tracker } = await setup(t);
  const server = await feedServer(() => ({ body: FIXTURE }));
  t.after(server.close);
  await writeFile(
    tracker,
    JSON.stringify({
      lastSynced: null,
      channels: { [CHANNEL]: { name: "x", problem: 0, videos: [] } },
    }),
  );
  const before = await readFile(tracker, "utf8");
  let e = env(server, { MAX_NEW_VIDEOS: "3" });
  await runScript(e);
  let out = await outputs(e.GITHUB_OUTPUT);
  assert.equal(out.extraction_failed, "true");
  assert.equal(out.changes_found, "false");
  assert.equal(await readFile(tracker, "utf8"), before);
  assert.match(
    await readFile(e.ERROR_FILE, "utf8"),
    /6 new videos in one read/,
  );

  e = env(server, { MAX_NEW_VIDEOS: "3", FORCE_BASELINE: "1" });
  await runScript(e);
  out = await outputs(e.GITHUB_OUTPUT);
  assert.equal(out.extraction_failed, "false");
  assert.equal(out.changes_found, "false");
  assert.equal(
    JSON.parse(await readFile(tracker, "utf8")).channels[CHANNEL].videos.length,
    6,
  );
});

test("an old video made public again is recorded but not reported", async (t) => {
  const { env, tracker } = await setup(t);
  const server = await feedServer(() => ({ body: FIXTURE }));
  t.after(server.close);
  await runScript(env(server)); // baseline
  const state = JSON.parse(await readFile(tracker, "utf8"));
  // The cram was published 2026-11-30; pretend the tracker already knows a video from February 2027.
  state.channels[CHANNEL].videos = state.channels[CHANNEL].videos.filter(
    (v) => v.id !== "ukzA54oxToc",
  );
  state.channels[CHANNEL].videos.push({
    id: "zzzzzzzzzzz",
    title: "Later",
    published: "2027-02-01T00:00:00.000Z",
    kind: "other",
  });
  await writeFile(tracker, JSON.stringify(state));
  const e = env(server);
  await runScript(e);
  const out = await outputs(e.GITHUB_OUTPUT);
  assert.equal(out.changes_found, "false");
  assert.ok(
    JSON.parse(await readFile(tracker, "utf8")).channels[CHANNEL].videos.some(
      (v) => v.id === "ukzA54oxToc",
    ),
  );
});

test("a corrupt tracker stops the run with the failure issue and is not overwritten", async (t) => {
  const { env, tracker } = await setup(t);
  const server = await feedServer(() => ({ body: FIXTURE }));
  t.after(server.close);
  await writeFile(tracker, "{ not json");
  const e = env(server);
  await runScript(e);
  const out = await outputs(e.GITHUB_OUTPUT);
  assert.equal(out.extraction_failed, "true");
  assert.equal(out.baseline_updated, "false");
  assert.equal(await readFile(tracker, "utf8"), "{ not json");
});

test("a channel taken off the watch list leaves the tracker", async (t) => {
  const { env, tracker, watch } = await setup(t);
  const server = await feedServer(() => ({ body: FIXTURE }));
  t.after(server.close);
  await runScript(env(server)); // baseline
  const state = JSON.parse(await readFile(tracker, "utf8"));
  state.channels.UCxxxxxxxxxxxxxxxxxxxxxx = {
    name: "Gone",
    problem: 0,
    videos: [],
  };
  await writeFile(tracker, JSON.stringify(state));
  const e = env(server);
  await runScript(e);
  assert.equal((await outputs(e.GITHUB_OUTPUT)).baseline_updated, "true");
  assert.deepEqual(
    Object.keys(JSON.parse(await readFile(tracker, "utf8")).channels),
    [CHANNEL],
  );
  assert.ok(existsSync(watch));
});

test("the defaults point at the committed files and the real feed", () => {
  const cfg = config({});
  assert.equal(cfg.feedBaseUrl, "https://www.youtube.com/feeds/videos.xml");
  assert.match(
    cfg.watchFile.replace(/\\/g, "/"),
    /src\/data_files\/watched-channels\.json$/,
  );
  assert.match(
    cfg.trackerFile.replace(/\\/g, "/"),
    /src\/data_files\/channel-videos\.json$/,
  );
  assert.match(
    cfg.historyDir.replace(/\\/g, "/"),
    /src\/data_files\/study-guide-history$/,
  );
});

// --- The workflow -------------------------------------------------------------------------------------------------

test("the workflow runs every four hours, opens the issue before it commits the tracker, and commits only the tracker", () => {
  const source = readFileSync(
    join(root, ".github/workflows/channel-watch.yml"),
    "utf8",
  );
  assert.match(source, /- cron: "42 \*\/4 \* \* \*"/);
  assert.match(source, /run: node scripts\/channel-watch\.mjs/);
  assert.ok(
    source.indexOf("create-issue-from-file") < source.indexOf("git add"),
  );
  assert.match(source, /git add src\/data_files\/channel-videos\.json\n/);
  assert.match(source, /force_baseline/);
  assert.match(
    source,
    /FORCE_BASELINE: \$\{\{ inputs\.force_baseline && '1' \|\| '' \}\}/,
  );
});
