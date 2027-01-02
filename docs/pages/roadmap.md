# Certification Roadmap

_The rules for `/certs/guide/roadmap/`, and for the relationships between the certifications (`cert-relations.json`), which the certification poster, the Mega Diagram and the MCP server read too. Repo-wide rules live in [AGENTS.md](../../AGENTS.md)._

The roadmap is a step-by-step decision tree: one question per screen, answers lead to the next question or to the exams to take, each linked to its hub page.

## Files

| File | What it holds |
| --- | --- |
| `src/data_files/cert-roadmap.json` | Edited by hand: the questions, the answers and the results ("The data file" below) |
| `src/data_files/cert-relations.json` | Edited by hand: what comes after each certification ("What comes after an exam" below) |
| `src/content/docs/guide/roadmap.mdx`, `src/components/CertRoadmap.astro` | The page and its component |
| `src/components/CertRoadmapExamCard.astro` | One exam card. Its styles are classes in an unlayered `<style>` rather than utilities on each of the hundreds of cards, which keeps the page a quarter smaller |
| `src/utils/cert-roadmap.mjs` | The helpers that read the data file: `readRoadmap`, `roadmapProblems`, `roadmapOutline`, `resultStages`, `examTiers`, `activePrerequisitesMap`, `activeRoadmapStatuses`, `ROADMAP_STATUS_WORDS` |
| `src/utils/cert-roadmap-nav.mjs` | The rules the browser runs too: navigation, merging results, prerequisite sections, next-step tabs, the labels of a combined result. It imports nothing from node |
| `src/utils/cert-roadmap-one.mjs` | The route to one certification, derived from the learning plan |
| `src/utils/cert-relations.mjs` | The relationships as next steps by level (`examNextSteps`), which the poster reads too |

## The data file

Everything the roadmap says is data in `src/data_files/cert-roadmap.json`:

- `start` and `steps`: the questions. A step may set `multi: true` for several answers, with optional `exclusive: true` answers.
- `results`: what the questions lead to. Exam codes with a role of `start` or `optional`, and optionally a next step or a link. A result is titled with the name Microsoft Learn gives the certification of its last exam to start with (`withTitles`), so write a `title` only for a result that is not about one certification: a copied name would stay behind when Learn renames the certification.
- `nextStepButtons`: a button to a question, by exam code. The file has no `nextSteps`: they come from the relationships.
- `oneCertification`: what the route to one certification cannot derive ("The first question" below).

Rules for its content:

- The exam names, tiers and `BETA`/`NEW` labels come from the content, `learn-exams.json` and `exam-status.mjs`. Do not write them, or any other status that changes, into the data file: the component adds them.
- Keep summaries to what the exam page and Microsoft Learn say.
- At most 7 answers to a question about interests or a role (the questions of the held-certification planner list what exists, up to 11) and 5 questions to a result, after the first question.
- **Only recommend exams that have a live page** under `src/content/docs/<area>/` and that are not retired, retiring, AT RISK or POTENTIAL. Recommend the replacement: AB-410 for PL-200, AB-400 for PL-400, AI-200 for AZ-204, AZ-401 for AZ-400, AB-650 for MS-102, AB-330 for MB-330. Never write a made-up address for an area the hub has no pages for.
- **Gateway exams.** A result that recommends an exam behind its area's gateway (the `areas` of `cert-relations.json`: AZ-104 for Azure Infrastructure except AI-200 and AZ-802, AB-650 for Microsoft 365) lists the gateway too, with a sentence in its summary saying why. When both are exams to start with, the gateway comes first and the result sets `ordered: true`, which labels the stage "Take these in order" instead of "Start with one of these", so neither the roadmap nor the poster link it hands over skips it. Expert exams are excepted: their prerequisite section names it. `cert-roadmap.test.mjs` fails otherwise.

## The first question

It chooses a route (`goal`): "My next certification" or "A learning plan".

**The learning plan** is the whole tree (`readPlan()`, first question `experience`).

- It asks first why the visitor is interested in Microsoft certifications (getting started, first certification with some experience, validating work skills, planning a next step after a certification, replacing a retiring or retired exam, or partner requirements), then for the area and the task.
- Expert and specialty exams lead directly to their result page without a middle prerequisite step.
- Retired exams appear as answer labels of the "exam retiring or retired" branch and may be named in a result summary as what the recommended exam replaces, but are never a recommended exam.
- The held-certification planner asks for the areas (`certified-next`) and then lists the certifications of each area (the `certified-<area>` checklists; an answer is `<CODE> (<short name>)` and leads to `r-next-<code>`). A certification Microsoft retired is not offered as held: the help of `certified-next` names those exams and sends their holders to the retired branch, which has an answer for each.

