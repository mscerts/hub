// The relationships file (src/data_files/cert-relations.json) is edited by hand and drives the next steps of the
// Certification Roadmap, the Certification Poster, the MCP worker and the mega diagram. These tests keep its
// shape right, so a typo fails here instead of quietly dropping a step from the pages. What the steps mean for
// the pages (levels, advice, Expert prerequisites) is tested in cert-roadmap.test.mjs and cert-poster.test.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { certPosterOverlay } from "../../src/data_files/cert-poster-overlay.mjs";
import { posterColumn } from "../../src/utils/cert-poster.mjs";
import { loadCertPoster } from "../../src/utils/cert-poster-data.mjs";
import { RELATION_LEVELS } from "../../src/utils/cert-relations.mjs";

const root = resolve(import.meta.dirname, "../..");
const file = JSON.parse(
  readFileSync(join(root, "src/data_files/cert-relations.json"), "utf8"),
);
const certifications = loadCertPoster(root).certifications;
const bySlug = new Map(certifications.map((cert) => [cert.slug, cert]));
const examCodes = new Set(
  certifications.flatMap((cert) => cert.exams.map((exam) => exam.code)),
);
const codesOf = (slug) =>
  bySlug
    .get(slug)
    .exams.map((exam) => exam.code)
    .join("/");
const EXAM_CODE = /\b[A-Z]{2}-\d{3}\b/g;
const FIELDS = new Set([
  "pair",
  "from",
  "to",
  "level",
  "reverseLevel",
  "mutual",
  "interest",
  "text",
  "rank",
  "after",
  "caution",
  "advice",
  "unreviewed",
]);

/** Every relationship that breaks `check`, by its pair label, with what `check` says about it. */
const broken = (check) =>
  file.relations.flatMap((rel) => {
    const problem = check(rel);
    return problem ? [`${rel.pair}: ${problem}`] : [];
  });

test("the file has its levels, rules and areas", () => {
  assert.deepEqual(
    Object.keys(file.levels).map(Number),
    RELATION_LEVELS,
    "levels 1 to 5",
  );
  const filled = (value) => typeof value === "string" && value.trim() !== "";
  for (const [level, def] of Object.entries(file.levels)) {
    for (const field of ["name", "meaning"])
      assert.ok(filled(def[field]), `level ${level} has a ${field}`);
    // the sentence that opens the level's stage, for one step and for several
    assert.ok(
      filled(def.lead?.one) && filled(def.lead?.plural),
      `level ${level} has a lead for one step and for several`,
    );
  }
  assert.equal(file.rules?.expert?.caution, "firm");
  assert.ok(file.rules.expert.text.trim());
  // an area's gateway and exceptions are exams on the map, and the area is a poster column
  const columns = new Set(
    certifications.map((cert) => posterColumn(cert, certPosterOverlay)),
  );
  for (const [column, area] of Object.entries(file.areas)) {
    assert.ok(columns.has(column), `${column} is a poster column`);
    assert.ok(examCodes.has(area.gateway), `${column}: ${area.gateway}`);
    for (const code of area.exceptions ?? [])
      assert.ok(examCodes.has(code), `${column}: exception ${code}`);
    assert.ok(area.text?.trim(), `${column} explains its gateway`);
  }
});

test("each relationship links two certifications of the map once, with a label that names them", () => {
  assert.deepEqual(
    broken((rel) => {
      const unknown = Object.keys(rel).filter((key) => !FIELDS.has(key));
      if (unknown.length) return `unknown field ${unknown.join(", ")}`;
      if (!bySlug.has(rel.from)) return `from "${rel.from}" is not on the map`;
      if (!bySlug.has(rel.to)) return `to "${rel.to}" is not on the map`;
      if (rel.from === rel.to) return "links a certification to itself";
      const label = `${codesOf(rel.from)} → ${codesOf(rel.to)}`;
      return rel.pair === label ? "" : `the label should be "${label}"`;
    }),
    [],
  );
  // one relationship per pair, whichever way it is written: a two-way one covers the way back
  const seen = new Map();
  const twice = [];
  for (const rel of file.relations) {
    const key = [rel.from, rel.to].sort().join(" ");
    if (seen.has(key)) twice.push(`${seen.get(key)} and ${rel.pair}`);
    else seen.set(key, rel.pair);
  }
  assert.deepEqual(twice, []);
});

