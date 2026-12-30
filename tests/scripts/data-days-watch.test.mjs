// Data Days Watch: the pure parts (feed, relevance, text for an issue, the
// comparison with the tracker), the real script in a child process against a
// local fake of aka.ms and the community feed, and the facts about the real
// repository (the tracker, the workflow, the short links the voucher page uses).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { after } from "node:test";
import { monitorRunner } from "../fixtures/legacy-monitors/harness.mjs";
import {
  LINKS,
  buildReport,
  evaluate,
  normalizeTarget,
  parseFeed,
  plain,
  relevance,
  settings,
} from "../../scripts/data-days-watch.mjs";
import { readText, stepsOf } from "./helpers/workflows.mjs";

const root = resolve(import.meta.dirname, "../..");
const script = join(root, "scripts", "data-days-watch.mjs");

const scratch = [];
after(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
});
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "data-days-"));
  scratch.push(dir);
  return dir;
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const FORUM = "https://community.fabric.microsoft.com";
const targets = (suffix = "") =>
  Object.fromEntries(
    LINKS.map((link, index) => [
      link.path,
      `${FORUM}/blog/community_blog/page-${index}${suffix}`,
    ]),
  );
const reads = (overrides = {}, suffix = "") => ({
  ...Object.fromEntries(
    Object.entries(targets(suffix)).map(([path, target]) => [path, { target }]),
  ),
  ...overrides,
});
const config = (extra = {}) => ({
  ...settings({ TODAY: "2026-12-05" }),
  ...extra,
});
const post = (id, title, text = "", pubDate = "2026-12-01T10:00:00.000Z") => ({
  id: String(id),
  title,
  link: `${FORUM}/t5/Blog/x/ba-p/${id}`,
  pubDate,
  text,
});
const feedOf = (...posts) => ({ posts });

/** The tracker a baseline run writes for `reads()` and the given feed. */
const baselineTracker = (suffix = "", feed = feedOf()) =>
  evaluate({
    tracker: null,
    reads: reads({}, suffix),
    feed,
    config: config(),
  }).tracker;

// ---------------------------------------------------------------------------
// Pure parts
// ---------------------------------------------------------------------------

test("the feed is read: items, ids from the post address, entities, tags", () => {
  const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Blog</title>
    <item><title>Data Days &amp; vouchers</title>
      <link>${FORUM}/t5/Blog/x/ba-p/5400001</link>
      <description>&lt;P&gt;Get a &lt;b&gt;voucher&lt;/b&gt; &amp;amp; learn.&lt;/P&gt;</description>
      <pubDate>Tue, 03 Nov 2026 21:50:00 GMT</pubDate></item>
    <item><title>No date</title><link>${FORUM}/x/ba-p/1</link></item>
  </channel></rss>`;
  const posts = parseFeed(xml);
  assert.equal(posts.length, 1, "an item without a date is skipped");
  assert.equal(posts[0].id, "5400001");
  assert.equal(posts[0].title, "Data Days & vouchers");
  assert.equal(posts[0].text, "Get a voucher & learn.");
  assert.equal(posts[0].pubDate, "2026-11-03T21:50:00.000Z");
  assert.equal(parseFeed("<html>blocked</html>"), null);
});

test("a post is relevant for a voucher, or a Data Days post about certification or the schedule", () => {
  assert.equal(
    relevance(post(1, "Free exam vouchers")),
    "voucher in the title",
  );
  assert.equal(
    relevance(post(2, "Something", "claim your voucher here")),
    "voucher in the post",
  );
  assert.match(
    relevance(post(3, "Data Days | Get Certified")),
    /certification or the schedule/,
  );
  assert.match(
    relevance(post(4, "Data Days: Full Schedule (Spring 2027)")),
    /certification or the schedule/,
  );
  assert.equal(relevance(post(5, "Data Days | Create", "build apps")), null);
  assert.equal(relevance(post(6, "Prepare for Exam DP-600", "study")), null);
});

test("text of a page or a feed is harmless in an issue", () => {
  const text = plain("<img src=x> @octocat see #123 `rm` [a](b) | c", 200);
  assert.ok(!/[<>`[\]|]/.test(text), text);
  assert.ok(!/@octocat|#123/.test(text), "mentions and references are defused");
  assert.equal(plain("x".repeat(500), 50).length, 50);
});

test("a short link target is compared without tracking, fragment, trailing slash or an empty query", () => {
  assert.equal(
    normalizeTarget(
      "https://Learn.Microsoft.com/collections/abc/?WT.mc_id=1#top",
      "https://aka.ms/x",
    ),
    "https://learn.microsoft.com/collections/abc",
  );
  assert.equal(
    normalizeTarget("/c/page?campaignID=abc&utm_source=x", FORUM),
    `${FORUM}/c/page?campaignID=abc`,
  );
});

