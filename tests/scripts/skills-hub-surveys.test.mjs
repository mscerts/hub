// The second source of the Skills Hub Watch (SOURCE=discussions): the blueprint
// surveys Microsoft posts on the Skills Hub Discussions board. The feed counter, the
// failsafes and the escaping are shared with the blog and tested in
// skills-hub-watch.test.mjs; here is what differs. Fully offline: the feed is a
// trimmed copy of the real one, with made-up questions of users, an example instead
// of the people to write to, and survey links that lead nowhere.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  SOURCES,
  SURVEY_FEED_URL,
  buildIssueTitle,
  buildProblemReport,
  buildReport,
  feedPosts,
  hubExamsNamed,
  isSurvey,
  loadConfig,
  loadHubContext,
  normalizeTracker,
  parseFeed,
  postKey,
  surveyKind,
  surveyName,
  surveyStatements,
} from "../../scripts/skills-hub-watch.mjs";
import {
  codeOf,
  jobsOf,
  readText,
  root,
  workflowDir,
} from "./helpers/workflows.mjs";

const FEED = readText(
  join(root, "tests/fixtures/skills-hub/feed-discussions.xml"),
);
const BOARD = SOURCES.discussions;
const FAILURE_TITLE = "Skills Hub Watch: Discussions board check failed";
const TODAY = "2026-12-23";

const allPosts = (xml = FEED) => feedPosts(parseFeed(xml)).posts;
const surveys = () => allPosts().filter(isSurvey);

/** A hub with a page for three of the four surveyed exams of the feed. */
const hub = (extra = {}) => ({
  pages: new Map([
    ["DP-1000", "azure"],
    ["AB-210", "aibusiness"],
    ["SC-100", "security"],
  ]),
  examNames: new Map([
    ["DP-1000", "Developing AI applications with PostgreSQL on Azure"],
    ["AB-210", "Accelerating Sales Pipelines with AI in Dynamics 365"],
    ["SC-100", "Microsoft Cybersecurity Architect"],
  ]),
  statuses: new Map([["DP-1000", "POTENTIAL"]]),
  learn: new Set(),
  vouchers: new Map(),
  betaWaiting: new Map(),
  notes: [],
  ...extra,
});

test("SOURCE picks the feed, the tracker and the files; the blog is the default, an unknown source is an error", () => {
  const cfg = loadConfig({ SOURCE: "discussions" });
  assert.equal(cfg.source, BOARD);
  assert.equal(
    cfg.feedUrl,
    "https://techcommunity.microsoft.com/t5/s/gxcuf89792/rss/board?board.id=skills-hub-discussions",
  );
  assert.equal(
    cfg.trackerFile,
    join(root, "src/data_files/skills-hub-surveys.json"),
  );
  assert.match(cfg.reportFile, /skills-hub-surveys-report\.md$/);
  assert.match(cfg.errorFile, /skills-hub-surveys-error\.md$/);

  for (const SOURCE of [undefined, "", "blog"]) {
    assert.equal(loadConfig({ SOURCE }).source, SOURCES.blog);
  }
  for (const SOURCE of ["survey", "constructor"]) {
    assert.throws(
      () => loadConfig({ SOURCE }),
      /^Error: SOURCE is "\w+", expected one of: blog, discussions$/,
    );
  }
  assert.deepEqual(Object.keys(SOURCES.blog), Object.keys(BOARD));
  for (const key of Object.keys(BOARD)) {
    assert.notDeepEqual(SOURCES.blog[key], BOARD[key], `${key} is not shared`);
  }
});

test("only Microsoft's surveys count: a post needs both words, in its title or its text", () => {
  assert.equal(allPosts().length, 7);
  assert.deepEqual(
    surveys().map((post) => post.key),
    ["tc:4584612", "tc:4581503", "tc:4576473", "tc:4568823"],
  );
  // One survey has "blueprint" but not "survey" in its title; a question of a user
  // can have one of the two words.
  assert.ok(surveys().some((post) => !/survey/i.test(post.title)));
  const rest = allPosts().filter((post) => !isSurvey(post));
  assert.ok(rest.some((post) => /blueprint/i.test(post.title)));
  assert.ok(rest.some((post) => /survey/i.test(post.title)));
});

