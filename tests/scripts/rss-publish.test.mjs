// Offline tests of the RSS publish script: scratch git repositories and
// synthetic trackers. No network, no build, and the real repository of this
// checkout is only read (its scripts are imported), never written.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, test } from "node:test";
import {
  digestSunday,
  MAX_DIGESTS,
  withFirstDates,
} from "../../scripts/rss-publish.mjs";
import { channels } from "../../scripts/lib/official-news.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const SCRIPT = join(ROOT, "scripts", "rss-publish.mjs");
const GIT = ["-c", "user.name=T", "-c", "user.email=t@example.com"];

// A fixed Sunday (2027-02-07) and the days around it, always later than
// every mock article day: the runs set TODAY to one of these days, and
// every article date is one of these days or earlier (a future day is
// never published). Fixed days, so no test depends on the real clock.
const DAY_MS = 24 * 60 * 60 * 1000;
const SUNDAY_MS = Date.UTC(2027, 1, 7); // 2027-02-07, a Sunday
const dayStr = (offset) =>
  new Date(SUNDAY_MS + offset * DAY_MS).toISOString().slice(0, 10);
const SUNDAY = dayStr(0);
const MONDAY = dayStr(1);
const WEDNESDAY = dayStr(3);
const SATURDAY = dayStr(-1);
const FAR_AHEAD = dayStr(10); // after WEDNESDAY: never published

const CARD = (title, href) => `<LinkCard title="${title}" href="${href}" />\n`;
const PAGE = (...cards) =>
  `---\ntitle: AZ-800 Study Materials\n---\n<Tabs>\n<TabItem label="Text">\n${cards.join("")}</TabItem>\n</Tabs>\n`;

const dirs = [];

function sh(repo, args) {
  return execFileSync("git", GIT.concat(args), { cwd: repo, encoding: "utf8" });
}

/**
 * A scratch repo with one exam page: the first commit has no cards, further
 * commits (cards) add one each. The tracker files are written inside the
 * scratch repo (their real paths come from the script's env, so nothing of
 * this checkout is written).
 */
function fixture({ cards = 0, baselineSha = null } = {}) {
  const repo = mkdtempSync(join(tmpdir(), "rss-publish-"));
  dirs.push(repo);
  execFileSync("git", ["init", "-q"], { cwd: repo });
  const docs = join(repo, "src", "content", "docs", "azure");
  mkdirSync(docs, { recursive: true });
  mkdirSync(join(repo, "src", "data_files"), { recursive: true });
  writeFileSync(join(docs, "AZ-800.mdx"), PAGE());
  sh(repo, ["add", "-A"]);
  sh(repo, ["commit", "-qm", "base"]);
  const base = sh(repo, ["rev-parse", "HEAD"]).trim();
  for (let i = 0; i < cards; i += 1) {
    writeFileSync(
      join(docs, "AZ-800.mdx"),
      PAGE(
        ...Array.from({ length: i + 1 }, (_, n) =>
          CARD(`Resource ${n + 1}`, `https://example.org/${n + 1}`),
        ),
      ),
    );
    sh(repo, ["add", "-A"]);
    sh(repo, ["commit", "-qm", `card ${i + 1}`]);
  }
  const next = sh(repo, ["rev-parse", "HEAD"]).trim();
  const publications = join(repo, "src/data_files/rss-publications.json");
  writeFileSync(
    publications,
    `${JSON.stringify({ resourceSha: baselineSha ?? base, digests: [], articles: [] }, null, 2)}\n`,
  );
  const posts = join(repo, "src/data_files/skills-hub-posts.json");
  writeFileSync(
    posts,
    `${JSON.stringify({ lastSynced: "2027-01-01", posts: [] }, null, 2)}\n`,
  );
  return { repo, base, next, publications, posts };
}

/** One run of the script in a repo, with its outputs and exit status. */
function run(repo, env = {}) {
  const outputFile = join(repo, "outputs.txt");
  const summaryFile = join(repo, "summary.md");
  const result = spawnSync(process.execPath, [SCRIPT], {
    cwd: repo,
    encoding: "utf8",
    env: {
      GITHUB_OUTPUT: outputFile,
      GITHUB_STEP_SUMMARY: summaryFile,
      ...env,
    },
  });
  const outputs = {};
  if (result.status === 0 && existsSync(outputFile)) {
    for (const line of readFileSync(outputFile, "utf8").split("\n")) {
      const at = line.indexOf("=");
      if (at > 0) outputs[line.slice(0, at)] = line.slice(at + 1);
    }
  }
  return {
    ...result,
    outputs,
    summary: existsSync(summaryFile) ? readFileSync(summaryFile, "utf8") : "",
  };
}

const readTracker = (file) => JSON.parse(readFileSync(file, "utf8"));

/** The UTC day (YYYY-MM-DD) of a published timestamp, like the script's dateOf. */
const dayOfPublished = (value) => new Date(value).toISOString().slice(0, 10);

/** A synthetic Skills Hub tracker with the given posts. */
function postsFixture(repo, posts) {
  writeFileSync(
    join(repo, "src/data_files/skills-hub-posts.json"),
    `${JSON.stringify({ lastSynced: "2027-01-01", posts }, null, 2)}\n`,
  );
}