test("the first run records everything and reports nothing", () => {
  const result = evaluate({
    tracker: null,
    reads: reads(),
    feed: feedOf(post(1, "Free vouchers")),
    config: config(),
  });
  assert.equal(result.baseline, true);
  assert.equal(result.changed, true);
  assert.deepEqual([result.moved, result.gone, result.posts], [[], [], []]);
  assert.equal(Object.keys(result.tracker.links).length, LINKS.length);
  assert.equal(result.tracker.posts.length, 1);
  assert.equal(result.tracker.lastSynced, "2026-12-05");
  assert.equal(buildReport(result, { line: "", live: true }), null);
});

test("a quiet run changes nothing", () => {
  const tracker = baselineTracker("", feedOf(post(1, "Hello")));
  const result = evaluate({
    tracker,
    reads: reads(),
    feed: feedOf(post(1, "Hello")),
    config: config({ today: "2026-12-06" }),
  });
  assert.equal(result.changed, false);
  assert.deepEqual(result.tracker, tracker, "lastSynced does not move");
});

test("a short link that leads somewhere else is reported once and recorded", () => {
  const tracker = baselineTracker();
  const moved = reads({
    "dd/schedule": { target: `${FORUM}/blog/community_blog/spring-2027` },
  });
  const first = evaluate({
    tracker,
    reads: moved,
    feed: feedOf(),
    config: config(),
  });
  assert.equal(first.moved.length, 1);
  assert.equal(first.moved[0].link.path, "dd/schedule");
  assert.equal(
    first.tracker.links["dd/schedule"].target,
    `${FORUM}/blog/community_blog/spring-2027`,
  );
  assert.equal(first.tracker.links["dd/schedule"].changedOn, "2026-12-05");
  const again = evaluate({
    tracker: first.tracker,
    reads: moved,
    feed: feedOf(),
    config: config(),
  });
  assert.deepEqual(again.moved, []);
  assert.equal(again.changed, false);
});

test("a short link that cannot be read is no evidence", () => {
  const tracker = baselineTracker();
  const result = evaluate({
    tracker,
    reads: reads({ "dd/cert": { unknown: "HTTP 503" } }),
    feed: feedOf(),
    config: config(),
  });
  assert.equal(result.changed, false);
  assert.deepEqual([result.moved, result.gone, result.problems], [[], [], []]);
});

test("a short link that stopped redirecting is reported on the second run in a row only, and forgiven when it comes back", () => {
  const tracker = baselineTracker();
  const away = reads({ "dd/cert50": { gone: "HTTP 404 without a redirect" } });
  const first = evaluate({
    tracker,
    reads: away,
    feed: feedOf(),
    config: config(),
  });
  assert.deepEqual(first.gone, []);
  assert.equal(first.tracker.links["dd/cert50"].goneRuns, 1);
  const second = evaluate({
    tracker: first.tracker,
    reads: away,
    feed: feedOf(),
    config: config(),
  });
  assert.equal(second.gone.length, 1);
  const third = evaluate({
    tracker: second.tracker,
    reads: away,
    feed: feedOf(),
    config: config(),
  });
  assert.deepEqual(third.gone, [], "reported once");
  // it comes back at the address it had: nothing to report, the counters go
  const back = evaluate({
    tracker: third.tracker,
    reads: reads(),
    feed: feedOf(),
    config: config(),
  });
  assert.deepEqual([back.moved, back.gone], [[], []]);
  assert.equal("goneRuns" in back.tracker.links["dd/cert50"], false);
  assert.equal("goneReported" in back.tracker.links["dd/cert50"], false);
  // and a short link that was never seen is not recorded as gone
  const blank = evaluate({
    tracker: { ...tracker, links: {} },
    reads: reads({ "dd/cert": { gone: "HTTP 404 without a redirect" } }),
    feed: feedOf(),
    config: config(),
  });
  assert.equal("dd/cert" in blank.tracker.links, false);
});

test("a link added to the watch list later is recorded without a report", () => {
  const tracker = baselineTracker();
  delete tracker.links["dd/modules"];
  const result = evaluate({
    tracker,
    reads: reads(),
    feed: feedOf(),
    config: config(),
  });
  assert.deepEqual(result.moved, []);
  assert.ok(result.tracker.links["dd/modules"]);
  assert.equal(result.changed, true);
});

