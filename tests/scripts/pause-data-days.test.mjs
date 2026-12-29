// Pause Data Days: the decision, the rewrite of the page (on a fixture and on a
// copy of the real page), the script in a child process, and the facts about the
// real page that make the automation work.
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
import test, { after } from "node:test";
import {
  CLOSED_HREFS,
  ENDED,
  PAUSED_DESCRIPTION,
  decide,
  longDate,
  pausePage,
  readOffer,
} from "../../scripts/pause-data-days.mjs";
import { isVoucherListed } from "../../src/utils/voucher-upcoming.mjs";

const root = resolve(import.meta.dirname, "../..");
const script = join(root, "scripts", "pause-data-days.mjs");
const realPage = readFileSync(
  join(root, "src/content/docs/vouchers/datadays.mdx"),
  "utf8",
).replace(/\r\n/g, "\n");

const scratch = [];
after(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
});
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "pause-data-days-"));
  scratch.push(dir);
  return dir;
};

const page = (frontmatter, body = "") =>
  `---\ntitle: Data Days\ndescription: "Old text."\n${frontmatter}---\n${body}`;

test("a long date reads like the rest of the site", () => {
  assert.equal(longDate("2026-12-10"), "December 10, 2026");
  assert.equal(longDate("2027-01-05"), "January 5, 2027");
});

test("the page is read: category, end, start, and a date that is not a day", () => {
  const offer = readOffer(
    page(
      'voucherCategory: "100%"\nvoucherEnds: 2026-12-10\nvoucherStarts: "2026-11-02"\n',
    ),
  );
  assert.deepEqual(offer, {
    listed: true,
    ends: "2026-12-10",
    starts: "2026-11-02",
    invalid: [],
  });
  // a midnight timestamp is the same day, as in the site schema
  assert.equal(
    readOffer(
      page('voucherCategory: "50%"\nvoucherEnds: 2026-12-10T00:00:00Z\n'),
    ).ends,
    "2026-12-10",
  );
  assert.deepEqual(
    readOffer(page('voucherCategory: "50%"\nvoucherEnds: soon\n')).invalid,
    ["voucherEnds"],
  );
  assert.equal(readOffer("no frontmatter"), null);
});

test("the decision: the end day is still live, the day after is the pause", () => {
  const live = page('voucherCategory: "100%"\nvoucherEnds: 2026-12-10\n');
  assert.equal(decide(live, "2026-12-09").action, "fine");
  assert.equal(decide(live, "2026-12-10").action, "fine");
  assert.deepEqual(decide(live, "2026-12-11"), {
    action: "pause",
    ends: "2026-12-10",
  });
});

test("the decision: a paused page, an upcoming one and a page nobody can pause", () => {
  assert.equal(decide(page(""), "2026-12-11").action, "fine");
  const upcoming = page('voucherCategory: "100%"\nvoucherStarts: 2027-03-01\n');
  assert.equal(decide(upcoming, "2026-12-11").action, "fine");
  // started and no end: it would never be paused
  assert.equal(decide(upcoming, "2027-03-02").action, "problem");
  const noEnd = decide(page('voucherCategory: "100%"\n'), "2026-12-11");
  assert.equal(noEnd.action, "problem");
  assert.match(noEnd.why, /no voucherEnds/);
  assert.equal(
    decide(page('voucherCategory: "100%"\nvoucherEnds: soon\n'), "2026-12-11")
      .action,
    "problem",
  );
  assert.equal(decide("no frontmatter", "2026-12-11").action, "problem");
});

const BODY = `
import { LinkButton, LinkCard, CardGrid } from "@components/docs";

<LinkButton href="https://aka.ms/dd/cert100" variant="primary" target="_blank">
  Request a 100% voucher
</LinkButton>
<LinkButton href="https://example.com/keep" variant="primary" target="_blank">
  Keep me
</LinkButton>

## Steps

<CardGrid>
  <LinkCard
    title="Request a 100% exam voucher"
    href="https://aka.ms/dd/cert100"
    target="_blank"
    description="DP-600."
  />
  <LinkCard title="Request a 50% exam voucher" href="https://aka.ms/dd/cert50" target="_blank"/>
</CardGrid>

<CardGrid>
  <LinkCard title="Terms" href="https://aka.ms/dd/cert100/terms" target="_blank" />
  <LinkCard title="Request" href="https://aka.ms/dd/cert100" target="_blank" />
</CardGrid>

Closing text.
`;
const FIXTURE = page(
  'voucherCategory: "100%"\nlastUpdated: 2026-11-02\nvoucherEnds: 2026-12-10\nreviewBy: 2027-01-01\nlinkedExam: DP-600\n',
  BODY,
);