const GOOD = {
  id: "https://techcommunity.microsoft.com/t5/the-skills-hub-blog/new-certification/ba-p/1",
  title: "New certification exam for Azure administrators",
  pubDate: `${SATURDAY}T10:00:00Z`,
  matched: true,
};

/** John Savill's one eligible video of the real channel tracker (2026-11-30). */
const CRAM = {
  id: "ukzA54oxToc",
  title: "AZ-900 (Azure Fundamentals) Study Cram - 2027 Edition",
  published: "2026-11-30T08:26:48.000Z",
  kind: "exam",
};

/** A synthetic channel tracker with the real tracker's shape. */
function channelFixture(repo, videos, channelId = "UCpIn7ox7j7bH_OFj7tYouOQ") {
  writeFileSync(
    join(repo, "src/data_files/channel-videos.json"),
    `${JSON.stringify(
      {
        lastSynced: "2027-01-01T00:00:00.000Z",
        channels: {
          [channelId]: {
            name: "John Savill's Technical Training",
            problem: 0,
            videos,
          },
        },
      },
      null,
      2,
    )}\n`,
  );
}

describe("the tracker and the Sunday digest", () => {
  test("a Sunday with additions records a digest and advances resourceSha", () => {
    const f = fixture({ cards: 1 });
    const result = run(f.repo, { TODAY: SUNDAY });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.outputs.published, "true");
    assert.equal(result.outputs.digest_added, "true");
    assert.equal(result.outputs.baseline_updated, "true");
    assert.equal(result.outputs.articles_added, "false");
    const tracker = readTracker(f.publications);
    assert.equal(tracker.resourceSha, f.next);
    assert.deepEqual(tracker.digests, [
      {
        date: SUNDAY,
        additions: [
          {
            url: "https://example.org/1",
            title: "Resource 1",
            pages: ["/certs/azure/az-800/"],
          },
        ],
      },
    ]);
    assert.deepEqual(tracker.articles, []);
    assert.match(result.summary, /1 new external resource/);
  });

  test("the digest is idempotent per date: a repeat run writes nothing again", () => {
    const f = fixture({ cards: 1 });
    run(f.repo, { TODAY: SUNDAY });
    const first = readFileSync(f.publications, "utf8");
    const result = run(f.repo, { TODAY: SUNDAY });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.outputs.published, "false");
    assert.equal(readFileSync(f.publications, "utf8"), first);
    const tracker = readTracker(f.publications);
    assert.equal(tracker.digests.length, 1);
    assert.equal(tracker.digests[0].date, SUNDAY);
    assert.equal(tracker.resourceSha, f.next);
    assert.match(result.summary, /already recorded/);
  });

  test("a run that starts after midnight writes Sunday's digest on Monday, once", () => {
    const f = fixture({ cards: 1 });
    const late = run(f.repo, { TODAY: MONDAY });
    assert.equal(late.status, 0, late.stderr);
    const [digest, ...more] = readTracker(f.publications).digests;
    assert.deepEqual(more, []);
    assert.equal(digest.date, MONDAY, "dated the day it was published");
    assert.equal(readTracker(f.publications).resourceSha, f.next);

    // Sunday's own run had written it: the resources of Monday wait for the next Sunday
    const g = fixture({ cards: 1 });
    run(g.repo, { TODAY: SUNDAY });
    writeFileSync(
      join(g.repo, "src", "content", "docs", "azure", "AZ-800.mdx"),
      PAGE(CARD("Monday", "https://example.org/monday")),
    );
    sh(g.repo, ["commit", "-qam", "monday"]);
    const first = readFileSync(g.publications, "utf8");
    const again = run(g.repo, { TODAY: MONDAY });
    assert.equal(again.outputs.published, "false");
    assert.equal(readFileSync(g.publications, "utf8"), first);

    assert.deepEqual(
      [-1, 0, 1, 2, 6, 7].map((offset) => digestSunday(dayStr(offset))),
      [null, SUNDAY, SUNDAY, null, null, dayStr(7)],
    );
  });

  test("a day in the middle of the week computes no digest and moves no baseline", () => {
    const f = fixture({ cards: 1 });
    const result = run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(result.status, 0, result.stderr);
    const tracker = readTracker(f.publications);
    assert.deepEqual(tracker.digests, []);
    assert.equal(tracker.resourceSha, f.base);
    assert.match(result.summary, /neither a Sunday nor the day after/);
  });

  test("a Sunday without additions (from equals HEAD) writes nothing", () => {
    const f = fixture();
    const first = readFileSync(f.publications, "utf8");
    const result = run(f.repo, { TODAY: SUNDAY });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.outputs.published, "false");
    assert.equal(readFileSync(f.publications, "utf8"), first);
    const tracker = readTracker(f.publications);
    assert.deepEqual(tracker.digests, []);
    assert.equal(tracker.resourceSha, f.base);
    assert.match(result.summary, /no new external resources/);
  });

  test("every digest is kept, the list of its resources for the last twelve", () => {
    const f = fixture({ cards: 1 });
    run(f.repo, { TODAY: SUNDAY }); // the first digest, of the first Sunday
    // Thirteen more Sundays, each with its own new commit and addition.
    const sundays = Array.from({ length: 13 }, (_, i) => dayStr(7 * (i + 1)));
    for (const [i, day] of sundays.entries()) {
      writeFileSync(
        join(f.repo, "src", "content", "docs", "azure", "AZ-800.mdx"),
        PAGE(CARD(`Extra ${i}`, `https://example.org/extra-${i}`)),
      );
      sh(f.repo, ["add", "-A"]);
      sh(f.repo, ["commit", "-qm", `extra ${i}`]);
      const result = run(f.repo, { TODAY: day });
      assert.equal(result.status, 0, result.stderr);
    }
    const tracker = readTracker(f.publications);
    // Fourteen digests were recorded; the first two have only their summary left.
    assert.equal(tracker.digests.length, 14);
    assert.equal(tracker.digests[0].date, sundays[12]);
    assert.deepEqual(
      tracker.digests.map((digest) => Boolean(digest.additions)),
      Array.from({ length: 14 }, (_, i) => i < MAX_DIGESTS),
    );
    assert.deepEqual(tracker.digests[13], {
      date: SUNDAY,
      summary: "New resources on the hub. AZ-800: Resource 1",
    });
    assert.deepEqual(tracker.digests[0].additions, [
      {
        url: "https://example.org/extra-12",
        title: "Extra 12",
        pages: ["/certs/azure/az-800/"],
      },
    ]);
  });

  test("a baseline that is not a commit of the checkout stops the run without a write", () => {
    const f = fixture({ baselineSha: "0".repeat(40) });
    const first = readFileSync(f.publications, "utf8");
    const result = run(f.repo, { TODAY: SUNDAY });
    assert.notEqual(result.status, 0);
    assert.equal(readFileSync(f.publications, "utf8"), first);
    assert.equal(result.outputs.published, undefined);
  });

  test("a baseline that is not an ancestor of HEAD stops the run without a write", () => {
    const f = fixture();
    // A commit off to the side, then the work tree goes back to the baseline.
    // Only the page is staged: the tracker files must stay untracked, so the
    // hard reset below cannot delete them.
    writeFileSync(
      join(f.repo, "src", "content", "docs", "azure", "AZ-800.mdx"),
      PAGE(CARD("Side", "https://example.org/side")),
    );
    sh(f.repo, ["add", "src/content/docs/azure/AZ-800.mdx"]);
    sh(f.repo, ["commit", "-qm", "side"]);
    const side = sh(f.repo, ["rev-parse", "HEAD"]).trim();
    sh(f.repo, ["reset", "-q", "--hard", f.base]);
    const tracker = readTracker(f.publications);
    tracker.resourceSha = side;
    writeFileSync(f.publications, `${JSON.stringify(tracker, null, 2)}\n`);
    const first = readFileSync(f.publications, "utf8");
    const result = run(f.repo, { TODAY: SUNDAY });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /not an ancestor/);
    assert.equal(readFileSync(f.publications, "utf8"), first);
  });

  test("a corrupt publications tracker stops the run without a write", () => {
    const f = fixture();
    writeFileSync(f.publications, "{ not json");
    const result = run(f.repo, { TODAY: SUNDAY });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /not valid JSON/);
  });

  test("a tracker with a wrong shape stops the run without a write", () => {
    const f = fixture();
    writeFileSync(
      f.publications,
      `${JSON.stringify({ resourceSha: "short", digests: [] }, null, 2)}\n`,
    );
    const result = run(f.repo, { TODAY: SUNDAY });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /resourceSha/);
  });

  test("a digest with an impossible date stops the run without a write", () => {
    for (const bad of [
      "2027-13-01",
      "2027-02-30",
      "2027-00-10",
      "2027-01-32",
    ]) {
      const f = fixture();
      writeFileSync(
        f.publications,
        `${JSON.stringify({ resourceSha: f.base, digests: [{ date: bad, additions: [] }], articles: [] }, null, 2)}\n`,
      );
      const result = run(f.repo, { TODAY: SUNDAY });
      assert.notEqual(result.status, 0, bad);
      assert.match(result.stderr, /digest without a real date/);
    }
  });

  test("a TODAY that is not a real day stops the run", () => {
    const f = fixture();
    for (const bad of ["2027-13-01", "2027-02-30", "not-a-date"]) {
      const result = run(f.repo, { TODAY: bad });
      assert.notEqual(result.status, 0, bad);
      assert.match(result.stderr, /TODAY must be a real YYYY-MM-DD day/);
    }
  });
});

