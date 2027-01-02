import type { RegisteredTool } from "../protocol.ts";
import { skillsChangeOn } from "../skills-change.ts";
import type { ContentBundle, MapCertification } from "../types.ts";
import { LIST_HELP } from "./exams.ts";
import { aboutFormerExam, docUrl, json, notFound } from "./shared.ts";

// The hub's Certification Poster (https://msfthub.com/certs/guide/certification-poster/) as tools: every
// certification the hub covers, what it needs, what it counts toward and what usually comes next.

const MAP_URL = docUrl("guide/certification-poster");
const TIERS = [
  "fundamentals",
  "associate",
  "specialty",
  "business",
  "expert",
] as const;

/** A question without the word "exam" in front of a code: "Exam AZ-104" -> "AZ-104". */
const withoutExam = (query: string): string =>
  query.trim().replace(/^exam\s+/i, "");

/**
 * The certifications a question can mean: the one with that slug, exam code ("AZ-104", "az104", "Exam AZ-104") or
 * name, otherwise every one whose name has it as it stands ("Azure Administrator") or, without one, all its words
 * (retired ones only when no other has them).
 */
export function matchCertifications(
  certifications: MapCertification[],
  query: string,
): MapCertification[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return [];
  const live = [...certifications].sort(
    (a, b) =>
      Number(a.retired) - Number(b.retired) || a.exams.length - b.exams.length,
  );
  const bare = (code: string) => code.toLowerCase().replace(/[\s-]/g, "");
  const code = bare(withoutExam(wanted));
  const exact =
    live.find((cert) => cert.slug === wanted) ??
    live.find((cert) => cert.exams.some((exam) => bare(exam.code) === code)) ??
    live.find(
      (cert) =>
        cert.name.toLowerCase() === wanted ||
        cert.title.toLowerCase() === wanted,
    );
  if (exact) return [exact];
  const having = (parts: string[]) => {
    const named = live.filter((cert) =>
      parts.every((part) => cert.title.toLowerCase().includes(part)),
    );
    const open = named.filter((cert) => !cert.retired);
    return open.length ? open : named;
  };
  const phrase = having([wanted]);
  return phrase.length ? phrase : having(wanted.split(/\s+/));
}

/** How many certifications an answer names when a name fits several. */
const NAMED = 10;

const summary = (cert: MapCertification) => ({
  slug: cert.slug,
  name: cert.title,
  tier: cert.tier,
  exams: cert.exams.map((exam) => exam.code),
  ...(cert.retired ? { retired: true } : {}),
});

export function certificationTools(bundle: ContentBundle): RegisteredTool[] {
  const certifications = bundle.certifications ?? [];
  const bySlug = new Map(certifications.map((cert) => [cert.slug, cert]));
  // an exam of the map names its page, which knows of a coming change of its skills
  const pages = new Map(
    bundle.docs.map((doc) => [docUrl(doc.slug), doc]),
  );
  const withSkillsChange = (exam: MapCertification["exams"][number]) => {
    const page = pages.get(exam.url);
    return page ? { ...exam, ...skillsChangeOn(page) } : exam;
  };
  const named = (slugs: string[]) =>
    slugs
      .map((slug) => bySlug.get(slug))
      .filter((cert): cert is MapCertification => Boolean(cert))
      .map(summary);
  return [
    // ── msfthub_list_certifications ──────────────────────────────────────────
    {
      definition: {
        name: "msfthub_list_certifications",
        title: "List Microsoft certifications",
        description:
          "List the Microsoft certifications on msfthub's Certification Poster, with their tier " +
          "and exams. Filter by tier, by words of the name or by an exam code; retired ones are left " +
          "out unless asked.",
        inputSchema: {
          type: "object",
          properties: {
            tier: {
              type: "string",
              enum: [...TIERS],
              description:
                "fundamentals | associate | specialty | business | expert",
            },
            query: {
              type: "string",
              description:
                "Words of the certification's name or an exam code, e.g. 'Azure', 'Security' or 'AZ-104'",
            },
            includeRetired: {
              type: "boolean",
              description: "Also list certifications Microsoft retired",
            },
          },
        },
      },
      handler({ tier, query, includeRetired }) {
        const words = String(query ?? "")
          .toLowerCase()
          .split(/\s+/)
          .filter(Boolean);
        return json({
          map: MAP_URL,
          certifications: certifications
            .filter((cert) => includeRetired === true || !cert.retired)
            .filter((cert) => !tier || cert.tier === tier)
            .filter((cert) => {
              const text = [cert.title, ...cert.exams.map((exam) => exam.code)]
                .join(" ")
                .toLowerCase();
              return words.every((word) => text.includes(word));
            })
            .map(summary),
        });
      },
    },

    // ── msfthub_get_certification_path ───────────────────────────────────────
    {
      definition: {
        name: "msfthub_get_certification_path",
        title: "Prerequisites and next steps of a certification",
        description:
          "Get a Microsoft certification's place on msfthub's Certification Poster: its exams and their " +
          "status, the certifications it needs first, the Expert certifications it counts toward, its " +
          "replacement if it is retiring, and what usually comes next (from the Certification Roadmap). " +
          "Pass an exam code ('AZ-104'), a certification name or its slug. " +
          "For an exam that has retired or was renamed, the answer can be what became of it. " +
          LIST_HELP,
        inputSchema: {
          type: "object",
          properties: {
            certification: {
              type: "string",
              description:
                "Exam code, certification name or slug, e.g. 'AZ-104' or 'Azure Administrator'",
            },
          },
          required: ["certification"],
        },
      },
      handler({ certification }) {
        const wanted = String(certification);
        const found = matchCertifications(certifications, wanted);
        const [cert] = found;
        if (!cert)
          return (
            aboutFormerExam(bundle, withoutExam(wanted)) ??
            notFound(
              `Certification '${wanted}' not found. Use msfthub_list_certifications to see them.`,
            )
          );
        if (found.length > 1) {
          const names = found
            .slice(0, NAMED)
            .map(
              (item) =>
                `${item.title} (${item.exams.map((exam) => exam.code).join(", ")})`,
            )
            .join("; ");
          const more = found.length - NAMED;
          return notFound(
            `'${wanted}' fits several certifications: ${names}${more > 0 ? `; and ${more} more` : ""}. Pass an exam code.`,
          );
        }
        return json({
          slug: cert.slug,
          name: cert.title,
          tier: cert.tier,
          area: cert.column,
          ...(cert.retired ? { retired: true } : {}),
          ...(cert.learnUrl ? { learnUrl: cert.learnUrl } : {}),
          map: `${MAP_URL}#${cert.slug}`,
          roles: cert.roles,
          exams: cert.exams.map(withSkillsChange),
          prerequisites: cert.prerequisites.length
            ? {
                need: cert.prerequisitesAll ? "all of" : "one of",
                certifications: named(cert.prerequisites),
              }
            : null,
          countsToward: named(cert.qualifiesToward),
          replacedBy: named(cert.replacedBy),
          partnerDesignations: cert.partnerDesignations,
          nextSteps: cert.nextSteps.map((stage) => ({
            stage: stage.label,
            ...(stage.level ? { level: stage.level } : {}),
            ...(stage.summary ? { why: stage.summary } : {}),
            certifications: named(stage.certifications),
            ...(stage.notes ? { notes: stage.notes } : {}),
            ...(stage.interests ? { interests: stage.interests } : {}),
            ...(stage.takeFirst ? { takeFirst: stage.takeFirst } : {}),
          })),
        });
      },
    },
  ];
}