test("a pause rewrites the frontmatter, adds the caution, drops the closed request links and the grid they leave empty", () => {
  const paused = pausePage(FIXTURE, {
    today: "2026-12-11",
    ends: "2026-12-10",
  });
  const frontmatter = /^---\n([\s\S]*?)\n---/.exec(paused)[1];
  for (const field of [
    "voucherCategory",
    "voucherEnds",
    "reviewBy",
    "linkedExam",
  ])
    assert.doesNotMatch(frontmatter, new RegExp(`^${field}:`, "m"));
  assert.match(frontmatter, /^title: Data Days \(Ended\)$/m);
  assert.ok(frontmatter.includes(`description: "${PAUSED_DESCRIPTION}"`));
  assert.match(frontmatter, /^lastUpdated: 2026-12-11$/m);
  assert.equal(frontmatter.match(/^lastUpdated:/gm).length, 1);

  // the caution sits under the imports
  assert.match(
    paused,
    /import \{[^}]*\} from "@components\/docs";\n\n:::caution\nThis offer has ended\. Data Days voucher requests closed on December 10, 2026,/,
  );
  // the request buttons and cards are gone, the rest stays
  for (const href of CLOSED_HREFS) {
    assert.doesNotMatch(
      paused,
      new RegExp(`href="${href.replace(/\./g, "\\.")}"`),
    );
  }
  assert.match(paused, /example\.com\/keep/);
  assert.match(
    paused,
    /aka\.ms\/dd\/cert100\/terms/,
    "the terms link is not a closed form",
  );
  assert.doesNotMatch(
    paused,
    /Request a 100% voucher|Request a 50% exam voucher/,
  );
  assert.match(paused, /Closing text\./);
  // the first grid had only closed forms: it goes; the second keeps its terms card
  assert.equal(paused.match(/<CardGrid>/g).length, 1);
  assert.equal(paused.match(/<\/CardGrid>/g).length, 1);
  assert.ok(!/\n{3,}/.test(paused), "no run of blank lines");
});

test("the title says once that the offer has ended, also a quoted one", () => {
  const title = (line) =>
    /^title:.*$/m.exec(
      pausePage(FIXTURE.replace("title: Data Days", line), {
        today: "2026-12-11",
        ends: "2026-12-10",
      }),
    )[0];
  assert.equal(
    title('title: "Data Days: AI @ Work"'),
    'title: "Data Days: AI @ Work (Ended)"',
  );
  assert.equal(title("title: 'Data Days'  "), "title: 'Data Days (Ended)'  ");
  assert.equal(title("title: Data Days (Ended)"), "title: Data Days (Ended)");
});

test("the real page's title says that the offer has ended while it is paused, and only then", () => {
  const title = /^title:.*$/m.exec(realPage)[0];
  assert.equal(title.includes(ENDED), !readOffer(realPage).listed, title);
});

test("a paused page is not paused again", () => {
  const paused = pausePage(FIXTURE, {
    today: "2026-12-11",
    ends: "2026-12-10",
  });
  assert.deepEqual(decide(paused, "2026-12-12"), {
    action: "fine",
    why: "the page is paused",
  });
});