describe("the Skills Hub articles", () => {
  test("only real, relevant, dated techcommunity https posts become articles, metadata only", () => {
    const f = fixture();
    postsFixture(f.repo, [
      GOOD,
      {
        ...GOOD,
        id: "https://techcommunity.microsoft.com/t5/x/ba-p/2",
        title: "Community story",
        matched: true,
      },
      {
        ...GOOD,
        id: "https://techcommunity.microsoft.com/t5/x/ba-p/3",
        title: "Roundup of things",
        matched: false,
      },
      {
        ...GOOD,
        id: "https://techcommunity.microsoft.com/t5/x/ba-p/4",
        title: "Matched in the body only",
      },
      {
        ...GOOD,
        id: "http://techcommunity.microsoft.com/t5/x/ba-p/5",
        title: "Not https",
      },
      { ...GOOD, id: "not a url", title: "Not a URL" },
      {
        ...GOOD,
        id: "https://techcommunity.microsoft.com.evil.example/t5/x/ba-p/9",
        title: "A lookalike host",
      },
      {
        ...GOOD,
        id: "https://techcommunity.microsoft.com/t5/x/ba-p/6",
        title: "Voucher update",
        pubDate: "not a date",
      },
      {
        ...GOOD,
        id: "https://techcommunity.microsoft.com/t5/x/ba-p/7",
        title: "Certification exam discount week",
        pubDate: `${dayStr(1)}T08:00:00Z`,
      },
      {
        id: "https://techcommunity.microsoft.com/t5/x/ba-p/7",
        title: "Duplicate id",
        pubDate: "2026-12-01T08:00:00Z",
        matched: true,
      },
      {
        id: "https://techcommunity.microsoft.com/t5/x/ba-p/8",
        pubDate: `${dayStr(1)}T08:00:00Z`,
        matched: true,
      },
    ]);
    const result = run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.outputs.published, "true");
    assert.equal(result.outputs.articles_added, "true");
    assert.equal(result.outputs.baseline_updated, "false");
    const tracker = readTracker(f.publications);
    assert.deepEqual(tracker.digests, []);
    assert.equal(tracker.resourceSha, f.base);
    assert.deepEqual(tracker.articles, [
      {
        id: "https://techcommunity.microsoft.com/t5/x/ba-p/7",
        date: dayStr(1),
        title: "Certification exam discount week",
        url: "https://techcommunity.microsoft.com/t5/x/ba-p/7",
        publisher: "Microsoft Skills Hub",
      },
      {
        id: GOOD.id,
        date: SATURDAY,
        title: GOOD.title,
        url: GOOD.id,
        publisher: "Microsoft Skills Hub",
      },
    ]);
    // ba-p/4 spreads GOOD's matched: true over, so it is a broad match whose
    // title names no certification, like ba-p/2; "Roundup of things" and
    // "Voucher update" matched true but name no certification either (the
    // strong classifier rejects an isolated roundup and voucher, and the
    // voucher check comes before the date check), and the duplicate of
    // ba-p/7 is the same ("Duplicate id"). 2 not relevant (ba-p/3 matched
    // false, ba-p/8 has no title), 4 without a certification title, 3 not a
    // real techcommunity.microsoft.com https URL (http, not a URL, the
    // lookalike host), 0 without a readable date.
    assert.match(result.summary, /2 not relevant/);
    assert.match(result.summary, /4 without a certification title/);
    assert.match(
      result.summary,
      /3 not a real techcommunity\.microsoft\.com https URL/,
    );
    assert.match(result.summary, /0 without a readable date/);
  });

  test("a post dated after TODAY is never published", () => {
    const f = fixture();
    postsFixture(f.repo, [
      GOOD,
      {
        ...GOOD,
        id: "https://techcommunity.microsoft.com/t5/x/ba-p/11",
        title: "New certification exam next month",
        pubDate: `${FAR_AHEAD}T08:00:00Z`,
      },
    ]);
    const result = run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(result.status, 0, result.stderr);
    const tracker = readTracker(f.publications);
    assert.deepEqual(
      tracker.articles.map((article) => article.id),
      [GOOD.id],
    );
    assert.match(result.summary, /1 dated after today/);
  });

  test("em dashes leave the displayed titles as a comma or a colon", () => {
    const f = fixture();
    postsFixture(f.repo, [
      {
        ...GOOD,
        id: "https://techcommunity.microsoft.com/t5/x/ba-p/12",
        title:
          "Introducing a credential based on real work\u2014no test required",
      },
      {
        ...GOOD,
        id: "https://techcommunity.microsoft.com/t5/x/ba-p/13",
        title: "New exam \u2014 what changed",
      },
    ]);
    run(f.repo, { TODAY: WEDNESDAY });
    const tracker = readTracker(f.publications);
    assert.deepEqual(
      tracker.articles.map((article) => article.title),
      [
        "Introducing a credential based on real work: no test required",
        "New exam, what changed",
      ],
    );
    for (const article of tracker.articles) {
      assert.ok(!article.title.includes("\u2014"), article.title);
    }
  });

  test("the articles are deduped by id, newest first, and none is dropped later", () => {
    const f = fixture();
    channelFixture(f.repo, [
      {
        ...CRAM,
        // Newer than every mock post, so the video leads the list.
        published: `${dayStr(2)}T08:00:00.000Z`,
      },
    ]);
    const posts = [];
    for (let i = 0; i < 35; i += 1) {
      posts.push({
        id: `https://techcommunity.microsoft.com/t5/x/ba-p/${1000 + i}`,
        title: `Exam announcement ${i}`,
        pubDate: `${dayStr(-1 - i)}T00:00:00Z`,
        matched: true,
      });
    }
    posts.push(posts[0]); // a duplicate of the newest post, older copy first
    postsFixture(f.repo, posts);
    // TODAY (WEDNESDAY, day 3) is later than every mock day: day 2 down to
    // day 35 before the Sunday.
    const result = run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(result.status, 0, result.stderr);
    const { articles } = readTracker(f.publications);
    assert.equal(articles.length, 36);
    assert.equal(new Set(articles.map((article) => article.id)).size, 36);
    // The newest item is the video, then the hub posts, newest first.
    assert.equal(articles[0].id, CRAM.id);
    assert.equal(articles[0].category, "Videos");
    assert.equal(articles[1].id, posts[0].id);
    for (let i = 2; i < articles.length; i += 1) {
      assert.ok(
        articles[i - 1].date > articles[i].date ||
          (articles[i - 1].date === articles[i].date &&
            articles[i - 1].id < articles[i].id),
      );
    }

    // The two trackers no longer list the older ones (a video of another
    // official channel is in neither): what was published stays. A post that
    // they still list, but not as relevant any more, goes.
    const tracker = readTracker(f.publications);
    const official = {
      id: "abcdefghijk",
      date: dayStr(-20),
      title: "Exam prep for AZ-104",
      url: "https://www.youtube.com/watch?v=abcdefghijk",
      publisher: "Microsoft Learn",
      category: "Videos",
    };
    tracker.articles.push(official);
    writeFileSync(f.publications, `${JSON.stringify(tracker, null, 2)}\n`);
    channelFixture(f.repo, []);
    postsFixture(f.repo, [posts[0], { ...posts[1], matched: false }]);
    const later = run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(later.status, 0, later.stderr);
    const kept = readTracker(f.publications).articles.map(({ id }) => id);
    assert.equal(kept.length, 36);
    assert.ok(kept.includes(CRAM.id) && kept.includes(official.id));
    assert.ok(kept.includes(posts[34].id) && !kept.includes(posts[1].id));
  });

  test("a post stands under the day it was published, and the feeds keep knowing it by the day it had before", () => {
    const f = fixture();
    const article = () => readTracker(f.publications).articles[0];
    postsFixture(f.repo, [GOOD]);
    run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(article().date, SATURDAY);
    assert.equal("firstDate" in article(), false);

    postsFixture(f.repo, [{ ...GOOD, published: dayStr(-40) }]);
    assert.equal(
      run(f.repo, { TODAY: WEDNESDAY }).outputs.published,
      "true",
      "the corrected day is written",
    );
    assert.equal(article().date, dayStr(-40));
    assert.equal(article().firstDate, SATURDAY);
    assert.equal(run(f.repo, { TODAY: WEDNESDAY }).outputs.published, "false");

    // the watch no longer lists the post: both days stay
    postsFixture(f.repo, []);
    run(f.repo, { TODAY: WEDNESDAY });
    assert.deepEqual(
      [article().date, article().firstDate],
      [dayStr(-40), SATURDAY],
    );

    // a day that is none leaves the day of the feed
    postsFixture(f.repo, [{ ...GOOD, published: "2027-02-31" }]);
    run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(article().date, SATURDAY);
    assert.equal("firstDate" in article(), false);
  });

  test("withFirstDates: only an article whose day changed has a first one, and it stays the first", () => {
    const at = (date, extra) => ({ id: "a", date, title: "A", ...extra });
    assert.deepEqual(withFirstDates([at("2027-01-02")], []), [
      at("2027-01-02"),
    ]);
    const moved = withFirstDates([at("2027-01-05")], [at("2027-01-02")]);
    assert.deepEqual(moved, [at("2027-01-05", { firstDate: "2027-01-02" })]);
    assert.deepEqual(withFirstDates([at("2027-01-09")], moved), [
      at("2027-01-09", { firstDate: "2027-01-02" }),
    ]);
    assert.deepEqual(withFirstDates([at("2027-01-02")], moved), [
      at("2027-01-02"),
    ]);
    assert.deepEqual(withFirstDates(moved, moved), moved);
  });

  test("an unchanged article list writes nothing", () => {
    const f = fixture();
    postsFixture(f.repo, [GOOD]);
    channelFixture(f.repo, [CRAM]);
    run(f.repo, { TODAY: WEDNESDAY });
    const first = readFileSync(f.publications, "utf8");
    const result = run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.outputs.published, "false");
    assert.equal(readFileSync(f.publications, "utf8"), first);
  });

  test("no trustworthy links: the run skips the articles and says why", () => {
    const f = fixture();
    postsFixture(f.repo, [
      { ...GOOD, matched: false },
      { ...GOOD, pubDate: "garbage" },
    ]);
    const first = readFileSync(f.publications, "utf8");
    const result = run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.outputs.published, "false");
    assert.equal(readFileSync(f.publications, "utf8"), first);
    assert.match(result.summary, /No trustworthy certification article/);
    assert.match(result.summary, /No channel tracker/);
  });

  test("a corrupt Skills Hub tracker stops the run without a write", () => {
    const f = fixture();
    writeFileSync(f.posts, "{ not json");
    const first = readFileSync(f.publications, "utf8");
    const result = run(f.repo, { TODAY: WEDNESDAY });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Skills Hub tracker/);
    assert.equal(readFileSync(f.publications, "utf8"), first);
  });

  test("the articles never carry full text and always name the publisher", () => {
    const f = fixture();
    postsFixture(f.repo, [
      { ...GOOD, link: "should-not-carry-over", summary: "full text" },
    ]);
    run(f.repo, { TODAY: WEDNESDAY });
    const [article] = readTracker(f.publications).articles;
    assert.deepEqual(Object.keys(article).sort(), [
      "date",
      "id",
      "publisher",
      "title",
      "url",
    ]);
    assert.equal(article.publisher, "Microsoft Skills Hub");
  });
});

