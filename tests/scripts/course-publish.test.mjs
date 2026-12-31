import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { courseCard } from "../../scripts/course-cards.mjs";
import { main as publishMain } from "../../scripts/course-publish.mjs";
import { auditBuiltCourse } from "../../scripts/lib/course-build.mjs";
import { emptyDecisions } from "../../scripts/lib/course-gates.mjs";
import { fingerprintOfSnapshot } from "../../scripts/lib/course-scope.mjs";
import {
  REQUIRED_CACHE_FILES,
  checkLearnsyncCaches,
  main as syncMain,
} from "../../scripts/learnsync-sync.mjs";
import { exampleCourse, readGuideFixture } from "./helpers/example-course.mjs";

const temps = [];
after(() =>
  temps.forEach((dir) => rmSync(dir, { recursive: true, force: true })),
);

const capture = () => {
  const out = [];
  const err = [];
  return {
    out,
    err,
    log: (m) => out.push(String(m)),
    error: (m) => err.push(String(m)),
  };
};

const verdicts =
  (bad = {}) =>
  async (paths) =>
    new Map(paths.map((p) => [p, bad[p] ?? { path: p, verdict: "valid" }]));

function makeWorld() {
  const root = mkdtempSync(join(tmpdir(), "course-publish-"));
  temps.push(root);
  mkdirSync(join(root, "src", "data_files", "courses"), { recursive: true });
  mkdirSync(join(root, "src", "content", "docs", "courses"), {
    recursive: true,
  });
  mkdirSync(join(root, "src", "content", "docs", "github"), {
    recursive: true,
  });
  const g = readGuideFixture("GH-900");
  writeFileSync(
    join(root, "src", "data_files", "learn-exams.json"),
    JSON.stringify({
      studyGuides: [
        { code: g.code, name: g.name, hash: g.hash, lines: g.lines },
      ],
    }),
  );
  writeFileSync(
    join(root, "src", "content", "docs", "github", "GH-900.mdx"),
    [
      "---",
      'title: "GH-900 Study Materials"',
      'description: "GH-900 study guide resources"',
      "---",
      "<Tabs>",
      '  <TabItem label="Text">',
      "    <CardGrid>",
      '      <LinkCard title="Microsoft Learn" href="https://learn.microsoft.com/training/courses/gh-900t00?WT.mc_id=studentamb_165290" target="_blank"/>',
      "    </CardGrid>",
      "  </TabItem>",
      "</Tabs>",
      "",
    ].join("\n"),
  );
  return root;
}

/** The skills that no page covers: the ones without a page, and the ones with supporting pages only. */
const uncoveredTasks = (course) => {
  const { bareTasks, looseTasks } = auditBuiltCourse(course);
  return [...bareTasks, ...looseTasks];
};

test("learnsync-sync: checks all 6 cache files and clones or fast-forwards cleanly", async () => {
  const dir = mkdtempSync(join(tmpdir(), "learnsync-check-"));
  temps.push(dir);

  const initial = checkLearnsyncCaches(dir);
  assert.equal(initial.ok, false);
  assert.equal(initial.missing.length, REQUIRED_CACHE_FILES.length);

  const gitCalls = [];
  const runGit = (args) => {
    gitCalls.push(args);
    for (const rel of REQUIRED_CACHE_FILES) {
      const full = join(dir, rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, "{}");
    }
    mkdirSync(join(dir, ".git"), { recursive: true });
  };

  // Clone path (when .git does not exist yet)
  const cap1 = capture();
  const code1 = await syncMain(["--dir", dir], {
    ...cap1,
    runGit,
    env: {},
  });
  assert.equal(code1, 0);
  assert.equal(gitCalls[0][0], "clone");

  // Pull path (when .git already exists)
  const cap2 = capture();
  const code2 = await syncMain(["--dir", dir], {
    ...cap2,
    runGit,
    env: {},
  });
  assert.equal(code2, 0);
  assert.deepEqual(gitCalls[1].slice(2), ["pull", "--ff-only"]);
});

/** The example course has skills without a page, which a new build may only have once a gap round has looked for them. */
const EMPTY = "--allow-empty";

