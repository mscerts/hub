// The few facts about certifications that the certification poster cannot read
// from src/data_files/learn-exams.json (written by the New Exam Monitor).
// Edited by hand; src/utils/cert-poster.mjs reads it and
// tests/scripts/cert-poster.test.mjs fails for a slug or an exam code here that
// does not exist. Checked against Microsoft Learn on 2026-12-10.
export const certPosterOverlay = Object.freeze({
  // The exams of a certification, replacing what the tracker lists: only for the two
  // Office Specialist certifications earned by collecting others, whose Learn pages the
  // monitor reads as one exam each. They list only the exams the hub covers (the Office
  // 2019 ones are named in their note), and not the Excel exams for a job (MO-220, MO-230
  // and MO-240), which Learn does not count toward them (checked 2026-12-27).
  exams: Object.freeze({
    "microsoft-office-specialist-associate-m365-apps": [
      "MO-110",
      "MO-210",
      "MO-310",
    ],
    "microsoft-office-specialist-expert-m365-apps": ["MO-111", "MO-211"],
  }),

  // A tier other than the one Learn's type and level give. Learn files the
  // GitHub certifications as "fundamentals" at the intermediate level, which would
  // make them Associate. The maintainers put every GitHub role-based certification
  // in Specialty, as Microsoft's own poster does (decided 2026-12-21); GH-900 stays in
  // Fundamentals. GH-700 is one of them: Learn names business roles for it, but it is
  // a fairly technical exam between GH-900 and GH-300, not a Business one.
  tiers: Object.freeze({
    "github-administration": "specialty",
    "github-actions": "specialty",
    "github-copilot": "specialty",
    "github-advanced-security": "specialty",
    "agentic-ai-developer": "specialty",
    "agentic-ai-business-professional": "specialty",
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
    // Azure AI Cloud Developer Associate (AI-200): mainly Azure developer work (containers, data
    // services, messaging, Functions), next to AZ-104 rather than in the Azure AI column
    // (maintainers, 2026-12-18)
    "azure-ai-cloud-developer-associate": "azure-infrastructure",
  }),

  // A certification that belongs to two neighbouring columns: its tile sits across the line between
  // them, under the tiles of both. The maintainers' placement (2026-12-10; AB-650 and DP-420 2026-12-11).
  posterBridges: Object.freeze({
    // Agentic DevOps Engineer Expert (AZ-401): Azure DevOps with AI agents
    "agentic-devops-engineer-expert": ["azure-infrastructure", "azure-ai"],
    // SQL AI Developer Associate (DP-800): AI-enabled database solutions
    "developing-ai-enabled-database-solutions": ["azure-ai", "azure-data"],
    // Azure Cosmos DB AI Developer Associate (DP-420): AI apps on Azure Cosmos DB
    "azure-cosmos-db-developer-specialty": ["azure-ai", "azure-data"],
    // Microsoft 365 and AI Services Administrator Associate (AB-650): Microsoft 365 administration
    // with Copilot and agents
    "ai-services-administrator-associate": ["microsoft365", "aibusiness"],
  }),

  // A certification placed right after another one in its cell, whatever the order of their exam
  // codes: AI-200 (Azure AI Cloud Developer Associate) follows AZ-104 (Azure Administrator
  // Associate) in the Azure Infrastructure column (maintainers, 2026-12-18).
  posterAfter: Object.freeze({
    "azure-ai-cloud-developer-associate": "azure-administrator",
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
  // exams. The Office 2019 exams that count too have no certification on the poster; the notes below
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
      "Pass three exams in different programs, at least one of them a Microsoft 365 Apps exam. The Office 2019 exams MO-100, MO-200, MO-300 and MO-400 count too; the Excel exams for a job (MO-220, MO-230 and MO-240) do not.",
    "microsoft-office-specialist-expert-m365-apps":
      "Earn the Microsoft Office Specialist: Associate (Microsoft 365 Apps) certification, then pass two Expert exams in different programs, at least one of them a Microsoft 365 Apps exam. The Office 2019 exams MO-101 and MO-201 count too.",
  }),
  // What a certification is about, where its name alone would mislead: the diagram's explanation of a
  // next step says it instead of the generic "builds on" line.
  focus: Object.freeze({
    "azure-ai-cloud-developer-associate":
      "mostly an infrastructure certification, on the services that Azure applications run on (containers, data stores, messaging and monitoring), with AI features such as vector search",
    "azure-cosmos-db-developer-specialty":
      "mostly a data certification, on database development with Azure Cosmos DB, with AI features such as embeddings and vector search",
    "implementing-data-engineering-solutions-using-azure-databricks":
      "mostly a data certification, on data engineering with Azure Databricks",
    "developing-ai-enabled-database-solutions":
      "mostly a data certification, on database development with SQL, with AI features such as embeddings and vector search",
    // AB-100
    "agentic-ai-business-solutions-architect":
      "for solution architects, on designing and delivering AI-driven business solutions that transform business processes",
    // AB-210
    "d365-sales-ai-consultant-associate":
      "for people who design AI-enhanced sales solutions, on Dynamics 365 Sales, Copilot in Dynamics 365 Sales and agents",
    // AB-250
    "d365-contact-center-ai-engineer-associate":
      "for contact center engineers and functional consultants, on designing and supporting AI-powered contact centers in Dynamics 365 Contact Center",
    // AB-330
    "supply-chain-management-ai-consultant-associate":
      "for functional consultants, on implementing and managing supply chain processes in Dynamics 365 Supply Chain Management, including AI-enabled features",
    // AB-400
    "power-platform-developer-associate":
      "for developers, on designing, building and troubleshooting components that extend Power Platform with code and generative AI",
    // AB-410
    "intelligent-applications-builder-associate":
      "for people who build AI-powered solutions in Power Platform with Microsoft Copilot, agents and low-code tools",
    // AB-620
    "ai-agent-builder-associate":
      "for developers and advanced builders, on building, extending and integrating custom agents in Copilot Studio",
    // AB-650
    "ai-services-administrator-associate":
      "for administrators, on configuring, securing and governing Microsoft 365 tenants and their AI services, including Copilot and agents",
    // AB-730
    "ai-business-professional":
      "for business users, on using AI at work with tools like Microsoft 365 Copilot and pre-built agents, without building apps or writing code",
    // AB-731
    "ai-transformation-leader":
      "for business decision-makers, on spotting opportunities for AI transformation and planning AI adoption with Microsoft Copilot and Foundry Tools",
    // AB-900
    "copilot-and-agent-administration-fundamentals":
      "a fundamentals certification on Microsoft 365 Copilot and agent administration, for people who know Microsoft 365 and its admin centers",
    // AI-103
    "azure-ai-apps-and-agents-developer-associate":
      "for Azure AI engineers, on building, managing and deploying agents and AI solutions with Microsoft Foundry",
    // AI-300
    "operationalizing-machine-learning-and-generative-ai-solutions":
      "for engineers, on setting up infrastructure for machine learning operations (MLOps) and generative AI operations (GenAIOps) on Azure",
    // AI-500
    "multi-agent-ai-solutions-expert":
      "an expert certification, on designing, building and optimizing production-ready multi-agent AI systems",
    // AZ-104
    "azure-administrator":
      "for Azure administrators, on implementing, managing and monitoring an Azure environment, including networks, storage, compute, identity and security",
    // AZ-120
    "azure-for-sap-workloads-specialty":
      "a specialty for architects and engineers, on designing and managing the SAP landscape on Azure",
    // AZ-140
    "azure-virtual-desktop-specialty":
      "a specialty for server and desktop administrators, on managing Azure Virtual Desktop and remote apps for any device",
    // AZ-305
    "azure-solutions-architect":
      "for solutions architects, on designing cloud and hybrid solutions on Azure: compute, network, storage, monitoring and security",
    // AZ-401
    "agentic-devops-engineer-expert":
      "for developers and infrastructure administrators, on adding AI assistance to DevOps so software is delivered continuously and securely",
    // AZ-700
    "azure-network-engineer-associate":
      "for network engineers, on planning, implementing and managing Azure networking, from core networks and hybrid connectivity to network security",
    // AZ-802
    "windows-server-hybrid-administrator":
      "for administrators, on deploying, managing and troubleshooting Windows Server on premises, in the cloud or in hybrid setups",
    // DP-300
    "azure-database-administrator-associate":
      "for database administrators, on building and running database solutions on Azure SQL services and SQL Server",
    // DP-600
    "fabric-analytics-engineer-associate":
      "for analytics engineers, on designing, creating and managing semantic models, warehouses and lakehouses in Microsoft Fabric",
    // DP-700
    "fabric-data-engineer-associate":
      "for data engineers, on ingesting, transforming and orchestrating data with Microsoft Fabric",
    // GH-100
    "github-administration":
      "about administering GitHub Enterprise: identity and access, GitHub Actions and enterprise governance",
    // GH-200
    "github-actions":
      "about automating software development workflows with GitHub Actions, from creating workflows to running them securely at scale",
    // GH-300
    "github-copilot":
      "about using GitHub Copilot to improve development productivity, quality and security, including responsible AI use and prompt engineering",
    // GH-500
    "github-advanced-security":
      "about using GitHub Advanced Security to secure code, secrets and dependencies, and to triage and fix alerts",
    // GH-600
    "agentic-ai-developer":
      "for developers, on operating, supervising and governing AI agents inside software development workflows on GitHub",
    // GH-700
    "agentic-ai-business-professional":
      "for business roles such as product manager and business analyst, on creating, configuring and supervising agentic workflows on GitHub with GitHub Copilot: no application code, but hands-on GitHub configuration",
    // GH-900
    "github-foundations":
      "a fundamentals certification for non-developers, developers and all GitHub users, on Git and GitHub basics: repositories, collaboration, projects and security",
    // AI-901
    "azure-ai-fundamentals":
      "a fundamentals certification for people at the beginning of a career in AI solution development",
    // AZ-900
    "azure-fundamentals":
      "a fundamentals certification on cloud concepts in general and Microsoft Azure in particular, and a common starting point for a career in Azure",
    // DP-900
    "azure-data-fundamentals":
      "a fundamentals certification on core data concepts and the related Microsoft Azure data services",
    // SC-900
    "security-compliance-and-identity-fundamentals":
      "a fundamentals certification on the basics of security, compliance and identity across cloud-based and related Microsoft services",
    // AZ-400
    "devops-engineer":
      "for DevOps engineers, developers or infrastructure administrators, on enabling continuous delivery of value by working with people, processes and products",
    // MB-330
    "d365-functional-consultant-supply-chain-management":
      "for consultants who design solutions and configure Dynamics 365 Supply Chain Management to meet a customer's business requirements",
    // MB-500
    "d365-finance-and-operations-apps-developer-associate":
      "for developers, on implementing and extending finance and operations apps in Dynamics 365 to meet the requirements of a business",
    // MO-110, MO-210, MO-310
    "microsoft-office-specialist-associate-m365-apps":
      "earned by collecting the Word, Excel and PowerPoint Associate certifications, which together cover the core skills of Microsoft 365 Apps",
    // MO-111, MO-211
    "microsoft-office-specialist-expert-m365-apps":
      "earned by collecting the Associate certification and the Word Expert and Excel Expert certifications, which add the advanced skills of those apps",
    // MB-230
    "d365-functional-consultant-customer-service-v3":
      "for functional consultants with customer service expertise, on implementing Dynamics 365 Customer Service",
    // MB-310
    "d365-functional-consultant-financials":
      "for functional consultants, on turning business requirements into processes and solutions in Dynamics 365 Finance",
    // MB-800
    "d365-business-central-functional-consultant-associate":
      "for functional consultants, on implementing Dynamics 365 Business Central: configuring the core application, creating companies and migrating data",
    // MB-820
    "d365-business-central-developer-associate":
      "for developers, on designing, developing, testing and deploying solutions based on Dynamics 365 Business Central, including extensions",
    // MD-102
    "modern-desktop":
      "for endpoint administrators, on deploying and managing devices and apps in a Microsoft 365 tenant with Microsoft Intune",
    // MO-110
    "mos-word-associate-m365-apps":
      "for business users, on everyday Word skills: documents, text and paragraphs, tables and lists, references, graphics and collaboration",
    // MO-111
    "mos-word-expert-m365-apps":
      "the expert-level Word exam, on document options and settings, advanced editing and formatting, custom document elements and advanced Word features",
    // MO-210
    "mos-excel-associate-m365-apps":
      "for business users, on everyday Excel skills: worksheets and workbooks, cells and ranges, tables, formulas and functions, and charts",
    // MO-211
    "mos-excel-expert-m365-apps":
      "the expert-level Excel exam, on workbook options, managing and formatting data, advanced formulas and macros, and advanced charts and tables",
    // MO-220
    "mos-excel-for-accounting-associate":
      "for people who do accounting in Excel, on preparing data, trial balances, financial statements and their ratios, and routine work such as bank reconciliations, payroll and depreciation",
    // MO-230
    "mos-excel-for-business-finance-associate":
      "for people who do business finance in Excel, on analyzing variances, ratios, loans and investments, and on creating forecasts, projections and cash budgets",
    // MO-240
    "mos-excel-for-operational-management-associate":
      "for people who run operations with Excel, on cleaning data, planning and tracking work, managing supply chain, budgets and workforce, and reporting with PivotTables and dashboards",
    // MO-310
    "mos-powerpoint-associate-m365-apps":
      "for business users, on PowerPoint skills: presentations and slides, text, shapes and images, tables, charts and media, transitions and animations",
    // MS-700
    "m365-teams-administrator-associate":
      "for Teams administrators, on planning, implementing and managing collaboration and communication solutions with Microsoft Teams",
    // MS-721
    "m365-collaboration-communications-systems-engineer":
      "for engineers who plan, deploy and troubleshoot collaboration communication systems, such as Microsoft Teams Phone and Teams meetings",
    // PL-300
    "data-analyst-associate":
      "for data analysts, on delivering insights from data with clear visualizations in Power BI",
    // PL-900
    "power-platform-fundamentals":
      "a fundamentals certification on how Power Platform builds business solutions and uses data through Dataverse and connectors",
    // SC-100
    "cybersecurity-architect-expert":
      "for cybersecurity architects, on designing security solutions based on Zero Trust across identity, devices, data, AI, apps and infrastructure",
    // SC-200
    "security-operations-analyst":
      "for security operations analysts, on triaging and responding to incidents, hunting for threats and engineering detections",
    // SC-300
    "identity-and-access-administrator":
      "for identity and access administrators, on designing, implementing and operating identity and access management with Microsoft Entra",
    // SC-401
    "information-security-administrator":
      "for information security administrators, on protecting sensitive data in Microsoft 365 and AI services with Microsoft Purview",
    // SC-500
    "cloud-and-ai-security-engineer-associate":
      "for security engineers, on protecting systems and data across cloud and hybrid environments with security controls, including for AI workloads",
  }),
});
