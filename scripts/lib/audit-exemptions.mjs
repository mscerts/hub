/**
 * Exam pages that the Missing Resources Audit (scripts/audit-missing-resources.mjs)
 * leaves out of a list on purpose, each with the reason. An exempt exam is not
 * written to src/data_files/missing-resources.json for that resource type, so the
 * list only holds gaps that someone can still fill. tests/scripts/audit-exemptions.test.mjs
 * keeps every exemption true: the exam page exists, and the exam still lacks the
 * resource (an exemption for an exam that has since got one must be removed).
 * Imports nothing.
 */

// Resource type (the key of the JSON) -> exam code -> why it has no such resource.
export const EXEMPT = Object.freeze({
  "Exam Labs": Object.freeze({
    "MO-110":
      "Microsoft Office Specialist exam: the skills are practised in the Office app itself and Microsoft publishes no labs for it, so the office area has no lab pages by design (checked 2026-12-10)",
    "MO-111":
      "Microsoft Office Specialist exam: the skills are practised in the Office app itself and Microsoft publishes no labs for it, so the office area has no lab pages by design (checked 2026-12-10)",
    "MO-210":
      "Microsoft Office Specialist exam: the skills are practised in the Office app itself and Microsoft publishes no labs for it, so the office area has no lab pages by design (checked 2026-12-10)",
    "MO-211":
      "Microsoft Office Specialist exam: the skills are practised in the Office app itself and Microsoft publishes no labs for it, so the office area has no lab pages by design (checked 2026-12-10)",
    "MO-220":
      "Microsoft Office Specialist exam: the skills are practised in the Office app itself and Microsoft publishes no labs for it, so the office area has no lab pages by design (checked 2026-12-27)",
    "MO-230":
      "Microsoft Office Specialist exam: the skills are practised in the Office app itself and Microsoft publishes no labs for it, so the office area has no lab pages by design (checked 2026-12-27)",
    "MO-240":
      "Microsoft Office Specialist exam: the skills are practised in the Office app itself and Microsoft publishes no labs for it, so the office area has no lab pages by design (checked 2026-12-27)",
    "MO-310":
      "Microsoft Office Specialist exam: the skills are practised in the Office app itself and Microsoft publishes no labs for it, so the office area has no lab pages by design (checked 2026-12-10)",
  }),
  "GitHub Labs": Object.freeze({
    "AB-100":
      "design/architect-tier exam with no lab page by design (docs/pages/labs.md)",
    "AZ-305":
      "design/architect-tier exam with no lab page by design; its repository holds case studies, linked from the exam page",
    "AB-731":
      "no-code leadership exam; no lab repository found (checked 2026-10-16)",
    "AZ-401":
      "its course has no lab repository yet; the exercises of the course are on the Microsoft Learn tab (checked 2026-12-30). The Lab Repo Check reports the repository when it appears",
    "AZ-700":
      "the course repository's exercises are the Learn exercise units that wrap them, already on the Microsoft Learn tab; its 17 instructor demos (Instructions/Demos) are not on Learn, and the maintainers decided not to list them (2026-10-16)",
    "DP-750":
      "the course repository's labs are the Learn exercise units that wrap them, already on the Microsoft Learn tab (checked 2026-10-16)",
    "AI-901":
      "the labs of mslearn-ai-fundamentals and mslearn-ai-concepts are the Learn exercise units that wrap them (each unit opens the lab through a go.microsoft.com link), all on the Microsoft Learn tab; the GitHub cards were replaced by them on 2026-10-21 (docs/pages/labs.md > Lab Page Workflow)",
    "AB-730":
      "the four labs of AB-730-AI-business-professional are the Learn exercise units that open them, already on the Microsoft Learn tab (checked 2026-12-26)",
    "AI-200":
      "the labs of mslearn-azure-ai that fit the exam are the Learn exercise units that open them, already on the Microsoft Learn tab (checked 2026-12-26)",
    "DP-420":
      "all 89 labs of dp-420-cosmos-db-dev are opened by the Learn exercise units on the Microsoft Learn tab, the setup pages too (checked 2026-12-26)",
    "DP-800":
      "the eleven labs of mslearn-sql-developer are the Learn exercise units that open them, already on the Microsoft Learn tab (checked 2026-12-26)",
    "DP-900":
      "the six labs of DP-900T00A-Azure-Data-Fundamentals are the Learn exercise units that open them, already on the Microsoft Learn tab (checked 2026-12-26)",
    "PL-300":
      "the labs of PL-300-Microsoft-Power-BI-Data-Analyst are the Learn exercise units that open them, already on the Microsoft Learn tab; its instructor demos (Instructions/Demos) are not on Learn and are not listed, like those of AZ-700 (checked 2026-12-26)",
    "MO-110":
      "Microsoft Office Specialist exam: the skills are practised in the Office app itself and Microsoft publishes no labs for it, so the office area has no lab pages by design (checked 2026-12-10)",
    "MO-111":
      "Microsoft Office Specialist exam: the skills are practised in the Office app itself and Microsoft publishes no labs for it, so the office area has no lab pages by design (checked 2026-12-10)",
    "MO-210":
      "Microsoft Office Specialist exam: the skills are practised in the Office app itself and Microsoft publishes no labs for it, so the office area has no lab pages by design (checked 2026-12-10)",
    "MO-211":
      "Microsoft Office Specialist exam: the skills are practised in the Office app itself and Microsoft publishes no labs for it, so the office area has no lab pages by design (checked 2026-12-10)",
    "MO-220":
      "Microsoft Office Specialist exam: the skills are practised in the Office app itself and Microsoft publishes no labs for it, so the office area has no lab pages by design (checked 2026-12-27)",
    "MO-230":
      "Microsoft Office Specialist exam: the skills are practised in the Office app itself and Microsoft publishes no labs for it, so the office area has no lab pages by design (checked 2026-12-27)",
    "MO-240":
      "Microsoft Office Specialist exam: the skills are practised in the Office app itself and Microsoft publishes no labs for it, so the office area has no lab pages by design (checked 2026-12-27)",
    "MO-310":
      "Microsoft Office Specialist exam: the skills are practised in the Office app itself and Microsoft publishes no labs for it, so the office area has no lab pages by design (checked 2026-12-10)",
  }),
  "Microsoft ESI": Object.freeze({
    "AB-210":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "AB-250":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "AB-410":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "AB-900":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "AZ-120":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "AZ-140":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "AZ-900":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "DP-420":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "GH-100":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "GH-500":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "MB-230":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "MB-310":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "MB-330":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "MD-102":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "MS-700":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "MS-721":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "SC-100":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
    "SC-900":
      "the maintainer checked ESI by hand and it has no training for this exam (2026-11-02)",
  }),
});

/**
 * Does the lab page (comments already stripped) have a Microsoft GitHub tab with a card in it?
 * With the exam's `code`, a card titled with another exam's code (`MB-330: Case Study 1`, a lab
 * kept from the predecessor) is not the exam's own lab and does not count, like the borrowed
 * buttons of an exam page.
 */
export function hasGithubLabsTab(labText, code) {
  const tab = labText.match(
    /<TabItem label="Microsoft GitHub"[^>]*>([\s\S]*?)<\/TabItem>/,
  );
  if (!tab) return false;
  for (const card of tab[1].matchAll(/<LinkCard\b[^>]*?\btitle="([^"]*)"/g)) {
    const borrowed = card[1].trim().match(/^([A-Z]{2,3}-\d{3}):\s/)?.[1];
    if (!code || !borrowed || borrowed === code) return true;
  }
  return false;
}

/** Is this exam left out of the list of this resource type on purpose? */
export function isExempt(key, code) {
  return Object.hasOwn(EXEMPT[key] ?? {}, code);
}