test("when no short link can be read for several days in a row it is a problem, one good read clears it", () => {
  const dead = Object.fromEntries(
    LINKS.map((link) => [link.path, { unknown: "ECONNRESET" }]),
  );
  let tracker = baselineTracker();
  // six runs a day, and a day counts once
  for (let day = 1; day <= 4; day++) {
    for (let run = 1; run <= 6; run++) {
      const result = evaluate({
        tracker,
        reads: dead,
        feed: feedOf(),
        config: config({ today: `2027-01-0${day}` }),
      });
      tracker = result.tracker;
      const name = `day ${day}, run ${run}`;
      assert.equal(result.problems.length, day >= 3 ? 1 : 0, name);
      assert.equal(result.changed, day <= 3 && run === 1, name);
    }
  }
  assert.equal(tracker.shortLinkProblem, 3);
  const healthy = evaluate({
    tracker,
    reads: reads(),
    feed: feedOf(),
    config: config(),
  });
  assert.equal("shortLinkProblem" in healthy.tracker, false);
  assert.equal("shortLinkProblemOn" in healthy.tracker, false);
  assert.deepEqual(healthy.problems, []);
});

test("new relevant posts are reported, others only recorded, old ones ignored", () => {
  const tracker = baselineTracker("", feedOf(post(1, "Old news")));
  const result = evaluate({
    tracker,
    reads: reads(),
    feed: feedOf(
      post(1, "Old news"),
      post(2, "Data Days | Get Certified"),
      post(3, "Data Days | Create", "apps"),
      post(
        4,
        "A stale snapshot post about vouchers",
        "",
        "2026-01-01T00:00:00.000Z",
      ),
    ),
    config: config(),
  });
  assert.deepEqual(
    result.posts.map((p) => p.id),
    ["2"],
  );
  assert.deepEqual(
    result.tracker.posts.map((p) => p.id).sort(),
    ["1", "2", "3"],
    "the stale post is neither reported nor recorded",
  );
});

test("an unreadable feed is a problem only after several days in a row, and the short links are still compared", () => {
  let tracker = baselineTracker();
  const bad = { error: "HTTP 403" };
  for (let run = 1; run <= 10; run++) {
    // two runs a day, and a day counts once
    const day = Math.ceil(run / 2);
    const result = evaluate({
      tracker,
      reads: reads({
        "dd/schedule": { target: `${FORUM}/blog/community_blog/spring-2027` },
      }),
      feed: bad,
      config: config({ today: `2027-01-0${day}` }),
    });
    tracker = result.tracker;
    assert.equal(result.problems.length, day === 5 ? 1 : 0, `run ${run}`);
    assert.equal(result.changed, run % 2 === 1, `run ${run}`);
    assert.equal(result.moved.length, run === 1 ? 1 : 0);
  }
  const healthy = evaluate({
    tracker,
    reads: reads({
      "dd/schedule": { target: `${FORUM}/blog/community_blog/spring-2027` },
    }),
    feed: feedOf(post(1, "Hello")),
    config: config(),
  });
  assert.deepEqual(healthy.tracker.feed, { problem: 0 });
  // a feed that is switched off is not a problem
  const off = evaluate({
    tracker,
    reads: reads(),
    feed: null,
    config: config(),
  });
  assert.equal(off.problems.length, 0);
});

test("force baseline records what changed without a report", () => {
  const tracker = baselineTracker();
  const result = evaluate({
    tracker,
    reads: reads({}, "-new"),
    feed: feedOf(post(2, "Data Days | Get Certified")),
    config: config({ forceBaseline: true }),
  });
  assert.equal(result.baseline, true);
  assert.deepEqual([result.moved, result.posts], [[], []]);
  assert.equal(
    result.tracker.links["dd/cert"].target,
    `${FORUM}/blog/community_blog/page-0-new`,
  );
});