test("a post of the board keeps its identity when its title, and so its address, is edited", () => {
  const board = "https://techcommunity.microsoft.com";
  for (const address of [
    `${board}/t5/skills-hub-discussions/old-title/m-p/4584612#M7979`,
    `${board}/t5/skills-hub-discussions/new-title/m-p/4584612#M7979`,
    `${board}/t5/skills-hub-discussions/new-title/td-p/4584612`,
    `${board}/discussions/skills-hub-discussions/new-title/4584612`,
  ]) {
    assert.equal(postKey(address), "tc:4584612", address);
  }
});

test("a survey says which exam it is about, whether that exam is new, and until when it is open", () => {
  assert.deepEqual(
    surveys().map((post) => [surveyName(post), surveyKind(post)]),
    [
      ["Developing AI applications with PostgreSQL on Azure", "considering"],
      ["Accelerating Sales Pipelines with AI in Dynamics 365", "updating"],
      ["Cybersecurity Architect", "updating"],
      [
        "Delivering intelligent customer service with AI in Dynamics 365",
        "updating",
      ],
    ],
  );
  assert.deepEqual(surveyStatements(surveys()[0]), [
    "Microsoft is considering a certification for Developing AI applications with PostgreSQL on Azure, and we need your input through our exam blueprinting survey.",
    "Please complete the online survey by January 12, 2027.",
  ]);
  for (const post of surveys()) {
    assert.equal(surveyStatements(post).length, 2, post.title);
  }

  const kind = (text) => surveyKind({ bodyBlocks: [text] });
  assert.equal(
    kind("Microsoft is considering a new exam for X."),
    "considering",
  );
  assert.equal(
    kind("Microsoft is considering updating the certification for X."),
    "updating",
    "an exam that exists, whatever the wording",
  );
  assert.equal(kind("We need your input."), "", "not guessed");
  // Only the end of a title is cut, and never the whole of it.
  for (const title of [
    "New blueprint survey: an exam for X",
    "Blueprint Survey Opportunity",
  ]) {
    assert.equal(surveyName({ title }), title);
  }
});

test("the hub page of a surveyed exam is found by its official name", async () => {
  const found = (name) => hubExamsNamed(name, hub()).map((exam) => exam.code);
  assert.deepEqual(found("Cybersecurity Architect"), ["SC-100"]);
  assert.deepEqual(
    found("accelerating sales pipelines, with AI in Dynamics 365"),
    ["AB-210"],
  );
  assert.deepEqual(found("Architect"), [], "a part of a name is no match");

  // The real hub: the name of every exam page is known, also the four-digit one of
  // an exam that Microsoft is only considering.
  const real = await loadHubContext(loadConfig({ SOURCE: "discussions" }));
  assert.ok(real.pages.size > 20, `${real.pages.size} exam pages`);
  assert.deepEqual([...real.examNames.keys()], [...real.pages.keys()]);
});

