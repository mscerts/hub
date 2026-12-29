#!/usr/bin/env node
/**
 * Pause the Data Days voucher page once its offer has ended.
 *
 * Data Days comes back every few months with new dates, exams and request forms,
 * but the page keeps one address (/certs/vouchers/datadays/). Between two rounds
 * it follows the "Paused offers" convention of AGENTS.md > Voucher Pages: the
 * page stays as a record, leaves the voucher index, the landing page and the
 * sidebar, and says that nothing new is planned. This script does that on the
 * first UTC day after `voucherEnds`, so nobody has to remember it.
 *
 * What a pause does to src/content/docs/vouchers/datadays.mdx:
 *   - removes voucherCategory, voucherEnds, voucherStarts, reviewBy, linkedExam
 *     (a page without voucherCategory is on no list and is not reviewed; the
 *     sidebar entry drops out by itself, see isVoucherListed);
 *   - replaces the description, adds "(Ended)" to the title and sets lastUpdated
 *     to today;
 *   - puts a :::caution with the end date under the imports;
 *   - removes the request buttons and cards of the closed forms (CLOSED_HREFS),
 *     and a CardGrid left empty by that.
 * The rest of the page stays: it is the record of the round that ended.
 *
 * A page that has a voucherCategory but neither a voucherEnds nor a future
 * voucherStarts would never be paused: that is reported as a problem, not
 * guessed at.
 *
 * Env (all optional): PAGE_FILE, TODAY (YYYY-MM-DD), GITHUB_OUTPUT, ERROR_FILE.
 * Writes the GITHUB_OUTPUT keys `paused` (true when the page was rewritten) and
 * `pause_problem` (true when the page needs a human; the message is in
 * ERROR_FILE). Exit code 1 only when the page cannot be read.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The request forms of a round: once the offer has ended, a button to them misleads. */
export const CLOSED_HREFS = [
  "https://aka.ms/dd/cert100",
  "https://aka.ms/dd/cert50",
];

export const PAUSED_DESCRIPTION =
  "The Microsoft Data Days exam voucher offer has ended and no new round is announced yet. This page will be updated if Data Days vouchers return.";

/** What the title of a paused page ends with: a search result or a browser tab shows nothing else of the page. */
export const ENDED = "(Ended)";