test("course-publish: refuses unreviewed orange picks, publishes valid --run-dir build, removes -review.mdx, and adds exam card", async () => {
  const root = makeWorld();
  const runDir = join(root, ".course-runs", "GH-900-test");
  mkdirSync(join(runDir, "build"), { recursive: true });

  const builtCourse = exampleCourse().course;
  const builtPath = join(runDir, "build", "GH-900.json");
  writeFileSync(builtPath, JSON.stringify(builtCourse, null, 2));

  // Leftover review sidecar with undecided orange pick blocks publishing by default
  writeFileSync(
    `${builtPath}.review.json`,
    JSON.stringify({
      kind: "review",
      code: "GH-900",
      picks: [{ task: "t0", path: "/a", reason: "unsure" }],
    }),
  );
  const capBlocked = capture();
  const blockedCode = await publishMain(
    ["GH-900", "--run-dir", runDir, "--offline", EMPTY],
    { root, env: {}, verdictsFor: verdicts(), ...capBlocked },
  );
  assert.equal(blockedCode, 1);
  assert.equal(
    existsSync(join(root, "src", "data_files", "courses", "GH-900.json")),
    false,
  );

  // Clear review picks (simulating resolved review) and plant a leftover -review.mdx
  writeFileSync(
    `${builtPath}.review.json`,
    JSON.stringify({ kind: "review", code: "GH-900", picks: [] }),
  );
  const reviewMdx = join(
    root,
    "src",
    "content",
    "docs",
    "courses",
    "gh-900-review.mdx",
  );
  writeFileSync(reviewMdx, "temporary review copy");

  const capOk = capture();
  const okCode = await publishMain(
    ["GH-900", "--run-dir", runDir, "--offline", EMPTY],
    { root, env: {}, verdictsFor: verdicts(), ...capOk },
  );
  assert.equal(okCode, 0, capOk.err.join("\n"));
  assert.equal(
    existsSync(join(root, "src", "data_files", "courses", "GH-900.json")),
    true,
  );
  assert.equal(
    existsSync(join(root, "src", "content", "docs", "courses", "gh-900.mdx")),
    true,
  );
  assert.equal(existsSync(reviewMdx), false);

  const examMdx = readFileSync(
    join(root, "src", "content", "docs", "github", "GH-900.mdx"),
    "utf8",
  );
  assert.match(examMdx, /title="GH-900 Study Guide Course"/);
});

test("course-publish: refuses a new build with skills that have no page until a gap round has looked for one and a judge has seen what it found", async () => {
  const root = makeWorld();
  const runDir = join(root, ".course-runs", "GH-900-empty");
  const put = (file, data) => {
    mkdirSync(dirname(join(runDir, file)), { recursive: true });
    writeFileSync(join(runDir, file), JSON.stringify(data));
  };
  const { course } = exampleCourse();
  put("build/GH-900.json", course);
  const uncovered = uncoveredTasks(course);
  assert.ok(uncovered.length > 1);
  const publish = async () => {
    const io = capture();
    const code = await publishMain(
      ["GH-900", "--run-dir", runDir, "--offline"],
      { root, env: {}, verdictsFor: verdicts(), ...io },
    );
    return { code, err: io.err.join("\n") };
  };
  const published = join(root, "src", "data_files", "courses", "GH-900.json");

  const first = await publish();
  assert.equal(first.code, 1);
  assert.match(
    first.err,
    new RegExp(
      `${uncovered.length} skill\\(s\\) have no page that covers them.*course-search\\.mjs GH-900 --gaps`,
    ),
  );
  for (const task of uncovered) assert.ok(first.err.includes(task.text));
  assert.ok(!existsSync(published));

  // the gap round found nothing for all but one skill, and nobody has judged that page yet
  const [found, ...rest] = uncovered;
  const path = "/en/get-started/learning-about-github";
  put("candidates/GH-900.gaps.json", {
    tasks: [
      { key: found.key, candidates: [{ target: { kind: "github", path } }] },
      ...rest.map((t) => ({ key: t.key, candidates: [] })),
    ],
  });
  const second = await publish();
  assert.equal(second.code, 1);
  assert.match(second.err, /1 skill\(s\) have no page/);
  assert.ok(second.err.includes(found.text));

  // a judge that rejects it settles the skill: it has no page on purpose
  put("judge/GH-900.gaps-01-group.judged.json", {
    kind: "judged",
    exam: { code: "GH-900" },
    tasks: [
      {
        key: found.key,
        items: [{ target: { kind: "github", path }, verdict: "reject" }],
      },
    ],
  });
  const third = await publish();
  assert.equal(third.code, 0, third.err);
  assert.ok(existsSync(published));

  // publishing the course of the repository again (after a hand edit) asks for no gap round
  const io = capture();
  assert.equal(
    await publishMain(["GH-900", "--offline"], {
      root,
      env: {},
      verdictsFor: verdicts(),
      ...io,
    }),
    0,
    io.err.join("\n"),
  );
});