test("the issue says for each survey whether the exam is new, which hub page it has and what Microsoft wrote, and quotes nobody's address", () => {
  const report = buildReport(surveys(), hub(), BOARD);
  const section = (index) =>
    report.split(/^### (?=\d+\. |What to do)/m)[index].trim();
  assert.match(report, /^## Skills Hub Discussions: 4 new blueprint surveys$/m);
  assert.ok(report.includes(SURVEY_FEED_URL));

  assert.match(
    section(1),
    /^1\. \[Developing AI applications with PostgreSQL on Azure Blueprint Survey Opportunity\]\(https:\/\/techcommunity\.microsoft\.com\/t5\/skills-hub-discussions\//,
  );
  assert.match(section(1), /^- \*\*An exam Microsoft is considering\.\*\*/m);
  assert.match(
    section(1),
    /^- Hub page with this name: \[`DP-1000`\]\(https:\/\/msfthub\.com\/certs\/azure\/dp-1000\/\) \(POTENTIAL\)$/m,
  );
  assert.match(
    section(1),
    /^- Please complete the online survey by January 12, 2027\.$/m,
  );
  assert.match(section(3), /^- \*\*An exam that exists\.\*\*/m);
  assert.match(
    section(3),
    /^- Hub page with this name: \[`SC-100`\]\(https:\/\/msfthub\.com\/certs\/security\/sc-100\/\)$/m,
  );
  assert.match(section(4), /^- Hub page with this name: none \(/m);
  assert.doesNotMatch(report, /Example Person|person@|starttest/);

  assert.match(report, /- \[ \] .*Never submit a survey/);
  assert.match(
    report,
    /"Potential Exam Treatment" in `docs\/pages\/potential-and-at-risk-exams\.md`/,
  );
  assert.match(report, /`src\/data_files\/skills-hub-surveys\.json`/);
  assert.doesNotMatch(report, /skills-hub-posts/);
});

test("the checklist only advises on what the surveys are about; a survey that says neither gets both", () => {
  const advice = (post) => {
    const text = buildReport([post], hub(), BOARD);
    return [
      /An exam Microsoft is considering: decide/.test(text),
      /An exam Microsoft is updating: it exists/.test(text),
    ];
  };
  assert.deepEqual(advice(surveys()[0]), [true, false]);
  assert.deepEqual(advice(surveys()[1]), [false, true]);
  const unclear = { ...surveys()[0], bodyBlocks: ["A blueprint survey."] };
  assert.deepEqual(advice(unclear), [true, true]);
  assert.match(
    buildReport([unclear], hub(), BOARD),
    /The text does not say whether the exam is new or exists: read the post/,
  );
});

test("the text of a survey cannot ping, reference or leave its code block, and an exam code in it is listed", () => {
  const report = buildReport(
    [
      {
        ...surveys()[0],
        title: "Ping @someone about #12 <b>x</b> Blueprint Survey Opportunity",
        bodyBlocks: [
          "Microsoft is considering an exam for ``` breaking out.",
          "It may replace AB-210.",
        ],
      },
    ],
    hub(),
    BOARD,
  );
  assert.doesNotMatch(report, /@someone|#12|<b>/);
  assert.equal(report.match(/```/g).length, 2, "one code block");
  assert.match(report, /Hub page exists \(1\): \[`AB-210`\]/);
});

test("the issue title names the exams", () => {
  const [postgres, sales, security] = surveys();
  assert.equal(
    buildIssueTitle([postgres], BOARD),
    "Blueprint survey: Developing AI applications with PostgreSQL on Azure",
  );
  assert.equal(
    buildIssueTitle([sales, security], BOARD),
    "Blueprint surveys (2): Accelerating Sales Pipelines with AI in Dynamics 365; Cybersecurity Architect",
  );
});

test("the failure report sends the maintainer to the board's feed, constant and tracker", () => {
  const text = buildProblemReport(
    { kind: "gone", runs: 2, definite: 2, since: TODAY },
    "HTTP 404",
    loadConfig({ SOURCE: "discussions" }),
  );
  for (const needle of [
    "## The Skills Hub Discussions board feed cannot be read",
    SURVEY_FEED_URL,
    "https://aka.ms/MTC/RSS-Board-Footer?board.id=skills-hub-discussions",
    "`SURVEY_FEED_URL`",
    "`src/data_files/skills-hub-surveys.json`",
  ]) {
    assert.ok(text.includes(needle), needle);
  }
  assert.doesNotMatch(text, /blog|skills-hub-posts/);
});

// ---------------------------------------------------------------------------
// End to end: the script against a local fake of the feed
// ---------------------------------------------------------------------------
async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), "skills-hub-surveys-"));
  const state = { body: FEED, status: 200, paths: new Set() };
  const server = createServer((request, response) => {
    state.paths.add(request.url);
    response.statusCode = state.status;
    response.end(state.body);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(async () => {
    await new Promise((done) => server.close(done));
    await rm(dir, { recursive: true, force: true });
  });
  const file = (name) => join(dir, name);
  await mkdir(join(dir, "docs/azure"), { recursive: true });
  await writeFile(
    file("docs/azure/DP-1000.mdx"),
    '---\nexamName: "Developing AI applications with PostgreSQL on Azure"\n---\n',
  );
  await writeFile(
    file("exam-status.mjs"),
    'export const examStatuses = { azure: { "DP-1000": { text: "POTENTIAL" } } };\n',
  );
  await writeFile(file("exams.json"), '{ "exams": [] }');

  const read = async (name) =>
    existsSync(file(name)) ? await readFile(file(name), "utf8") : null;
  const run = async (extra = {}) => {
    for (const name of ["report.md", "error.md", "output", "summary.md"]) {
      await rm(file(name), { force: true });
    }
    const child = spawn(
      process.execPath,
      [join(root, "scripts/skills-hub-watch.mjs")],
      {
        env: {
          ...process.env,
          SOURCE: "discussions",
          FEED_URL: `http://127.0.0.1:${server.address().port}/feed`,
          POST_ORIGIN: `http://127.0.0.1:${server.address().port}`,
          TRACKER_FILE: file("tracker.json"),
          DOCS_DIR: file("docs"),
          EXAM_STATUS_FILE: file("exam-status.mjs"),
          LEARN_TRACKER_FILE: file("exams.json"),
          BETA_EXAMS_FILE: file("exams.json"),
          REPORT_FILE: file("report.md"),
          ERROR_FILE: file("error.md"),
          GITHUB_OUTPUT: file("output"),
          GITHUB_STEP_SUMMARY: file("summary.md"),
          FORCE_BASELINE: "",
          FETCH_ATTEMPTS: "1",
          // every bad run counts, however soon after the last one
          FAILURE_COUNT_HOURS: "0",
          TODAY,
          ...extra,
        },
        stdio: "ignore",
      },
    );
    const code = await new Promise((done) => child.on("close", done));
    return {
      code,
      output: Object.fromEntries(
        (await read("output"))
          .trim()
          .split("\n")
          .map((line) => line.split(/=(.*)/s).slice(0, 2)),
      ),
      tracker: await read("tracker.json"),
      report: await read("report.md"),
      error: await read("error.md"),
      summary: await read("summary.md"),
    };
  };
  /** Takes surveys out of the tracker, so that the next run finds them new. */
  const forget = async (...ids) => {
    const tracker = JSON.parse(await read("tracker.json"));
    tracker.posts = tracker.posts.filter(
      (post) => !ids.some((id) => post.id.includes(id)),
    );
    await writeFile(file("tracker.json"), JSON.stringify(tracker));
  };
  return { state, run, forget };
}

test("end to end: a silent baseline of the surveys only, nothing for a question of a user, one issue for a new survey", async (t) => {
  const { state, run, forget } = await setup(t);
  const first = await run();
  assert.equal(first.code, 0);
  assert.equal(first.output.changes_found, "false");
  assert.equal(first.output.baseline_updated, "true");
  assert.equal(first.report, null);
  assert.match(first.summary, /\| Items read \| 7 \(7 usable\) \|/);
  assert.match(first.summary, /\| Blueprint surveys among them \| 4 \|/);
  const { posts } = normalizeTracker(JSON.parse(first.tracker));
  assert.equal(posts.length, 4);
  assert.ok(posts.every((post) => post.matched));

  // A new question of a user, and a survey whose title was edited: no change.
  state.body = FEED.replace(
    "    <item>",
    "    <item>\n      <title>A new question about an exam</title>\n      <guid>https://techcommunity.microsoft.com/t5/skills-hub-discussions/a/m-p/4590000#M8000</guid>\n      <pubDate>Wed, 23 Dec 2026 08:00:00 GMT</pubDate>\n    </item>\n    <item>",
  ).replaceAll("cybersecurity-architect-blueprint-opportunity", "new-title");
  const quiet = await run();
  assert.equal(quiet.output.feed_read, "true");
  assert.equal(quiet.output.baseline_updated, "false");
  assert.equal(quiet.tracker, first.tracker, "byte for byte");

  await forget("4584612");
  const news = await run();
  assert.equal(news.code, 0);
  assert.equal(news.output.changes_found, "true");
  assert.equal(news.output.posts_relevant, "1");
  assert.equal(
    news.output.issue_title,
    "Blueprint survey: Developing AI applications with PostgreSQL on Azure",
  );
  assert.match(news.report, /\[`DP-1000`\]\(.*\) \(POTENTIAL\)/);
  assert.equal(JSON.parse(news.tracker).posts.length, 4);
  assert.equal((await run()).output.changes_found, "false", "reported once");
  assert.ok(
    [...state.paths].every((path) => /^\/feed\?t=\d{10}$/.test(path)),
    "no page of a survey is read",
  );
});

test("end to end: an unreadable feed and a flood of surveys are reported for the board, not for the blog", async (t) => {
  const { state, run, forget } = await setup(t);
  await run();
  state.body = "<html>";
  assert.equal((await run()).output.extraction_failed, "false");
  const alert = await run();
  assert.equal(alert.output.extraction_failed, "true");
  assert.equal(alert.output.feed_problem, "true");
  assert.match(alert.error, /The Skills Hub Discussions board feed/);
  assert.equal(JSON.parse(alert.tracker).posts.length, 4, "nothing is lost");

  state.body = FEED;
  assert.equal((await run()).output.feed_read, "true");
  await forget("4584612", "4581503");
  const flood = await run({ MAX_NEW_POSTS: "1" });
  assert.equal(flood.code, 1);
  assert.match(
    flood.error,
    /^## Skills Hub Watch \(Discussions board\) failed/,
  );
  assert.match(flood.error, /2 of the 4 posts in the feed are new at once/);
  assert.match(flood.error, /with force_baseline_surveys ticked/);
  const forced = await run({ MAX_NEW_POSTS: "1", FORCE_BASELINE: "1" });
  assert.equal(forced.output.changes_found, "false");
  assert.equal(JSON.parse(forced.tracker).posts.length, 4);
});

// ---------------------------------------------------------------------------
// The tracker, the workflow and the runbook
// ---------------------------------------------------------------------------
test("the committed tracker holds the surveys of the baseline, so the next one is reported", () => {
  const { posts } = normalizeTracker(
    JSON.parse(readText(join(root, BOARD.tracker))),
  );
  assert.ok(posts.length >= 5, `${posts.length} surveys`);
  assert.ok(posts.every((post) => post.matched));
});

test("the surveys have a job of their own with the steps and conditions of the blog's job, also after a failed one", () => {
  const workflow = readText(join(workflowDir, "skills-hub-watch.yml"));
  const jobs = jobsOf(codeOf(workflow));
  assert.deepEqual(
    jobs.map((job) => job.id),
    ["check", "surveys"],
  );
  const [blog, board] = jobs;
  assert.match(board.text, /^ {4}needs: check$/m);
  assert.match(board.text, /^ {4}if: \$\{\{ !cancelled\(\) \}\}$/m);
  // The News page has the posts of the blog and not the surveys: only the blog's job starts its update.
  const { actions, ...permissions } = blog.permissions;
  assert.equal(actions, "write");
  assert.deepEqual(board.permissions, permissions);
  assert.equal(board.timeoutMinutes, blog.timeoutMinutes);
  const shape = (job) =>
    job.steps
      .filter((step) => step.name !== "Start the update of the News page")
      .map((step) => [
        step.id,
        step.condition,
        step.uses?.ref,
        step.continueOnError,
      ]);
  assert.deepEqual(shape(board), shape(blog));

  assert.equal(blog.env.SOURCE, undefined);
  assert.equal(board.env.SOURCE, "discussions");
  for (const [job, source] of [
    [blog, SOURCES.blog],
    [board, BOARD],
  ]) {
    const report = `/tmp/${source.fileName}-report.md`;
    const error = `/tmp/${source.fileName}-error.md`;
    assert.equal(job.env.REPORT_FILE, report);
    assert.equal(job.env.ERROR_FILE, error);
    assert.ok(job.text.includes(`content-filepath: ${report}\n`));
    assert.ok(job.text.includes(`--file ${error} `));
    assert.ok(job.text.includes(`git add ${source.tracker}\n`));
    assert.ok(
      job.text.includes(
        `FORCE_BASELINE: \${{ inputs.${source.forceInput} && '1' || '' }}`,
      ),
    );
    assert.match(workflow, new RegExp(`^ {6}${source.forceInput}:$`, "m"));
  }
  assert.equal(board.text.split(`--title "${FAILURE_TITLE}"`).length, 3);
  assert.ok(!blog.text.includes(FAILURE_TITLE));
});

test("the runbook documents the board's feed, filter, tracker, input and issues", () => {
  const runbook = readText(join(root, "docs/monitors/skills-hub-watch.md"));
  for (const needle of [
    "SOURCE=discussions",
    SURVEY_FEED_URL,
    BOARD.rssLink,
    "`SURVEY_WORDS`",
    BOARD.tracker,
    BOARD.forceInput,
    FAILURE_TITLE,
    `${BOARD.issueTitle[0]}: <exam name>`,
    "never submit a survey",
  ]) {
    assert.ok(runbook.includes(needle), `the runbook mentions ${needle}`);
  }
});