**My next certification** is the short route: one answer per question, and always exactly one certification at the end (a result with `single: true`: one card, why it is next, and a button to the plan's result).

- The Office apps are the exception: one answer lists the Associate exams (MO-110, MO-210, MO-310 and the Excel exams for a job, MO-220, MO-230 and MO-240) to choose from (`lists`, a result with `list: true` too; decided 2026-12-22).
- `readRoadmap()` derives the route (`cert-roadmap-one.mjs`), so never write a `one-*` step or `r-one-*` result into the data file and never add an exam to it by hand. Its questions are single-choice copies of the plan's, a result with an order gives its first exam, and for a held certification the question lists the interests of its relationships.
- A step that needs another exam first gives that one (AZ-900 and networking: AZ-104, then AZ-700), and level 5 steps are left out.
- The `oneCertification` block holds what cannot be derived:
  - the first two questions, and the single-choice wording of a question (`questions`);
  - the "I am not sure yet" default of a question (`questions` too). An area's default is always its fundamentals exam, for a visitor with experience too (decided 2026-12-22), or AB-730 for the business questions, which have none. A question about a fact, such as the product someone works with, has no default;
  - the default after a certification whose best steps are equal (`unsureAfter`);
  - the exam to take now for an Expert result (`picks`);
  - a question that splits a result with two unrelated exams (`splits`).

## What comes after an exam

It is written once, in `src/data_files/cert-relations.json`, which holds one hand-written relationship per pair of certifications (by poster slug). The roadmap, the poster, the Mega Diagram and the MCP server show it, so a change reaches all of them. After an edit run `node tools/mega-diagram/build.mjs` and commit its page, `mega-diagram.html` (`tests/scripts/mega-diagram.test.mjs` fails until the page shows every relationship as the file has it, see [mega-diagram.md](mega-diagram.md)).

**A relationship has:**

- a `level` from 1 to 5: 1 Next step, 2 Strong follow-on, 3 Fits your interest, 4 Adjacent, 5 Stretch or too early. The file's `levels` give each a `name`, a `meaning` and a `lead` sentence;
- its own `text`, written for the visitor, without the diagram's words (tile, line);
- an optional `interest`. It is read the way the step goes: "A / B" on a two-way relationship is A forward and B on the way back, and without a slash it reads both ways;
- an optional `rank`, which orders steps within a level, both ways of a two-way relationship;
- for a two-way relationship (`mutual`) one shared text and an optional `reverseLevel` for the way back;
- optionally what to take first: `after` (exams) with a `caution` of soft or firm and its `advice`, only the way it is written;
- `unreviewed: true` while the maintainers have not checked it yet (the Dynamics 365 ones).

`tests/scripts/cert-relations.test.mjs` keeps the file's shape: known fields only, both ends on the map, one relationship per pair with a `pair` label of their exam codes (`A/B` for a combined certification), `reverseLevel` only on a two-way relationship and only when it differs, texts that name only exams the hub knows, interests with a way back only on a two-way relationship, and a relationship for every live certification that is not retiring.

**How the next steps are made** (`examNextSteps`, `readRoadmap()`):

- Each exam stands for its most specific live certification. Its steps are grouped by level, the most recommended first: label = the level's name, summary = its lead sentence, `leads` = that sentence for one exam and for several, because a panel leaves out the exams that the visitor holds or already sees (`stageLead`), `steps` = each exam with its text.
- Steps into a retiring, retired or combined certification are left out. Every level is kept, level 5 included, as the Mega Diagram shows it (levels 3 to 5 fold behind "More options").
- A direct step (level 1 or 2) into an Expert comes only from an exam that meets one of its prerequisites (`cert-roadmap.test.mjs`).
- **What to take first** (`first`) is worked out as the Mega Diagram does: the relationship's `after` and `caution`, else the Expert rule (`rules.expert`: a step into an Expert from a certification that neither is nor needs one of its prerequisites), else the gateway of the target's area (`areas`: AZ-104 for Azure Infrastructure, AB-650 for Microsoft 365, from Fundamentals or another area). The roadmap and the poster show the advice in bold before the step's text ("Take AZ-104 first. ..." or "Possible directly, but recommended to take AB-650 first."), unless the visitor holds or plans what it names.
- The roadmap, the poster and the MCP server show a step's interest before its text ("Interest: networking.").
- An exam whose path ends (nothing comes after it: AB-100, GH-500) has no entry. The planner still offers it, with a result that says so and links the poster.
- GitHub stays a track of its own: a GitHub entry lists only GitHub exams and no other entry lists one, except that GH-300 leads to AZ-401, because the GitHub Copilot certification is a prerequisite of AZ-401, and AZ-401 leads on to GH-500.

**Where the roadmap shows them:**

- Under a recommended exam they are that exam's "Next steps" tab (an Expert exam gets no tab).
- For a visitor who already holds the exam's certification they are the whole result. `readRoadmap()` derives the result `r-next-<code>` from them (title `After <CODE>`, `heldExam`, the first stage as `start`, the later stages as `optional`, the `to` as its button), so never write an `r-next-*` result into the data file (`readRoadmap` throws). The panel and the Markdown copy show its stages with their labels and each step's text with its card (`resultStages`, `stepNotes`; in the page a card and its text share one box, `.roadmap-step`, with only the card a link).

## Several results at once

Several results merge into one (`mergeResultSpecs`), for areas of interest and for certifications held.

- For several held certifications the levels decide what is recommended. When any of them has a level 1 or 2 step, every level 1 and 2 step is recommended and every level 3 to 5 step optional (an outgrown fundamentals certificate counts for nothing); otherwise each entry's best stage is recommended.
- The merged exams keep their level, and the optional ones from level 3 on (`FOLD_LEVEL`) fold into a closed "More options (N)" list, one line per exam with its name and its interest, or its level's name when it has none (`foldOptional`). Optional exams without a level (a hand-written result) stay cards. The poster folds the same steps ([certification-poster.md](certification-poster.md)).
- An exam a hand-written result recommends (`start`, without a level) stays recommended whatever level a held certification's entry gives it.
- **Nothing on the screen tells visitors to take what they hold:**
  - an exam they hold is never shown, as a card, in a prerequisite section or in a tab;
  - the holder of an Expert certification with a single recorded prerequisite (AZ-305 and AZ-104, AI-500 and AI-103) counts as holding that prerequisite too (`heldWithImplied`; with alternative prerequisites nobody can tell which one they have);
  - a fundamentals exam is not shown to someone who holds a role-based exam that the fundamentals exam's own entry leads to (`isRedundantFundamentals`; a Business certification is not such a step), and a held fundamentals certificate then adds nothing;
  - the text of each held certification is generated from the stages that are left, and the text of a stage in a tab is left out when it names a held exam;
  - a result all of whose exams are held adds nothing, not even its button. When every primary exam is held the optional ones take their place ("More exams to consider"), and when nothing is left the result says so and offers another area.

## Prerequisites and tiers

- Prerequisites come from `src/data_files/related-certs.ts` (`activePrerequisitesMap`), never from the data file. For every Expert exam it records (AZ-305, SC-100, AB-100, AZ-401, AI-500) the result shows a card for each prerequisite exam with a live page that is neither retiring nor at risk, a note for what Microsoft also accepts (a retiring exam until its date, an exam without a hub page) and nothing for a retired one.
- While the only prerequisite is being retired and its successor is not in `related-certs.ts` yet, the section is that note alone.
- The wording follows the requirement's `kind`: an active certification ("hold one active"), which every Expert uses today, or a pass in an exam ("pass one"), kept for a requirement that really is one.
- The section is left out when the visitor holds one of the prerequisites. A prerequisite that is itself among the recommended exams is named, not repeated as a card, and two Expert exams that share a prerequisite (AZ-305 and AZ-401: AZ-104) show its card once: the section of the second one names it.
- A tier is not written anywhere either (`examTiers`): it is the row the certification poster shows the exam in (`posterRowsByExam`), so the two pages always agree. GitHub's role-based certifications (GH-700 included) are all Specialty there, by the overlay's `tiers`, and the Office Specialist exams Business.

## The page

The component is a wizard that sits on a page. Single-choice steps advance in one click. Multi-select steps let visitors check one or more options, queue follow-up questions depth-first, and merge the results into one combined roadmap without doubles (`#<prefix>-r-one+r-two`). It has a Back button, clickable answer chips to rewind any earlier choice (on a phone one line to swipe through, opened at the newest answer), "Start over" and (when `history` is enabled) a "Copy link" button on results.

- **A result panel** shows the exams to start with, then what an Expert exam among them asks for, then the optional exams and the per-exam "Next steps" tabs. Every exam has one card on it: the stages of the result keep theirs and a tab adds only what they do not show.
- **A card** carries the exam's area icon (the app's own, Word, Excel or PowerPoint, for an Office exam: `sidebarIconForHref`, which the exam index and LinkCard use too), its tier, a `BETA`/`NEW` pill, a study guide update pill and `Course`/`Labs` availability chips. A beta exam's card says where beta exams can't be taken (`BETA_EXAM_NOTE`; the text copies say it once). The cards copied into a combined result leave their icons' `<symbol>`s behind, so no id is on the page twice.
- **Without JavaScript** the page still works: the server renders every step and result as a section (`#<prefix>-<id>`) and every answer as a link to its section, and `:target` styles show the section the address points at. Without JavaScript and on paper every "Next steps" tab shows, under the exam's name; the rule for that sits in the `base` layer, because only there an important rule wins over Tailwind's own for `[hidden]`.
- **The script** in the component (`data-roadmap-*` markers) takes over, shows one section at a time without a scroll jump, moves the focus to the new question, keeps the trail and, with `history`, writes each step to the address and the browser history (back, forward and a shared link to a step work; a visitor who arrives in the middle gets the shortest trail to it).
- **Props:** `history` (use on one roadmap per page; the guide page does), `start` (a step id of the data file: the roadmap then holds only that branch, for example `<CertRoadmap start="azure-focus" prefix="rm-azure" />` on an Azure page) and `prefix` (keeps the ids of two roadmaps on one page apart; give each embedded roadmap its own).
- **Headings:** the question headings carry no `id` of their own, because the docs shell puts a copy-link button beside every heading that has one; the id sits on a span inside.
- **Search:** the site's search reads only the first question. Every other part is `data-pagefind-ignore`, so that a search lists the exam pages and not every hidden section of the wizard. On the guide page (`history`) the answers of that question are a field of their own (`data-pagefind-meta`), because a title weighs more than a text: without it, some forty pages with "Plan" in the title stood above the roadmap for "learning plan".
- **The buttons to the certification poster** (`/certs/guide/certification-poster/?exams=<codes>&held=<codes>`: the exams to start with and none the visitor holds, plus the held exams, which the map marks as earned so it does not ask for them as a missing prerequisite) are rendered only when that page exists (`hasPoster` in the component), so the roadmap never links a page the site does not have.

