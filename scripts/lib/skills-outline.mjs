// The exam skills outline of an exam that has no study guide on Microsoft Learn (the Microsoft Office Specialist
// exams, MO-xxx): a PDF that Microsoft links from the exam's Learn page as "Download exam skills outline" or "Exam
// <CODE> skills outline". The outline lists the same things as the "Skills measured" section of a study guide, so
// it is turned into the same lines (docs/study-guide-changes.md, "The data"): the New Exam Monitor tracks it, the
// history records it and the Study Guide Changes page shows it like any study guide.
//
// The PDFs Microsoft publishes are Word documents with this layout: a title in large type ("Exam MO-310: Microsoft
// PowerPoint (Microsoft 365 Apps) - Skills Measured", over one or two lines), then each skill group with its weight
// ("Manage presentations (20-25%)"), its subgroups and their bulleted tasks. An outline has no date.

import { createHash } from "node:crypto";
import { BULLET, pdfLines } from "./pdf-text.mjs";

const TITLE_MIN_SIZE = 20;
const GROUP = /^(.+?)\s*\((\d+)\s*[-–—]\s*(\d+)\s*%\)$/;

const collapse = (text) => String(text).replace(/\s+/g, " ").trim();

/**
 * The link to the skills outline on an exam's (or its certification's) Learn page: the first PDF link whose text
 * says "skills outline". An address that names another exam's code is still returned: the parser finds out that it
 * is not this exam's outline and says so.
 */
export function skillsOutlineLink(
  html,
  baseUrl = "https://learn.microsoft.com/",
) {
  for (const m of String(html).matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const href = m[1].match(/\bhref\s*=\s*"([^"]+)"/i)?.[1];
    const text = collapse(m[2].replace(/<[^>]+>/g, " "));
    if (!href || !/skills outline/i.test(text)) continue;
    let url;
    try {
      url = new URL(href.replace(/&amp;/g, "&"), baseUrl);
    } catch {
      continue;
    }
    if (/^https?:$/.test(url.protocol) && /\.pdf$/i.test(url.pathname))
      return url.href;
  }
  return null;
}

/**
 * The lines of an outline from the text lines of its PDF ([{ text, size, x, bullet }], scripts/lib/pdf-text.mjs).
 * Returns what parseStudyGuide returns for a study guide: { ok, reason, name, headingName, updatedAt, missing,
 * lines, hash }.
 */
export function parseSkillsOutline(pdf, code) {
  const all = pdf.filter((line) => line.text);
  const titleLines = [];
  while (all.length && all[0].size >= TITLE_MIN_SIZE)
    titleLines.push(all.shift().text);
  const title = collapse(titleLines.join(" "));
  const named = title.match(
    new RegExp(
      `^Exam\\s+${code.replace(/-/g, "\\-")}\\s*:?\\s+(.+?)\\s*[-–—]\\s*Skills Measured$`,
      "i",
    ),
  );

  const groups = [];
  let subgroup = null;
  let task = null;
  let taskX = null;
  for (const line of all) {
    const text = collapse(line.text);
    const group = !line.bullet && text.match(GROUP);
    if (group) {
      groups.push({
        title: collapse(group[1]),
        from: group[2],
        to: group[3],
        subgroups: [],
      });
      subgroup = task = null;
      continue;
    }
    const current = groups.at(-1);
    if (!current) continue;
    if (line.bullet) {
      if (!subgroup) {
        subgroup = { title: "", tasks: [] };
        current.subgroups.push(subgroup);
      }
      // A line with more than one bullet holds more than one task.
      for (const part of text.split(BULLET).map(collapse).filter(Boolean)) {
        task = { text: part };
        subgroup.tasks.push(task);
      }
      taskX = line.x;
      continue;
    }
    if (task && taskX !== null && line.x > taskX + 4) {
      // A task that wraps: its next line starts under the task's text, right of the bullet.
      task.text = collapse(`${task.text} ${text}`);
      continue;
    }
    if (subgroup && !subgroup.tasks.length && !task) {
      // A subgroup title that wraps onto a second line.
      subgroup.title = collapse(`${subgroup.title} ${text}`);
      continue;
    }
    subgroup = { title: text, tasks: [] };
    current.subgroups.push(subgroup);
    task = null;
  }

  const lines = [];
  if (groups.length) {
    lines.push("## Skills measured", "### Skills at a glance");
    for (const g of groups) lines.push(`- ${g.title} (${g.from}–${g.to}%)`);
    for (const g of groups) {
      lines.push(`### ${g.title} (${g.from}–${g.to}%)`);
      for (const s of g.subgroups) {
        if (s.title) lines.push(`#### ${s.title}`);
        for (const t of s.tasks) lines.push(`- ${t.text}`);
      }
    }
  }

  let reason = "";
  if (!named)
    reason = `not the skills outline of ${code}${title ? ` (its title is "${title}")` : ""}`;
  else if (!groups.length) reason = "found no skill group with a weight";
  else if (groups.some((g) => !g.subgroups.some((s) => s.tasks.length)))
    reason = "a skill group has no tasks";
  return {
    ok: reason === "",
    reason,
    name: named ? collapse(named[1]) : "",
    headingName: "",
    updatedAt: "",
    missing: reason === "" ? ["updates"] : ["updates", "skills"],
    lines,
    hash:
      reason === ""
        ? createHash("sha256").update(lines.join("\n")).digest("hex")
        : null,
  };
}

/** parseSkillsOutline over the bytes of the PDF. A file that is not a readable PDF gives { ok: false }. */
export function readSkillsOutline(bytes, code) {
  let lines;
  try {
    lines = pdfLines(bytes);
  } catch (error) {
    return parseFailure(`the PDF could not be read (${error.message})`);
  }
  if (!lines.length) return parseFailure("no text found in the PDF");
  return parseSkillsOutline(lines, code);
}

const parseFailure = (reason) => ({
  ok: false,
  reason,
  name: "",
  headingName: "",
  updatedAt: "",
  missing: ["updates", "skills"],
  lines: [],
  hash: null,
});