test("the report says what moved, what to do for a paused page and for a live one, and links only known hosts", () => {
  const tracker = baselineTracker();
  const result = evaluate({
    tracker,
    reads: reads({
      "dd/schedule": { target: `${FORUM}/blog/community_blog/spring-2027` },
      "dd/modules": { target: "https://evil.example/collections/x" },
    }),
    feed: feedOf(
      post(9, "Data Days | Get Certified", "Vouchers: @everyone #5"),
    ),
    config: config(),
  });
  const paused = buildReport(result, { line: "paused line", live: false });
  assert.match(
    paused.title,
    /^Data Days: short links moved \(schedule, modules\), 1 new post$/,
  );
  assert.match(paused.body, /A \*\*round link\*\* moved/);
  assert.match(paused.body, /paused line/);
  assert.match(paused.body, /Bring the page back/);
  assert.match(
    paused.body,
    /\[community\.fabric\.microsoft\.com\/blog\/community_blog\/spring-2027\]\(/,
  );
  assert.ok(
    !/\]\(https:\/\/evil\.example/.test(paused.body),
    "an unknown host is not linked",
  );
  assert.ok(
    !/@everyone|#5\b/.test(paused.body),
    "mentions and references are defused",
  );
  const live = buildReport(result, { line: "live line", live: true });
  assert.match(live.body, /Open each moved link/);
  assert.doesNotMatch(live.body, /Bring the page back/);
  // only the form moved: not a round
  const form = evaluate({
    tracker,
    reads: reads({
      "dd/cert100": { target: `${FORUM}/c/campaign-form/page?campaignID=new` },
    }),
    feed: feedOf(),
    config: config(),
  });
  assert.doesNotMatch(
    buildReport(form, { line: "", live: true }).body,
    /round link/,
  );
});

// ---------------------------------------------------------------------------
// The script against a fake aka.ms and a fake feed
// ---------------------------------------------------------------------------

async function startFake() {
  const routes = new Map();
  const hits = [];
  const server = createServer((request, response) => {
    hits.push(request.url);
    const route = routes.get(request.url.split("?board")[0]);
    if (!route) {
      response.statusCode = 404;
      return response.end("not found");
    }
    response.statusCode = route.status ?? 200;
    for (const [key, value] of Object.entries(route.headers ?? {}))
      response.setHeader(key, value);
    response.end(route.body ?? "");
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    hits,
    route: (path, route) => routes.set(path, route),
    redirect: (path, to) =>
      routes.set(path, { status: 301, headers: { location: to } }),
    close: () => new Promise((done) => server.close(done)),
  };
}

const rss = (...items) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>x</title>${items
    .map(
      ({ id, title, text = "" }) =>
        `<item><title>${title}</title><link>${FORUM}/t5/B/x/ba-p/${id}</link><description>${text}</description><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate></item>`,
    )
    .join("")}</channel></rss>`;

async function setup(t) {
  const fake = await startFake();
  t.after(() => fake.close());
  for (const link of LINKS)
    fake.redirect(
      `/${link.path}`,
      `${FORUM}/page/${link.path.replace(/\W/g, "-")}`,
    );
  fake.route("/feed", {
    headers: { "content-type": "text/xml" },
    body: rss(
      { id: 1, title: "One" },
      { id: 2, title: "Two" },
      { id: 3, title: "Three" },
    ),
  });
  const dir = tempDir();
  const tracker = join(dir, "tracker.json");
  const page = join(dir, "datadays.mdx");
  writeFileSync(
    page,
    '---\ntitle: T\nvoucherCategory: "100%"\nvoucherEnds: 2026-12-10\n---\n',
  );
  const runner = monitorRunner({
    script,
    dir,
    env: {
      AKA_ORIGIN: fake.origin,
      FEED_URL: `${fake.origin}/feed`,
      TRACKER_FILE: tracker,
      PAGE_FILE: page,
      TODAY: "2026-12-05",
      FETCH_ATTEMPTS: "1",
      RETRY_BASE_MS: "1",
      FETCH_DELAY_MS: "0",
    },
  });
  return { fake, tracker, page, run: runner.run };
}

test("the script records a silent baseline, then a quiet run writes nothing", async (t) => {
  const { tracker, run } = await setup(t);
  const first = await run();
  assert.equal(first.code, 0, first.stderr);
  assert.equal(first.outputs.baseline_updated, "true");
  assert.equal(first.outputs.changes_found, "false");
  assert.equal(first.report, null);
  const written = JSON.parse(readFileSync(tracker, "utf8"));
  assert.equal(Object.keys(written.links).length, LINKS.length);
  assert.equal(written.posts.length, 3);
  const before = readFileSync(tracker, "utf8");
  const second = await run({ TODAY: "2026-12-06" });
  assert.equal(second.outputs.baseline_updated, "false");
  assert.equal(second.outputs.changes_found, "false");
  assert.equal(readFileSync(tracker, "utf8"), before);
});

test("the script reports a moved round link and a new voucher post in one issue, with the state of the page", async (t) => {
  const { fake, run } = await setup(t);
  await run();
  fake.redirect(
    "/dd/schedule",
    `${FORUM}/blog/community_blog/data-days--full-schedule-spring-2027/9`,
  );
  fake.route("/feed", {
    headers: { "content-type": "text/xml" },
    body: rss(
      { id: 1, title: "One" },
      { id: 2, title: "Two" },
      { id: 3, title: "Three" },
      { id: 4, title: "Exam vouchers are back", text: "Request a voucher" },
    ),
  });
  const result = await run({ TODAY: "2026-12-06" });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.outputs.changes_found, "true");
  assert.equal(result.outputs.baseline_updated, "true");
  assert.equal(
    result.outputs.issue_title,
    "Data Days: short link moved (schedule), 1 new post",
  );
  assert.match(result.report, /A \*\*round link\*\* moved/);
  assert.match(result.report, /is live \(the offer ends 2026-12-10\)/);
  assert.match(result.report, /Exam vouchers are back/);
});

test("the script: a feed that answers 403 and short links that cannot be read are counted, not reported", async (t) => {
  const { fake, tracker, run } = await setup(t);
  await run();
  fake.route("/feed", { status: 403, body: "blocked" });
  fake.route("/dd/cert", { status: 503 });
  const result = await run({ TODAY: "2026-12-06" });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.outputs.extraction_failed, "false");
  assert.equal(result.outputs.changes_found, "false");
  assert.equal(JSON.parse(readFileSync(tracker, "utf8")).feed.problem, 1);
});

test("the script says so and fails on a corrupt tracker", async (t) => {
  const { tracker, run } = await setup(t);
  writeFileSync(tracker, "{ not json");
  const result = await run();
  assert.equal(result.code, 1);
  assert.equal(result.outputs.extraction_failed, "true");
  assert.match(result.error, /cannot read its tracker/);
});

test("FEED_URL=off leaves the feed out", async (t) => {
  const { fake, run } = await setup(t);
  const result = await run({ FEED_URL: "off" });
  assert.equal(result.code, 0, result.stderr);
  assert.ok(!fake.hits.includes("/feed"));
  assert.match(result.stdout, /feed: off/);
});

// ---------------------------------------------------------------------------
// The real repository
// ---------------------------------------------------------------------------

test("the committed tracker covers every watched short link", () => {
  const tracker = JSON.parse(
    readFileSync(join(root, "src/data_files/data-days-watch.json"), "utf8"),
  );
  for (const link of LINKS) {
    assert.ok(tracker.links[link.path]?.target, `${link.path} is tracked`);
  }
  assert.ok(Array.isArray(tracker.posts));
});

test("every aka.ms short link of the Data Days page is watched", () => {
  const page = readFileSync(
    join(root, "src/content/docs/vouchers/datadays.mdx"),
    "utf8",
  );
  const used = new Set(
    [...page.matchAll(/https:\/\/aka\.ms\/((?:dd|FBC)[\w/-]*)/g)]
      .map((match) => match[1])
      // the page links sessions through aka.ms/DataDays... short links of single sessions: not part of a round's pages
      .filter((path) => /^(dd\/|FBC-)/.test(path)),
  );
  const watched = new Set(LINKS.map((link) => link.path));
  for (const path of used) {
    assert.ok(
      watched.has(path),
      `the page links aka.ms/${path}, which scripts/data-days-watch.mjs does not watch: add it to LINKS (and to the tracker with a run) or stop linking it`,
    );
  }
});

test("the workflow runs every four hours, pauses before it checks, opens the issue before it commits, and fails the run only after the commit", () => {
  const source = readText(join(root, ".github/workflows/data-days-watch.yml"));
  assert.match(source, /- cron: "32 \*\/4 \* \* \*"/);
  assert.match(source, /cancel-in-progress: false/);
  const steps = stepsOf(source.slice(source.indexOf("  check:")));
  const at = (pattern) => steps.findIndex((step) => pattern.test(step.name));
  const pause = at(/^Pause the Data Days page/);
  const check = at(/^Check the Data Days short links/);
  const issue = at(/^Create issue if Data Days changed/);
  const commit = at(/^Commit the Data Days tracker/);
  const fail = at(/^Fail the run while something needs attention/);
  const raise = at(/^Create issue if the Data Days check failed/);
  assert.ok(pause >= 0 && pause < check, "the pause comes first");
  assert.ok(
    check < issue && issue < commit,
    "the issue comes before the commit",
  );
  assert.ok(commit < fail && fail < raise, "the run fails after the commit");
  assert.equal(
    steps[issue].condition,
    "steps.check.outputs.changes_found == 'true'",
  );
  assert.match(steps[commit].condition, /baseline_updated == 'true'/);
  assert.match(
    steps[commit].condition,
    /steps\.pause\.outputs\.paused == 'true'/,
  );
  assert.doesNotMatch(
    steps[commit].condition,
    /always\(\)|failure\(\)|!cancelled\(\)/,
  );
  assert.match(
    steps[commit].run,
    /git add src\/data_files\/data-days-watch\.json src\/content\/docs\/vouchers\/datadays\.mdx/,
  );
});