describe("the John Savill videos", () => {
  test("only kind exam videos with a certification title become video articles", () => {
    const f = fixture();
    postsFixture(f.repo, []); // no Skills Hub posts at all
    channelFixture(f.repo, [
      CRAM,
      // The weekly news is never published, whatever its kind.
      {
        id: "jlJur2uREQg",
        title: "Azure Weekly Update - 18th December 2026",
        published: "2026-12-18T16:13:32.000Z",
        kind: "news",
      },
      {
        id: "BPuEMmylXzM",
        title: "Quick overview of Conditional Access Policy Plans",
        published: "2026-11-09T12:57:48.000Z",
        kind: "topic",
      },
      {
        id: "M9MIHR2L67s",
        title: "What is Hybrid Cryptography?",
        published: "2026-12-13T20:59:05.000Z",
        kind: "other",
      },
      // An exam kind is not enough on its own: the title must qualify too.
      {
        id: "aaaaaaaaaaa",
        title: "My favourite keyboard shortcuts",
        published: "2026-12-01T10:00:00.000Z",
        kind: "exam",
      },
      { ...CRAM, id: "short7", title: "AZ-900 exam prep" }, // no real id
      {
        ...CRAM,
        id: "aaaaaaaaaaa",
        title: "AZ-900 exam prep",
        published: "garbage",
      },
      {
        ...CRAM,
        id: "aaaaaaaaaaa",
        title: "AZ-900 exam prep",
        published: "9999-01-01T00:00:00.000Z",
      },
    ]);
    const result = run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.outputs.articles_added, "true");
    const tracker = readTracker(f.publications);
    assert.deepEqual(tracker.articles, [
      {
        id: CRAM.id,
        date: dayOfPublished(CRAM.published),
        title: CRAM.title,
        url: `https://www.youtube.com/watch?v=${CRAM.id}`,
        publisher: "John Savill's Technical Training",
        category: "Videos",
      },
    ]);
    // 3 not exam videos (the weekly news, the topic video and the other
    // video), 1 exam kind without a certification title, 1 without a valid
    // YouTube id, 1 without a readable date, 1 dated after today.
    assert.match(result.summary, /Videos: 1 exam video/);
    assert.match(result.summary, /3 not exam videos/);
    assert.match(result.summary, /1 without a certification title/);
    assert.match(result.summary, /1 without a valid YouTube id/);
    assert.match(result.summary, /1 without a readable date/);
    assert.match(result.summary, /1 dated after today/);
  });

  test("a duplicate video entry is deduped by id", () => {
    const f = fixture();
    postsFixture(f.repo, []);
    channelFixture(f.repo, [
      CRAM,
      { ...CRAM, published: "2026-11-29T00:00:00.000Z" },
    ]);
    const result = run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(result.status, 0, result.stderr);
    const { articles } = readTracker(f.publications);
    assert.equal(articles.length, 1);
    // The first occurrence (the newest published value wins the id slot of
    // videosFrom, so the older duplicate copy is dropped there already).
    assert.equal(articles[0].date, dayOfPublished(CRAM.published));
  });

  test("a missing channel tracker is optional and writes no videos", () => {
    const f = fixture();
    postsFixture(f.repo, [GOOD]);
    const result = run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(result.status, 0, result.stderr);
    const tracker = readTracker(f.publications);
    assert.equal(tracker.articles.length, 1);
    assert.match(result.summary, /No channel tracker/);
  });

  test("a channel tracker without the John Savill channel adds no videos", () => {
    const f = fixture();
    postsFixture(f.repo, [GOOD]);
    channelFixture(f.repo, [CRAM], "UCsomeoneelse0000000000");
    const result = run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(result.status, 0, result.stderr);
    const tracker = readTracker(f.publications);
    assert.deepEqual(
      tracker.articles.map((article) => article.id),
      [GOOD.id],
    );
    assert.match(result.summary, /does not know the John Savill channel/);
  });

  test("a corrupt channel tracker stops the run without a write", () => {
    const f = fixture();
    postsFixture(f.repo, [GOOD]);
    writeFileSync(join(f.repo, "src/data_files/channel-videos.json"), "{ nope");
    const first = readFileSync(f.publications, "utf8");
    const result = run(f.repo, { TODAY: WEDNESDAY });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /channel tracker/);
    assert.equal(readFileSync(f.publications, "utf8"), first);
  });

  test("a channel tracker of the wrong shape stops the run without a write", () => {
    const f = fixture();
    postsFixture(f.repo, [GOOD]);
    writeFileSync(
      join(f.repo, "src/data_files/channel-videos.json"),
      `${JSON.stringify({ lastSynced: "2027-01-01" }, null, 2)}\n`,
    );
    const first = readFileSync(f.publications, "utf8");
    const result = run(f.repo, { TODAY: WEDNESDAY });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /no channels object/);
    assert.equal(readFileSync(f.publications, "utf8"), first);
  });
});

