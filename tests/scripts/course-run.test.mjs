// Where the scripts of a course run find each other's files (scripts/lib/course-run.mjs). Offline: temporary folders.
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test, { after } from "node:test";
import {
  answersFile,
  batchName,
  courseFile,
  gapRoundName,
  gapsFile,
  gatesDir,
  judgeDir,
  judgedFiles,
  mergedFile,
  proposeDir,
  readJson,
  runOf,
  savedAnswers,
  shortlistFile,
} from "../../scripts/lib/course-run.mjs";

const temps = [];
after(() =>
  temps.forEach((dir) => rmSync(dir, { recursive: true, force: true })),
);
function folder() {
  const dir = mkdtempSync(join(tmpdir(), "course-run-"));
  temps.push(dir);
  return dir;
}
/** Writes a file that was last changed `daysAgo` days ago. */
function put(file, text = "{}", daysAgo = 0) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  const when = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  utimesSync(file, when, when);
}

test("a run keeps its files in its own folder, without one they are in the temp folder", () => {
  const run = { runDir: "run", tmp: "tmp" };
  const loose = { runDir: null, tmp: "tmp" };
  for (const [file, inRun, inTmp] of [
    [
      mergedFile,
      "run/candidates/X-1.merged.json",
      "tmp/course-candidates/X-1.merged.json",
    ],
    [
      gapsFile,
      "run/candidates/X-1.gaps.json",
      "tmp/course-candidates/X-1.gaps.json",
    ],
    [
      answersFile,
      "run/search/X-1.answers.json",
      "tmp/course-search/X-1.answers.json",
    ],
    [proposeDir, "run/propose", "tmp/course-propose"],
    [judgeDir, "run/judge", "tmp/course-judge"],
    [gatesDir, "run/gates", "tmp/course-gates"],
  ]) {
    assert.equal(file(run, "X-1"), join(...inRun.split("/")));
    assert.equal(file(loose, "X-1"), join(...inTmp.split("/")));
  }
  // the course of a gap round: the one given, the one the run has built, or the one on the site
  const root = "hub";
  assert.equal(
    courseFile(run, "X-1", { root, given: "mine.json" }),
    "mine.json",
  );
  assert.equal(
    courseFile(run, "X-1", { root }),
    join("run", "build", "X-1.json"),
  );
  assert.equal(
    courseFile(loose, "X-1", { root }),
    join("hub", "src", "data_files", "courses", "X-1.json"),
  );
});

test("a built course says which run it comes from", () => {
  assert.deepEqual(runOf(join("run", "build", "X-1.json")), {
    runDir: resolve("run"),
  });
  assert.deepEqual(runOf(join("tmp", "course-build", "X-1.json")), {
    tmp: resolve("tmp"),
  });
});

test("a step starts from the shortlist that was added to, unless the generator ran again since", () => {
  const where = { runDir: folder() };
  const own = join(where.runDir, "candidates", "X-1.candidates.json");
  const merged = mergedFile(where, "X-1");
  assert.equal(shortlistFile(where, "X-1"), own, "nothing was added yet");
  put(own, "{}", 2);
  put(merged, "{}", 1);
  assert.equal(shortlistFile(where, "X-1"), merged);
  put(own, "{}", 0);
  assert.equal(shortlistFile(where, "X-1"), own, "the generator ran again");
  rmSync(own);
  assert.equal(shortlistFile(where, "X-1"), merged);
});

test("every gap round has a name of its own, so that no answer is overwritten", () => {
  const dir = folder();
  const name = () => gapRoundName(dir, "X-1", ".judged.json");
  assert.equal(gapRoundName(join(dir, "none"), "X-1", ".judged.json"), "gaps");
  assert.equal(name(), "gaps");
  // prompts that nobody has answered yet are written again
  put(join(dir, "X-1.gaps-01-a.batch.json"));
  assert.equal(name(), "gaps");
  put(join(dir, "X-1.gaps-01-a.judged.json"));
  put(join(dir, "X-10.gaps2-01-a.judged.json"));
  assert.equal(name(), "gaps2");
  put(join(dir, "X-1.gaps2-01-a.judged.json"));
  assert.equal(name(), "gaps3");
});

test("a batch is named after its number and its skill group", () => {
  assert.equal(
    batchName(0, 12, "Monitor & optimize (Azure)"),
    "01-monitor-optimize-azure",
  );
  assert.equal(batchName(8, 120, "x"), "009-x");
  assert.equal(batchName(0, 1, "a".repeat(90)).length, 63);
});

test("the judged files of an exam are read in the order of their names, those of another exam are not", () => {
  const dir = folder();
  assert.deepEqual(judgedFiles(join(dir, "none"), "X-1"), []);
  put(join(dir, "X-1.02-b.judged.json"), '{"n":2}');
  put(join(dir, "X-1.01-a.judged.json"), '{"n":1}');
  put(join(dir, "X-1.01-a.batch.json"), '{"n":0}');
  put(join(dir, "X-10.01-a.judged.json"), '{"n":10}');
  assert.deepEqual(judgedFiles(dir, "X-1"), [{ n: 1 }, { n: 2 }]);
});

test("a file that is missing or broken is named", () => {
  const dir = folder();
  assert.throws(
    () => readJson(join(dir, "none.json"), "the batch file"),
    /^Error: the batch file not found: .*none\.json$/,
  );
  put(join(dir, "broken.json"), "{");
  assert.throws(
    () => readJson(join(dir, "broken.json"), "the batch file"),
    /^Error: the batch file is not valid JSON \(.*broken\.json\): /,
  );
});

test("what a site has answered is kept for two weeks, and what failed is asked again", () => {
  const file = join(folder(), "search", "X-1.answers.json");
  const answers = savedAnswers(file);
  assert.equal(existsSync(file), false, "reading writes nothing");
  answers.learn.set("a question", [{ path: "/a" }]);
  answers.pages.set("/a", { title: "A" });
  answers.pages.set("/gone", null);
  answers.pages.set("/busy", new Error("HTTP 429"));
  answers.save();
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, "utf8"))), [
    "learn",
    "github",
    "pages",
  ]);

  const again = savedAnswers(file);
  assert.deepEqual(again.learn.get("a question"), [{ path: "/a" }]);
  assert.deepEqual(again.pages.get("/a"), { title: "A" });
  assert.equal(again.pages.get("/gone"), null, "there is no such page");
  assert.equal(again.pages.has("/gone"), true);
  assert.equal(again.pages.has("/busy"), false);
  assert.equal(answers.pages.has("/busy"), true, "this run still knows it");

  const day = 24 * 60 * 60 * 1000;
  assert.equal(
    savedAnswers(file, { now: Date.now() + 13 * day }).learn.size,
    1,
  );
  assert.equal(
    savedAnswers(file, { now: Date.now() + 15 * day }).learn.size,
    0,
  );
});