Addresses and the Back button:

- An address with several results may have its plus signs escaped or turned into spaces by the app that sent it (`resultsFromHash`). Results the roadmap does not know, or knows already, are left out.
- An address the visitor opened shows the roadmap from its top, as after an answer, with the trail in view: the script moves the trail into the section that is shown, because Chrome scrolls to the section an address names after the script has run, and `showAddressed` does it for the others (a combined result has no section of its own for the browser to scroll to, and Firefox and Safari look for a section before it is shown). On a reload and on the way back the browser restores the position instead.
- Until the script starts, such an address shows no question (`data-addressed`), or the first one would flash up before every result.
- The Back button always shows the question above: with the browser's own Back when that is the entry before (`above` in the history state), otherwise by rewriting the entry, also when the browser refuses more changes of the address.

## The text copies

- The Markdown copy and the MCP server (`serializeMdx`) write the tree as nested lists. They describe the short route and write only the plan out.
- What comes after an exam is two thirds of the tree, so the Markdown copy writes it once, for whoever holds the exam ("After AZ-104"), and the results that recommend the exam point there.
- The MCP copy leaves out what comes after each exam (option `afterExam` of `serializeMdx`) and names the tool that answers it, `msfthub_get_certification_path`: with it the page was one answer of 75,000 tokens, which apps cut or refuse, and a test keeps it under 100,000 characters.