describe("what a badge or a voucher page no longer says", () => {
  /** The badge file and its two trackers in a scratch repo. */
  function statusFixture(repo, statuses, { beta = [], retiring = [] } = {}) {
    const data = join(repo, "src/data_files");
    writeFileSync(
      join(data, "exam-status.mjs"),
      `export const examStatuses = ${JSON.stringify(statuses)};\n`,
    );
    writeFileSync(
      join(data, "beta-exams.json"),
      JSON.stringify({ exams: beta }),
    );
    writeFileSync(
      join(data, "retiring-exams.json"),
      JSON.stringify({ exams: retiring }),
    );
  }
  const offer = (repo, slug, lines) => {
    mkdirSync(join(repo, "src/content/docs/vouchers"), { recursive: true });
    writeFileSync(
      join(repo, "src/content/docs/vouchers", `${slug}.mdx`),
      `---\ntitle: The ${slug} offer\n${lines.join("\n")}\n---\n\nText.\n`,
    );
  };

  test("launches, betas and retirements are recorded while the badge says so", () => {
    const f = fixture();
    statusFixture(
      f.repo,
      {
        azure: { "AZ-401": { text: "BETA" }, "AZ-800": { text: "RETIRING" } },
        github: { "GH-600": { text: "NEW", since: "2026-09-24" } },
      },
      {
        beta: [{ code: "AZ-401", betaStart: "2026-10-14" }],
        retiring: [{ code: "AZ-800", retirementDate: SUNDAY }],
      },
    );
    const first = run(f.repo, { TODAY: SUNDAY });
    assert.equal(first.status, 0, first.stderr);
    assert.equal(first.outputs.published, "true");
    const beta = { type: "beta-exam", code: "AZ-401", date: "2026-10-14" };
    const launch = { type: "new-exam", code: "GH-600", date: "2026-09-24" };
    assert.deepEqual(readTracker(f.publications).exams, [beta, launch]);

    // the beta is over, the other badge has expired and gone, and one exam has retired
    statusFixture(
      f.repo,
      {
        azure: {
          "AZ-401": { text: "NEW", since: SUNDAY },
          "AZ-800": { text: "RETIRED" },
        },
      },
      { retiring: [{ code: "AZ-800", retirementDate: SUNDAY }] },
    );
    const later = run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(later.status, 0, later.stderr);
    assert.deepEqual(readTracker(f.publications).exams, [
      { type: "new-exam", code: "AZ-401", date: SUNDAY },
      { type: "retired-exam", code: "AZ-800", date: SUNDAY },
      beta,
      launch,
    ]);
    const again = run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(again.outputs.published, "false", "nothing new, no commit");
  });

  test("offers are recorded with their day, and marked when they are over", () => {
    const f = fixture();
    offer(f.repo, "round", [
      'voucherCategory: "100%"',
      `lastUpdated: ${dayStr(-10)}`,
      `voucherEnds: ${SUNDAY}`,
    ]);
    offer(f.repo, "standing", ['voucherCategory: "50%"']);
    offer(f.repo, "paused", [`lastUpdated: ${dayStr(-10)}`]);
    offer(f.repo, "soon", [
      'voucherCategory: "50%"',
      `lastUpdated: ${dayStr(-10)}`,
      `voucherStarts: ${WEDNESDAY}`,
    ]);
    assert.equal(run(f.repo, { TODAY: SUNDAY }).status, 0);
    const round = {
      id: "round",
      date: dayStr(-10),
      title: "The round offer",
    };
    assert.deepEqual(readTracker(f.publications).offers, [round]);

    const soon = { id: "soon", date: dayStr(-10), title: "The soon offer" };
    assert.equal(run(f.repo, { TODAY: WEDNESDAY }).status, 0);
    assert.deepEqual(readTracker(f.publications).offers, [
      { ...round, ended: true },
      soon,
    ]);

    // the page of the round is deleted, and a new round comes under the same name
    rmSync(join(f.repo, "src/content/docs/vouchers/round.mdx"));
    assert.equal(run(f.repo, { TODAY: WEDNESDAY }).outputs.published, "false");
    offer(f.repo, "round", [
      'voucherCategory: "100%"',
      `lastUpdated: ${WEDNESDAY}`,
    ]);
    assert.equal(run(f.repo, { TODAY: WEDNESDAY }).status, 0);
    assert.deepEqual(readTracker(f.publications).offers, [
      { ...round, date: WEDNESDAY },
      { ...round, ended: true },
      soon,
    ]);
  });
});