test("levels, two-way fields and ranks are valid", () => {
  assert.deepEqual(
    broken((rel) => {
      if (!RELATION_LEVELS.includes(rel.level)) return `level ${rel.level}`;
      if (rel.mutual !== undefined && rel.mutual !== true)
        return "mutual is true or left out";
      if (rel.reverseLevel !== undefined) {
        if (!rel.mutual) return "reverseLevel on a one-way relationship";
        if (!RELATION_LEVELS.includes(rel.reverseLevel))
          return `reverseLevel ${rel.reverseLevel}`;
        // reverseLevel is only for a way back that differs
        if (rel.reverseLevel === rel.level)
          return "reverseLevel equals level: leave it out";
      }
      if (
        rel.rank !== undefined &&
        !(Number.isInteger(rel.rank) && rel.rank > 0)
      )
        return `rank ${rel.rank}`;
      if (rel.unreviewed !== undefined && rel.unreviewed !== true)
        return "unreviewed is true or left out";
      return "";
    }),
    [],
  );
});

test("texts and interests read as visitor text and name only exams the hub knows", () => {
  assert.deepEqual(
    broken((rel) => {
      if (typeof rel.text !== "string" || rel.text.trim().length < 40)
        return "the text is missing or too short";
      if (rel.text !== rel.text.trim()) return "the text has spaces around it";
      // the pages show the text, so it does not speak of the mega diagram's drawing
      const drawing = rel.text.match(/\b(tiles?|(this|the|two-way) line)\b/i);
      if (drawing) return `the text says "${drawing[0]}"`;
      const unknown = (rel.text.match(EXAM_CODE) ?? []).filter(
        (code) => !examCodes.has(code),
      );
      if (unknown.length) return `the text names ${unknown.join(", ")}`;
      // shown as "Interest: <interest>." before the text; "" is none
      if (typeof rel.interest !== "string") return "interest is a string";
      for (const part of rel.interest ? rel.interest.split(" / ") : [])
        if (!part.trim() || part !== part.trim() || /[.:]$/.test(part))
          return `interest "${rel.interest}"`;
      if (rel.interest.includes(" / ") && !rel.mutual)
        return "an interest with a way back (A / B) on a one-way relationship";
      return "";
    }),
    [],
  );
});

test("advice names exams of the map and says how strongly", () => {
  assert.deepEqual(
    broken((rel) => {
      if (rel.after === undefined)
        return rel.caution !== undefined || rel.advice !== undefined
          ? "caution or advice without after"
          : "";
      if (!Array.isArray(rel.after)) return "after is a list of exam codes";
      const unknown = rel.after.filter((code) => !examCodes.has(code));
      if (unknown.length) return `after names ${unknown.join(", ")}`;
      if (rel.after.length === 0)
        return rel.caution !== undefined || rel.advice !== undefined
          ? "caution or advice with an empty after"
          : "";
      if (!["soft", "firm"].includes(rel.caution))
        return `caution "${rel.caution}" (soft or firm)`;
      if (
        rel.advice !== undefined &&
        !(typeof rel.advice === "string" && rel.advice.trim())
      )
        return "advice is a sentence";
      return "";
    }),
    [],
  );
});

test("every live certification of the map has a relationship", () => {
  // a certification whose every exam is retiring is on its way out and needs none
  const used = new Set(file.relations.flatMap((rel) => [rel.from, rel.to]));
  assert.deepEqual(
    certifications
      .filter(
        (cert) =>
          !cert.retired &&
          !cert.exams.every((exam) => exam.status === "RETIRING") &&
          !used.has(cert.slug),
      )
      .map((cert) => `${cert.slug} (${codesOf(cert.slug)})`),
    [],
  );
});
