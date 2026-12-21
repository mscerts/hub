import type { RegisteredTool, ToolResult } from "../protocol.ts";
import type { ContentBundle, MapCertification } from "../types.ts";

// The hub's Certification Poster (https://msfthub.com/certs/guide/certification-poster/) as tools: every
// certification the hub covers, what it needs, what it counts toward and what usually comes next.

const MAP_URL = "https://msfthub.com/certs/guide/certification-poster/";
const TIERS = [
  "fundamentals",
  "associate",
  "specialty",
  "business",
  "expert",
] as const;

function json(data: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

function notFound(msg: string): ToolResult {
  return { content: [{ type: "text", text: msg }], isError: true };
}

/** A certification by its slug, one of its exam codes, or its name ("Azure Administrator"). */
export function findCertification(
  certifications: MapCertification[],
  query: string,
): MapCertification | undefined {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return undefined;
  const live = [...certifications].sort(
    (a, b) =>
      Number(a.retired) - Number(b.retired) || a.exams.length - b.exams.length,
  );
  return (
    live.find((cert) => cert.slug === wanted) ??
    live.find((cert) =>
      cert.exams.some((exam) => exam.code.toLowerCase() === wanted),
    ) ??
    live.find(
      (cert) =>
        cert.name.toLowerCase() === wanted ||
        cert.title.toLowerCase() === wanted,
    ) ??
    live.find((cert) => cert.title.toLowerCase().includes(wanted))
  );
}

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
        description:
          "List the Microsoft certifications on msfthub's Certification Poster, with their tier " +
          "and exams. Filter by tier or by a word of the name; retired ones are left out unless asked.",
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
                "A word of the certification's name, e.g. 'Azure' or 'Security'",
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
            .filter((cert) =>
              words.every((word) => cert.title.toLowerCase().includes(word)),
            )
            .map(summary),
        });
      },
    },

    // ── msfthub_get_certification_path ───────────────────────────────────────
    {
      definition: {
        name: "msfthub_get_certification_path",
        description:
          "Get a Microsoft certification's place on msfthub's Certification Poster: its exams and their " +
          "status, the certifications it needs first, the Expert certifications it counts toward, its " +
          "replacement if it is retiring, and what usually comes next (from the Certification Roadmap). " +
          "Pass an exam code ('AZ-104'), a certification name or its slug.",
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
        const cert = findCertification(certifications, String(certification));
        if (!cert)
          return notFound(
            `Certification '${certification}' not found. Use msfthub_list_certifications to see them.`,
          );
        return json({
          slug: cert.slug,
          name: cert.title,
          tier: cert.tier,
          area: cert.column,
          ...(cert.retired ? { retired: true } : {}),
          ...(cert.learnUrl ? { learnUrl: cert.learnUrl } : {}),
          map: `${MAP_URL}#${cert.slug}`,
          roles: cert.roles,
          exams: cert.exams,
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