test("the real page pauses cleanly: caution, no closed request links, nothing else lost", () => {
  const offer = readOffer(realPage);
  // The page is either live with an end day, or already paused, or upcoming: never stuck.
  assert.notEqual(
    decide(realPage, "2099-01-01").action,
    "problem",
    "datadays.mdx has a voucherCategory but no voucherEnds: the pause could never run",
  );
  if (!offer.listed) return; // already paused: nothing more to prove
  const paused = pausePage(realPage, {
    today: "2099-01-01",
    ends: offer.ends ?? "2099-01-01",
  });
  assert.match(paused, /:::caution\nThis offer has ended\./);
  for (const href of CLOSED_HREFS)
    assert.ok(!paused.includes(`href="${href}"`), `${href} is still linked`);
  // the schedule, the terms and the study material stay
  assert.match(paused, /## Data Days schedule/);
  assert.match(paused, /aka\.ms\/dd\/cert100\/terms/);
  assert.match(paused, /## Study materials for the exams/);
  assert.ok(
    !/<CardGrid>\s*<\/CardGrid>/.test(paused),
    "no empty CardGrid is left behind",
  );
  assert.equal(
    (paused.match(/<CardGrid>/g) ?? []).length,
    (paused.match(/<\/CardGrid>/g) ?? []).length,
  );
  assert.equal(decide(paused, "2099-01-02").action, "fine");
});

function runScript(dir, file, env = {}) {
  const result = spawnSync(process.execPath, [script], {
    env: {
      ...process.env,
      GITHUB_ACTIONS: "",
      PAGE_FILE: file,
      GITHUB_OUTPUT: join(dir, "output"),
      ERROR_FILE: join(dir, "error.md"),
      ...env,
    },
    encoding: "utf8",
  });
  const read = (name) => {
    try {
      return readFileSync(join(dir, name), "utf8");
    } catch {
      return null;
    }
  };
  return {
    code: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    output: read("output"),
    error: read("error.md"),
  };
}

test("the script pauses a page the day after its end, once, and leaves other days alone", () => {
  const dir = tempDir();
  const file = join(dir, "datadays.mdx");
  writeFileSync(file, FIXTURE);

  let result = runScript(dir, file, { TODAY: "2026-12-10" });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.output, /paused=false/);
  assert.equal(readFileSync(file, "utf8"), FIXTURE, "untouched on the end day");

  rmSync(join(dir, "output"), { force: true });
  result = runScript(dir, file, { TODAY: "2026-12-11" });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.output, /paused=true/);
  const after = readFileSync(file, "utf8");
  assert.match(after, /This offer has ended/);
  assert.doesNotMatch(after, /^voucherCategory:/m);

  rmSync(join(dir, "output"), { force: true });
  result = runScript(dir, file, { TODAY: "2026-12-12" });
  assert.match(result.output, /paused=false/);
  assert.equal(readFileSync(file, "utf8"), after, "paused once");
});

test("the script keeps CRLF line endings of a page", () => {
  const dir = tempDir();
  const file = join(dir, "datadays.mdx");
  writeFileSync(file, FIXTURE.replace(/\n/g, "\r\n"));
  const result = runScript(dir, file, { TODAY: "2026-12-11" });
  assert.equal(result.code, 0, result.stderr);
  const after = readFileSync(file, "utf8");
  assert.ok(after.includes("\r\n") && !/[^\r]\n/.test(after));
});

test("the script reports a page it cannot pause, writes nothing, and fails only for a page it cannot read", () => {
  const dir = tempDir();
  const file = join(dir, "datadays.mdx");
  const stuck = page('voucherCategory: "100%"\n', BODY);
  writeFileSync(file, stuck);
  const result = runScript(dir, file, { TODAY: "2026-12-11" });
  assert.equal(result.code, 0);
  assert.match(result.output, /pause_problem=true/);
  assert.match(result.error, /no voucherEnds/);
  assert.equal(readFileSync(file, "utf8"), stuck);

  const missing = runScript(dir, join(dir, "nope", "datadays.mdx"));
  assert.equal(missing.code, 1);
  mkdirSync(join(dir, "nope"), { recursive: true });
});

test("the sidebar lists an offer only while its page has a voucherCategory", () => {
  const dir = tempDir();
  const folder = join(dir, "src", "content", "docs", "vouchers");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "live.mdx"), page('voucherCategory: "100%"\n'));
  writeFileSync(join(folder, "paused.mdx"), page(""));
  assert.equal(isVoucherListed("live", dir), true);
  assert.equal(isVoucherListed("paused", dir), false);
  assert.equal(
    isVoucherListed("missing", dir),
    true,
    "a page that cannot be read stays listed",
  );
  // the real page and the real sidebar agree
  assert.equal(
    isVoucherListed("datadays", root),
    /^voucherCategory:/m.test(/^---\n([\s\S]*?)\n---/.exec(realPage)[1]),
  );
  const sidebar = readFileSync(
    join(root, "src/data_files/docs-sidebar.ts"),
    "utf8",
  );
  assert.match(sidebar, /isVoucherListed\("datadays"\)/);
});
