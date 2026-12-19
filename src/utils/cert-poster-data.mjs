// The certification poster built from the repository's files, for code that runs in Node and reads
// the files itself (the Certification Roadmap and the tests). The poster page builds the same map
// from Astro's content collections (src/components/CertificationPoster.astro); both read the same
// data, so both give the same map.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EXAM_AREAS } from "../../scripts/lib/areas.mjs";
import { certPosterOverlay } from "../data_files/cert-poster-overlay.mjs";
import { visibleExamStatuses } from "../data_files/exam-status.mjs";
import { certificationRequirements } from "../data_files/related-certs.ts";
import { buildCertPoster, partnerDesignations } from "./cert-poster.mjs";

/**
 * The hub's exam pages, as the site's collections give them: code -> { area, archived, name }.
 * Archived pages first, so a live page of the same exam wins; drafts are left out. An archived
 * page has no examName: its description names the exam ("Historical study materials for Exam
 * AZ-204: Developing Solutions for Microsoft Azure, retired July 31, 2026.").
 */
export function hubPages(root = process.cwd()) {
  const pages = new Map();
  for (const [base, archived] of [
    ["src/content/archive", true],
    ["src/content/docs", false],
  ])
    for (const area of EXAM_AREAS) {
      const dir = join(root, base, area);
      if (!existsSync(dir)) continue;
      for (const file of readdirSync(dir)) {
        const match = file.match(/^([A-Za-z]{2,3}-\d{3,4})\.mdx$/);
        if (!match) continue;
        const source = readFileSync(join(dir, file), "utf8");
        if (/^draft:\s*true\s*$/m.test(source)) continue;
        const examName = source.match(/^examName:\s*"?(.*?)"?\s*$/m)?.[1];
        const described = source
          .match(/^description:\s*"?(.*?)"?\s*$/m)?.[1]
          ?.match(
            /\bExam [A-Z]{2,3}-\d{3,4}:\s*(.+?)(?:,\s*retired\b|\.$)/,
          )?.[1];
        pages.set(match[1].toUpperCase(), {
          area,
          archived,
          name: examName ?? (archived ? (described ?? "") : ""),
        });
      }
    }
  return pages;
}

/** buildCertPoster over the repository's files: { certifications, unplaced, problems }. */
export function loadCertPoster(root = process.cwd()) {
  const readJson = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));
  return buildCertPoster({
    tracker: readJson("src/data_files/learn-exams.json"),
    pages: hubPages(root),
    statuses: visibleExamStatuses(),
    retiring: readJson("src/data_files/retiring-exams.json").exams,
    retirements: readJson("src/data_files/retirement-schedule.json").rows,
    requirements: certificationRequirements,
    overlay: certPosterOverlay,
    partners: partnerDesignations(
      readFileSync(
        join(root, "src/content/docs/guide/partneremployees.mdx"),
        "utf8",
      ),
    ),
  });
}