test("course-publish: refuses a new build that lacks a module of Microsoft's own course without a reason", async () => {
  const root = makeWorld();
  const { course } = exampleCourse();
  const module = "/training/modules/github-billing";
  course.inputs.scope.modules.push([module, "sig-billing", "sig-links"]);
  course.inputs.scopeFingerprint = fingerprintOfSnapshot(course.inputs.scope);
  const built = join(root, "GH-900.json");
  writeFileSync(built, JSON.stringify(course));
  const publish = async () => {
    const io = capture();
    const code = await publishMain(
      ["GH-900", "--from", built, "--offline", "--allow-empty"],
      { root, env: {}, verdictsFor: verdicts(), ...io },
    );
    return { code, err: io.err.join("\n") };
  };
  const published = join(root, "src", "data_files", "courses", "GH-900.json");
  const first = await publish();
  assert.equal(first.code, 1);
  assert.match(first.err, /1 module\(s\) of Microsoft's own course/);
  assert.ok(first.err.includes(module));
  assert.ok(!existsSync(published));

  const lists = join(root, "src", "data_files", "course-decisions");
  mkdirSync(lists, { recursive: true });
  writeFileSync(
    join(lists, "GH-900.json"),
    JSON.stringify({
      ...emptyDecisions("GH-900"),
      leftOut: [{ target: module, reason: "No skill.", at: "2026-12-29" }],
    }),
  );
  const second = await publish();
  assert.equal(second.code, 0, second.err);
  assert.ok(existsSync(published));
});

test("course-publish: a build without a run folder is checked against the files in the temp folder", async () => {
  const root = makeWorld();
  const tmp = join(root, "tmp");
  const put = (file, data) => {
    mkdirSync(dirname(join(tmp, file)), { recursive: true });
    writeFileSync(join(tmp, file), JSON.stringify(data));
    return join(tmp, file);
  };
  const { course } = exampleCourse();
  const built = put("course-build/GH-900.json", course);
  const publish = async () => {
    const io = capture();
    const code = await publishMain(["GH-900", "--from", built, "--offline"], {
      root,
      env: {},
      verdictsFor: verdicts(),
      ...io,
    });
    return { code, err: io.err.join("\n") };
  };
  assert.match((await publish()).err, /skill\(s\) have no page/);
  put("course-candidates/GH-900.gaps.json", {
    tasks: uncoveredTasks(course).map(({ key }) => ({
      key,
      candidates: [],
    })),
  });
  const queue = put("course-gates/GH-900.queue.json", { items: [{ id: "q" }] });
  assert.match((await publish()).err, /1 unresolved queue item\(s\)/);
  rmSync(queue);
  const last = await publish();
  assert.equal(last.code, 0, last.err);
});

test("course-publish: refuses unresolved queue items by default and allows publishing with --allow-queue", async () => {
  const root = makeWorld();
  const runDir = join(root, ".course-runs", "GH-900-queue");
  mkdirSync(join(runDir, "build"), { recursive: true });
  mkdirSync(join(runDir, "gates"), { recursive: true });

  const builtCourse = exampleCourse().course;
  const builtPath = join(runDir, "build", "GH-900.json");
  writeFileSync(builtPath, JSON.stringify(builtCourse, null, 2));
  writeFileSync(
    join(runDir, "build", "GH-900.review.json"),
    JSON.stringify({ kind: "review", code: "GH-900", picks: [] }),
  );
  writeFileSync(
    join(runDir, "gates", "GH-900.queue.json"),
    JSON.stringify({
      kind: "queue",
      code: "GH-900",
      items: [{ id: "q001", task: "t0", target: { path: "/a" } }],
    }),
  );

  const capBlocked = capture();
  assert.equal(
    await publishMain(["GH-900", "--run-dir", runDir, "--offline", EMPTY], {
      root,
      env: {},
      verdictsFor: verdicts(),
      ...capBlocked,
    }),
    1,
  );
  assert.match(capBlocked.err.join("\n"), /1 unresolved queue item\(s\)/);

  const capAllowed = capture();
  assert.equal(
    await publishMain(
      ["GH-900", "--run-dir", runDir, "--offline", EMPTY, "--allow-queue"],
      {
        root,
        env: {},
        verdictsFor: verdicts(),
        ...capAllowed,
      },
    ),
    0,
    capAllowed.err.join("\n"),
  );
  assert.match(
    capAllowed.out.join("\n"),
    /audit warning: GH-900 has \d+ bare task\(s\)/,
  );
});

test("course-publish: checks public-routes.json paths array without false-positive warnings", async () => {
  const root = makeWorld();
  const runDir = join(root, ".course-runs", "GH-900-routes");
  mkdirSync(join(runDir, "build"), { recursive: true });

  const builtCourse = exampleCourse().course;
  const builtPath = join(runDir, "build", "GH-900.json");
  writeFileSync(builtPath, JSON.stringify(builtCourse, null, 2));
  writeFileSync(
    join(runDir, "build", "GH-900.review.json"),
    JSON.stringify({ kind: "review", code: "GH-900", picks: [] }),
  );

  const routesFile = join(root, "src", "data_files", "public-routes.json");
  writeFileSync(routesFile, JSON.stringify({ paths: ["/certs/"] }));
  const capMissing = capture();
  assert.equal(
    await publishMain(["GH-900", "--run-dir", runDir, "--offline", EMPTY], {
      root,
      env: {},
      verdictsFor: verdicts(),
      ...capMissing,
    }),
    0,
  );
  assert.match(
    capMissing.out.join("\n"),
    /\/certs\/courses\/gh-900\/ is not in src\/data_files\/public-routes\.json yet/,
  );

  writeFileSync(
    routesFile,
    JSON.stringify({ paths: ["/certs/", "/certs/courses/gh-900/"] }),
  );
  const capPresent = capture();
  assert.equal(
    await publishMain(["GH-900", "--run-dir", runDir, "--offline", EMPTY], {
      root,
      env: {},
      verdictsFor: verdicts(),
      ...capPresent,
    }),
    0,
  );
  assert.doesNotMatch(
    capPresent.out.join("\n"),
    /is not in src\/data_files\/public-routes\.json yet/,
  );
});

test("course-publish: the course of an exam with a four-digit survey code gets a card that names the survey", async () => {
  const root = makeWorld();
  const survey = {
    source: "https://techcommunity.microsoft.com/discussions/x/y/1",
    posted: "2026-12-22",
  };
  const files = join(root, "src", "data_files");
  mkdirSync(join(files, "blueprint-surveys"));
  writeFileSync(
    join(files, "blueprint-surveys", "DP-9999.json"),
    JSON.stringify({
      code: "DP-9999",
      name: "An exam",
      ...survey,
      lines: readGuideFixture("GH-900").lines,
    }),
  );
  const exam = join(root, "src", "content", "docs", "azure", "DP-9999.mdx");
  mkdirSync(dirname(exam));
  writeFileSync(
    exam,
    '<Tabs>\n  <TabItem label="Text">\n    <CardGrid>\n    </CardGrid>\n  </TabItem>\n</Tabs>\n',
  );
  const { course } = exampleCourse();
  const built = join(root, "DP-9999.json");
  writeFileSync(
    built,
    JSON.stringify({
      ...course,
      code: "DP-9999",
      inputs: { ...course.inputs, survey },
    }),
  );
  const io = capture();
  const code = await publishMain(
    ["DP-9999", "--from", built, "--offline", EMPTY],
    {
      root,
      env: {},
      verdictsFor: verdicts(),
      ...io,
    },
  );
  assert.equal(code, 0, io.err.join("\n"));
  assert.ok(
    readFileSync(exam, "utf8").includes(
      courseCard("DP-9999", { survey: true }),
    ),
  );
  assert.match(
    readFileSync(
      join(root, "src", "content", "docs", "courses", "dp-9999.mdx"),
      "utf8",
    ),
    /Microsoft has not confirmed this exam/,
  );
});
