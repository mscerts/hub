// The few facts about certifications that the certification map cannot read
// from src/data_files/learn-exams.json (written by the New Exam Monitor).
// Edited by hand; src/utils/cert-map.mjs reads it and
// tests/scripts/cert-map.test.mjs fails for a slug or an exam code here that
// does not exist. Checked against Microsoft Learn on 2026-12-10.
export const certMapOverlay = Object.freeze({
  // The exams of a certification, replacing what the tracker lists. The MOS
  // certification pages have no Pearson VUE link, so the monitor finds no exam
  // on most of them; the combined certifications list only the exams the hub
  // covers (the Office 2019 ones are named in their note).
  exams: Object.freeze({
    "mos-word-associate-m365-apps": ["MO-110"],
    "mos-word-expert-m365-apps": ["MO-111"],
    "mos-excel-associate-m365-apps": ["MO-210"],
    "mos-excel-expert-m365-apps": ["MO-211"],
    "mos-powerpoint-associate-m365-apps": ["MO-310"],
    "microsoft-office-specialist-associate-m365-apps": [
      "MO-110",
      "MO-210",
      "MO-310",
    ],
    "microsoft-office-specialist-expert-m365-apps": ["MO-111", "MO-211"],
  }),

  // A tier other than the one Learn's type and level give. Learn files the
  // GitHub certifications as "fundamentals" at the intermediate level; the hub
  // treats GH-700 as a Business exam (AGENTS.md > How to Prepare LinkCard).
  tiers: Object.freeze({
    "agentic-ai-business-professional": "business",
  }),

  // The poster column of a certification whose hub area is not its product. The AB exams are all in
  // the hub's AI Business area, but most of them certify one product family, as their titles and
  // Learn's product list say (checked 2026-12-10). AB-100, AB-730 and AB-731 span the families, and
  // AB-620 (AI Agent Builder) is about agents across them, so they stay in the AI Business column.
  posterColumns: Object.freeze({
    // Microsoft 365 Certified: Copilot and Agent Administration Fundamentals
    "copilot-and-agent-administration-fundamentals": "microsoft365",
    // Microsoft 365 and AI Services Administrator Associate
    "ai-services-administrator-associate": "microsoft365",
    // Power Platform Developer Associate (Dataverse, Power Apps)
    "power-platform-developer-associate": "power",
    // Intelligent Applications Builder Associate (Power Apps, Power Automate, Power BI, Power Pages)
    "intelligent-applications-builder-associate": "power",
    // Dynamics 365 Sales AI Consultant Associate
    "d365-sales-ai-consultant-associate": "dynamics",
    // Dynamics 365 Contact Center AI Engineer Associate
    "d365-contact-center-ai-engineer-associate": "dynamics",
    // Supply Chain Management AI Consultant Associate (Dynamics 365)
    "supply-chain-management-ai-consultant-associate": "dynamics",
  }),

  // A certification that belongs to two neighbouring columns: its tile sits across the line between
  // them, under the tiles of both. The maintainers' placement (2026-12-10; AB-650 and DP-420 2026-12-11).
  posterBridges: Object.freeze({
    // Agentic DevOps Engineer Expert (AZ-401): Azure DevOps with AI agents
    "agentic-devops-engineer-expert": ["azure-infrastructure", "azure-ai"],
    // Azure AI Cloud Developer Associate (AI-200): cloud apps with AI services
    "azure-ai-cloud-developer-associate": ["azure-infrastructure", "azure-ai"],
    // SQL AI Developer Associate (DP-800): AI-enabled database solutions
    "developing-ai-enabled-database-solutions": ["azure-ai", "azure-data"],
    // Azure Cosmos DB AI Developer Associate (DP-420): AI apps on Azure Cosmos DB
    "azure-cosmos-db-developer-specialty": ["azure-ai", "azure-data"],
    // Microsoft 365 and AI Services Administrator Associate (AB-650): Microsoft 365 administration
    // with Copilot and agents
    "ai-services-administrator-associate": ["microsoft365", "aibusiness"],
  }),

  // A poster row other than the one its tier gives (none today).
  posterRows: Object.freeze({}),

  // The exam that replaced a retired exam, for the retirements retiring-exams.json does not
  // cover (it holds the ones announced while the hub tracked them). Sources, checked 2026-12-11:
  // Microsoft Partner Center's July 2026 announcements (AZ-204, MB-280, AZ-500, PL-200) and the
  // Skills Hub announcement of AI-103 (AI-102). MB-240, PL-500 and PL-600 have no direct
  // replacement, so they are not listed. The poster draws a dashed arrow to the replacement.
  replacements: Object.freeze({
    "AI-102": "AI-103",
    "AZ-204": "AI-200",
    "AZ-500": "SC-500",
    "MB-280": "AB-210",
    "PL-200": "AB-410",
  }),
  // Certifications earned by collecting others, which related-certs.ts (keyed by exam code)
  // cannot say: all of them are needed, so the poster draws them as prerequisites. Microsoft Learn
  // (checked 2026-12-11): the Associate is earned with three exams in different programs (on the
  // map, the three single Associate certifications), the Expert with the Associate and two Expert
  // exams. The Office 2019 exams that count too have no certification on the map; the notes below
  // give the exact rules.
  prerequisiteCertifications: Object.freeze({
    "microsoft-office-specialist-associate-m365-apps": Object.freeze([
      "mos-word-associate-m365-apps",
      "mos-excel-associate-m365-apps",
      "mos-powerpoint-associate-m365-apps",
    ]),
    "microsoft-office-specialist-expert-m365-apps": Object.freeze([
      "microsoft-office-specialist-associate-m365-apps",
      "mos-word-expert-m365-apps",
      "mos-excel-expert-m365-apps",
    ]),
  }),
  // How a certification is earned when it is not "pass every exam listed".
  notes: Object.freeze({
    "microsoft-office-specialist-associate-m365-apps":
      "Pass three exams in different programs, at least one of them a Microsoft 365 Apps exam. The Office 2019 exams MO-100, MO-200, MO-300 and MO-400 count too.",
    "microsoft-office-specialist-expert-m365-apps":
      "Earn the Microsoft Office Specialist: Associate (Microsoft 365 Apps) certification, then pass two Expert exams in different programs, at least one of them a Microsoft 365 Apps exam. The Office 2019 exams MO-101 and MO-201 count too.",
  }),
});