const FIELDS_TO_REMOVE = [
  "voucherCategory",
  "voucherEnds",
  "voucherStarts",
  "reviewBy",
  "linkedExam",
];

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** 2026-12-10 -> "December 10, 2026". */
export function longDate(day) {
  const [year, month, date] = day.split("-").map(Number);
  return `${MONTHS[month - 1]} ${date}, ${year}`;
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---/;

/** A frontmatter date as YYYY-MM-DD: bare, quoted or a midnight UTC timestamp, as the site schema reads it. */
function readDay(frontmatter, field) {
  const match = new RegExp(
    `^${field}:\\s*["']?(\\d{4}-\\d{2}-\\d{2})(?:T00:00:00(?:\\.0+)?Z)?["']?\\s*$`,
    "m",
  ).exec(frontmatter);
  return match?.[1];
}

/**
 * What the page is: `listed` (it has a voucherCategory), `ends` (voucherEnds),
 * `starts` (voucherStarts), `invalid` (a date field that is not a day).
 */
export function readOffer(text) {
  const frontmatter = FRONTMATTER.exec(text)?.[1];
  if (frontmatter === undefined) return null;
  const present = (field) => new RegExp(`^${field}:`, "m").test(frontmatter);
  const invalid = ["voucherEnds", "voucherStarts"].filter(
    (field) => present(field) && !readDay(frontmatter, field),
  );
  return {
    listed: present("voucherCategory"),
    ends: readDay(frontmatter, "voucherEnds"),
    starts: readDay(frontmatter, "voucherStarts"),
    invalid,
  };
}

/** What a run decides: `pause`, `fine` (nothing to do) or `problem` with the reason. */
export function decide(text, today) {
  const offer = readOffer(text);
  if (!offer) return { action: "problem", why: "the page has no frontmatter" };
  if (!offer.listed) return { action: "fine", why: "the page is paused" };
  if (offer.invalid.length > 0) {
    return {
      action: "problem",
      why: `${offer.invalid.join(" and ")} is not a day written as YYYY-MM-DD`,
    };
  }
  if (offer.starts && offer.starts > today && !offer.ends) {
    return { action: "fine", why: "the offer has not started yet" };
  }
  if (!offer.ends) {
    return {
      action: "problem",
      why: "the page has a voucherCategory but no voucherEnds, so the offer would never be paused: set voucherEnds to the last day of the offer, or reviewBy if Microsoft names no end date and pause the page by hand when it is over",
    };
  }
  if (offer.ends >= today)
    return { action: "fine", why: `the offer runs until ${offer.ends}` };
  return { action: "pause", ends: offer.ends };
}

/** A title line of the frontmatter with "(Ended)" at the end, once, inside its quotes when it has some. */
const endedTitle = (line) =>
  line.includes(ENDED)
    ? line
    : line.replace(/^(title:\s*(["']?).*?)(\2\s*)$/, `$1 ${ENDED}$3`);

/** The text of the page with a paused offer: the frontmatter, the caution and the closed request links. */
export function pausePage(text, { today, ends }) {
  const match = FRONTMATTER.exec(text);
  if (!match) throw new Error("the page has no frontmatter");
  const lines = match[1].split(/\r?\n/);
  const kept = lines
    .filter(
      (line) =>
        !FIELDS_TO_REMOVE.some((field) => line.startsWith(`${field}:`)) &&
        !line.startsWith("lastUpdated:"),
    )
    .map((line) =>
      line.startsWith("description:")
        ? `description: "${PAUSED_DESCRIPTION}"`
        : line.startsWith("title:")
          ? endedTitle(line)
          : line,
    );
  kept.push(`lastUpdated: ${today}`);
  const frontmatter = `---\n${kept.join("\n")}\n---`;

  let body = text.slice(match[0].length);
  // The request buttons and cards of the closed forms.
  for (const href of CLOSED_HREFS) {
    const escaped = href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    body = body
      .replace(
        new RegExp(
          `[ \\t]*<LinkButton\\b[^>]*\\bhref="${escaped}"[^>]*>[\\s\\S]*?</LinkButton>[ \\t]*\\r?\\n?`,
          "g",
        ),
        "",
      )
      .replace(
        new RegExp(
          `[ \\t]*<LinkCard\\b[^>]*\\bhref="${escaped}"[^>]*/>[ \\t]*\\r?\\n?`,
          "g",
        ),
        "",
      );
  }
  body = body.replace(/[ \t]*<CardGrid>\s*<\/CardGrid>[ \t]*\r?\n?/g, "");

  const caution = [
    ":::caution",
    `This offer has ended. Data Days voucher requests closed on ${longDate(ends)}, and no new round is announced yet. This page will be updated if Data Days vouchers return. Everything below describes the round that ended.`,
    ":::",
  ].join("\n");
  const imports = [...body.matchAll(/^import .*$/gm)].at(-1);
  if (imports) {
    const at = imports.index + imports[0].length;
    body = `${body.slice(0, at)}\n\n${caution}${body.slice(at)}`;
  } else {
    body = `\n\n${caution}\n${body}`;
  }
  return `${frontmatter}${body.replace(/\n{3,}/g, "\n\n")}`;
}

function run(env = process.env) {
  const file =
    env.PAGE_FILE ?? join(root, "src/content/docs/vouchers/datadays.mdx");
  const today = env.TODAY ?? new Date().toISOString().slice(0, 10);
  const githubOutput = env.GITHUB_OUTPUT ?? join(tmpdir(), "github-output");
  const errorFile =
    env.ERROR_FILE ?? join(tmpdir(), "data-days-pause-error.md");
  const output = (key, value) =>
    appendFileSync(githubOutput, `${key}=${value}\n`);

  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    console.error(`Cannot read ${file}: ${error.message}`);
    process.exit(1);
  }
  const crlf = text.includes("\r\n");
  const decision = decide(text.replace(/\r\n/g, "\n"), today);
  output("paused", "false");
  output("pause_problem", "false");
  if (decision.action === "problem") {
    writeFileSync(
      errorFile,
      `The Data Days page needs a human: ${decision.why}.\n\nFile: ${file}\n`,
    );
    output("pause_problem", "true");
    console.warn(`Data Days page: ${decision.why}`);
    return;
  }
  if (decision.action === "fine") {
    console.log(`Data Days page: nothing to do (${decision.why}).`);
    return;
  }
  const paused = pausePage(text.replace(/\r\n/g, "\n"), {
    today,
    ends: decision.ends,
  });
  writeFileSync(file, crlf ? paused.replace(/\n/g, "\r\n") : paused);
  output("paused", "true");
  console.log(
    `Data Days page paused: the offer ended on ${decision.ends} (UTC today is ${today}).`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  run();