## Tests, a new exam and a retirement

- `tests/scripts/cert-roadmap.test.mjs` fails on:
  - a code without a page, a retired or retiring exam, a broken path or an unreachable step;
  - a live exam page (not retiring, retired, at risk, upcoming or potential) that is not a `start` exam of a result the questions lead to, has no next steps or has no answer in the planner;
  - an Expert result that does not surface its recorded prerequisites;
  - anything held that is shown anywhere: it runs the merge over every pair of held certifications, every subset of each area's checklist and a set of larger combinations.
- A new exam page, or a retirement, therefore needs an edit of the data file. `pnpm build` does not run the tests, and a scheduled retirement in `retirement-schedule.json` turns the retired-exam check red on its day without any commit; `scripts/new-exam.mjs` and the monitor runbooks say so.
- **For a new exam:** a result on the branch it belongs to (or the exam added to an existing result), an answer in its area's `certified-<area>` checklist, its relationships in `cert-relations.json` (what comes after it, and what it follows from, each with a level and a text), and what its certification is about (`focus`) in `cert-poster-overlay.mjs`.
- **For a retirement:** swap the exam for its replacement in the same change, in the results. Relationships into a retiring certification drop out of the next steps by themselves, so give its replacement the relationships it should have.
- The roadmap and poster tests check their rules on the live data and show their examples ("after AZ-104, AZ-305 is the next step") on a frozen copy of it (`tests/fixtures/cert-sample.json`, read and rewritten by `tests/scripts/helpers/cert-sample.mjs`). So a changed level, label or text, a retirement date or a rename on Learn fails a test only when it breaks a rule. Write a new test the same way: an assertion that names certain certifications reads the sample, or it turns CI red on an ordinary data change.
