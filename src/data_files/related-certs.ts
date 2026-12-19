// Official certification requirements, verified October 28, 2026 (AI-500: December 10, 2026).
// Every Expert's prerequisite is a certification that has to be held and active ("certification"):
// passing its exam is not enough once the certification has expired, and certifications change
// less often than their exams. AZ-401's announcement says "pass" one of the exams, and Learn's page
// lists no prerequisite yet; the maintainers decided on December 12, 2026 that it follows the same
// rule as every other Expert. "exam" stays supported for a requirement that really is a pass.
// PL-400 is now AB-400, earning the same Power Platform Developer certification.
/** One Expert certification's requirement: its prerequisites and what holding them means. */
type CertificationRequirement = {
  readonly expert: string;
  readonly prerequisites: readonly string[];
  readonly source: string;
  readonly kind: "certification" | "exam";
};

export const certificationRequirements: readonly CertificationRequirement[] = [
  {
    expert: "AZ-305",
    prerequisites: ["AZ-104"],
    source:
      "https://learn.microsoft.com/credentials/certifications/azure-solutions-architect/",
    kind: "certification",
  },
  {
    expert: "SC-100",
    prerequisites: ["SC-200", "SC-300", "SC-500"],
    source:
      "https://learn.microsoft.com/credentials/certifications/cybersecurity-architect-expert/",
    kind: "certification",
  },
  {
    expert: "MS-102",
    prerequisites: ["MD-102", "MS-700", "SC-300", "SC-401"],
    source:
      "https://learn.microsoft.com/credentials/certifications/m365-administrator-expert/",
    kind: "certification",
  },
  {
    expert: "AZ-400",
    prerequisites: ["AZ-104", "AZ-204"],
    source:
      "https://learn.microsoft.com/credentials/certifications/devops-engineer/",
    kind: "certification",
  },
  {
    expert: "AZ-401",
    prerequisites: ["AZ-104", "GH-300"],
    source:
      "https://techcommunity.microsoft.com/blog/skills-hub-blog/new-microsoft-certified-agentic-devops-engineer-expert/4528356",
    kind: "certification",
  },
  {
    expert: "AI-500",
    prerequisites: ["AI-103"],
    source:
      "https://learn.microsoft.com/credentials/certifications/multi-agent-ai-solutions-expert/",
    kind: "certification",
  },
  {
    expert: "AB-100",
    prerequisites: [
      "MB-330",
      "AB-400",
      "MB-230",
      "MB-310",
      "MB-500",
      "MB-800",
      "MB-820",
      "AI-300",
      "AI-103",
      "AB-620",
      "AB-210",
      "AB-410",
      "AB-250",
    ],
    source:
      "https://learn.microsoft.com/credentials/certifications/agentic-ai-business-solutions-architect/",
    kind: "certification",
  },
];