describe("the credential notices", () => {
  /** A scratch repo with the Learn trackers and the page of AB-210 committed; its news baseline is that commit. */
  function newsFixture() {
    const f = fixture();
    const write = (name, data) =>
      writeFileSync(
        join(f.repo, "src/data_files", `${name}.json`),
        JSON.stringify(data),
      );
    write("applied-skills-cache", { active: [], new: [], retiring: [] });
    write("learn-courses", { courses: [] });
    write("retiring-exams", { exams: [] });
    write("learn-content-watch", {
      courses: [],
      practiceAssessments: [{ code: "AB-210", state: "unknown" }],
    });
    mkdirSync(join(f.repo, "src/content/docs/aibusiness"));
    /** Commit the page of AB-210 with the given cards; the commit's sha. */
    const page = (...cards) => {
      writeFileSync(
        join(f.repo, "src/content/docs/aibusiness/AB-210.mdx"),
        PAGE(...cards),
      );
      sh(f.repo, ["add", "src/content", "src/data_files"]);
      sh(f.repo, ["commit", "-qm", "page"]);
      return sh(f.repo, ["rev-parse", "HEAD"]).trim();
    };
    // the publications tracker stays out of the commits, as in the other tests
    writeFileSync(
      join(f.repo, ".gitignore"),
      "src/data_files/rss-publications.json\n",
    );
    const newsSha = page(
      `{/* ${CARD("Microsoft Learn Practice Assessment", "https://x/")} */}\n`,
    );
    const tracker = readTracker(f.publications);
    writeFileSync(
      f.publications,
      JSON.stringify({
        resourceSha: tracker.resourceSha,
        newsSha,
        newsDay: SATURDAY,
        notices: [],
        digests: [],
        articles: [],
      }),
    );
    return { ...f, page, newsSha };
  }

  test("a practice assessment is announced on the day its card is on the exam page, once", () => {
    const f = newsFixture();
    assert.equal(run(f.repo, { TODAY: WEDNESDAY }).outputs.published, "false");
    const sha = f.page(
      CARD(
        "Microsoft Learn Practice Assessment (AI Skills Navigator)",
        "https://aiskillsnavigator.microsoft.com/assessment/7",
      ),
    );
    const result = run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(result.status, 0, result.stderr);
    const tracker = readTracker(f.publications);
    assert.deepEqual(tracker.notices, [
      {
        id: "assessment:AB-210",
        date: WEDNESDAY,
        title: "Exam AB-210: the free practice assessment is available",
        url: "/certs/aibusiness/ab-210/",
        category: "Resources",
      },
    ]);
    assert.equal(tracker.newsSha, sha);
    assert.equal(tracker.newsDay, WEDNESDAY);
    // the card is replaced, with a run in between
    f.page();
    run(f.repo, { TODAY: FAR_AHEAD });
    f.page(CARD("Microsoft Learn Practice Assessment", "https://x/"));
    run(f.repo, { TODAY: FAR_AHEAD });
    assert.equal(readTracker(f.publications).notices.length, 1);
  });

  test("a retirement that is moved leaves one notice, with the new day", () => {
    const f = newsFixture();
    const retires = (retirementDate) => {
      writeFileSync(
        join(f.repo, "src/data_files/retiring-exams.json"),
        JSON.stringify({
          exams: [{ area: "aibusiness", code: "AB-210", retirementDate }],
        }),
      );
      f.page(CARD(`Until ${retirementDate}`, "https://x/"));
    };
    const titles = () =>
      readTracker(f.publications).notices.map(
        ({ date, title }) => `${date} ${title}`,
      );
    retires("2027-06-30");
    run(f.repo, { TODAY: WEDNESDAY });
    assert.deepEqual(titles(), [
      `${WEDNESDAY} Exam AB-210 retires on June 30, 2027`,
    ]);
    retires("2027-09-30");
    run(f.repo, { TODAY: FAR_AHEAD });
    assert.deepEqual(titles(), [
      `${FAR_AHEAD} Exam AB-210 now retires on September 30, 2027`,
    ]);
  });

  test("a video of an official channel stands under the day that the channel says now", () => {
    const f = newsFixture();
    const feeds = join(f.repo, "feeds");
    const collected = (published) => {
      mkdirSync(join(feeds, "1"), { recursive: true });
      writeFileSync(
        join(feeds, "1", "official-videos.json"),
        JSON.stringify([
          {
            channelId: [...channels][0][0],
            videos: [{ id: "abcdefghijk", title: "AB-210 course", published }],
          },
        ]),
      );
    };
    const article = () => readTracker(f.publications).articles[0];
    const env = { TODAY: WEDNESDAY, OFFICIAL_VIDEO_DIR: feeds };
    collected(`${SUNDAY}T00:00:00Z`);
    run(f.repo, env);
    assert.equal(article().date, SUNDAY);
    collected(`${SATURDAY}T00:00:00Z`);
    run(f.repo, env);
    assert.deepEqual([article().date, article().firstDate], [SATURDAY, SUNDAY]);
  });

  test("the comparison starts anew with each digest, so it is never much older than a week", () => {
    const f = newsFixture();
    const sha = f.page(CARD("New video", "https://example.org/video"));
    run(f.repo, { TODAY: WEDNESDAY });
    assert.equal(readTracker(f.publications).newsSha, f.newsSha);
    run(f.repo, { TODAY: SUNDAY });
    const tracker = readTracker(f.publications);
    assert.equal(tracker.digests.length, 1);
    assert.deepEqual([tracker.newsSha, tracker.newsDay], [sha, SUNDAY]);
    assert.deepEqual(tracker.notices, []);
  });
});

after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
