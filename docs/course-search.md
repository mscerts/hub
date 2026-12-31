# The course search: a page for every skill

_Runbook of the search step (`scripts/course-search.mjs`, `scripts/lib/course-search.mjs`, `course-cache-search.mjs`, `course-live-search.mjs`, `course-run.mjs`). Repo-wide rules live in [AGENTS.md](../AGENTS.md). It comes after the [candidate generator](course-candidates.md) and the [model proposals](course-proposals.md) and before the [judging](course-judging.md), and it comes back for the skills that a build has no page for (the **gap round**)._

The candidate generator is strict on purpose: a page must share most of a skill's words, have a title in learnsync's catalog and belong to a documentation area of the exam's course. That keeps its shortlist clean, and it loses pages. This step has none of these conditions. It ranks **everything learnsync knows** by how well it fits a skill and adds the best pages to the shortlist. It decides nothing: the judge reads them like every other candidate. No AI is part of the code.

**It asks Microsoft Learn as little as possible.** Learn limits how much a program may ask, which is why learnsync exists. The first round searches the cache only. The sites' own searches are asked for the few skills that no page covers in the end, every question once.

## Running it

```bash
node scripts/course-candidates.mjs AB-250 --run-dir .course-runs/AB-250          # the word search
node scripts/course-propose.mjs prepare AB-250 --run-dir .course-runs/AB-250     # a model names pages and search phrases, then check and merge
node scripts/course-search.mjs AB-250 --run-dir .course-runs/AB-250              # this step: candidates/AB-250.merged.json
node scripts/course-judge.mjs prepare AB-250 --run-dir .course-runs/AB-250       # reads the merged file
```

Then the judge, the gates and the build as always. The build names every skill that no page covers: it has none, or `supporting` pages only. For those:

```bash
node scripts/course-search.mjs AB-250 --gaps --run-dir .course-runs/AB-250            # candidates/AB-250.gaps.json
node scripts/course-judge.mjs prepare AB-250 --gaps --run-dir .course-runs/AB-250     # batches named AB-250.gaps-01-...
# judge, check and merge them, then gate and build again: the gates read the judged files of every round
```

`course-publish.mjs` refuses a new build while such a skill has not been through a gap round, or while pages the round found are not judged ([The rule for publishing](#the-rule-for-publishing)).

| Option | What it does |
| --- | --- |
| `--gaps` | Only the skills that no page of the course covers and that have no pointer to one. The course is the one the run (`--run-dir`) has built, else the one on the site; `--course FILE` names another (an upcoming course, `src/data_files/courses/<CODE>.next.json`). |
| `--print` | Prints the pages per skill with the sentence that fits best, for a person to choose from, and writes no shortlist. It also says when a page is already shown under another skill. |
| `--offline` | Asks no site anything. A page the cache has no text for is not read, so a judge has little to go by. |
| `--limit N`, `--github-limit N` | Pages kept per skill and site (10 and 15; in a gap round 30 each). |
| `--only-new` | The file has only the pages this step added, to judge them without the rest. |
| `--candidates FILE`, `--answers DIR`, `--out FILE` | Other places than the run folder's. |

Exit code 0 done; 1 a site did not answer everything (the file is written with what is known; run it again later and only the rest is asked); 2 usage or input error.

**To fill a skill by hand** (the course is on the site and no page covers one skill): `node scripts/course-search.mjs <CODE> --gaps --print`, open the pages that fit, and add the right one with `scripts/course-add.mjs` ([course-gates.md](course-gates.md), "Pages added by hand").

## How it searches

**The cache** (`course-cache-search.mjs`, no request at all). Two word searches (BM25), one over Microsoft Learn's documentation and training modules, one over GitHub Docs, which only the GitHub exams (GH-\*) use:

- A page of which learnsync has **the address only** is searched by its address (it says nearly as much as the title) and by the sidebar groups it stands in. That is how the areas without titles are found: Teams, Power BI, Purview, Copilot Studio, Power Automate, Power Apps and others.
- The questions are the skill's wording, with its skill group as context, and the **search phrases** the model gave in the proposal step (two to four per skill, in the words the documentation uses). A phrase matters most where the study guide and the documentation use different words.
- The lists of all questions become one: a page counts for its place in every list it is on. A page of the documentation areas the exam's course uses counts more.

**The sites' own searches** (`course-live-search.mjs`, only in a gap round). They read the text of the pages, so they find a page that says the same thing in other words:

- Microsoft Learn's public search for programs (`learn.microsoft.com/api/mcp`, the Learn MCP server). The tool and its argument are looked up in the list the service gives, because the service asks its clients not to rely on fixed names.
- GitHub Docs' search API, in the general and the Enterprise Cloud edition, for the GitHub exams.

At most three questions run at the same time. A busy answer is asked again after a pause, and a site that stays busy is left alone for the rest of the run.

**Reading a page.** A judge has to quote something. A page the cache has no title for is therefore read on its site: one at a time, with a pause between two pages, and not at all once the site keeps saying that it is busy. What the judge may quote is stored with the candidate as `excerpts` (the opening, and the headings and sentences closest to the skill). The same is done with a GitHub Docs page as long as the catalog does not say which edition has it.

**Nothing is asked twice.** All answers and pages are kept in the run (`search/<CODE>.answers.json`) for 14 days. A question that failed is not kept, so the next run asks it again.

## What goes into the shortlist

- A page the skill already had is marked `alsoFound: true`.
- A new page is added after the skill's other candidates: `P4` for Microsoft Learn, `P6` for GitHub Docs. It carries `search` (its place), `excerpts` when the site's text is known, and the coverage of the skill's words as a hint.
- The hard filters of the generator still apply (retired, classic, moved, FAQ, reference stubs, localization, not English). What the address or the title in the sidebar already rules out is dropped without reading the page. The area of a page is no reason to drop it here.
- A module or page a judge has decided for that skill is not offered again.

## The rule for publishing

A skill that no page covers is allowed: for some skills there is none. But it must be **left like that on purpose**. `course-publish.mjs` refuses a new build (one that is not the course of the repository itself) when a skill has no page, or `supporting` pages only, and no pointer to one, and

- no gap round has looked for it, or
- the gap round found pages for it that no judge has seen.

A gap round that finds nothing, or a judge who rejects everything it found, settles the skill. `--allow-empty` skips the rule.

## Why this step exists (2026-12-25)

The courses had close to 300 skills without a page. A search by hand found a specific page for 265 of them. Looking up where the tooling had lost the 397 pages involved gave a clear answer: **394 never reached a shortlist**; only 3 were there and were rejected or passed over. The judging was not the problem, the search was.

| Where the page was lost | Pages |
| --- | --- |
| GitHub Docs, which nothing searched | 150 |
| Too few of the skill's words in the title, description and address | 149 |
| No title in learnsync's catalog, so the word search could not see it | 69 |
| An area the exam's course gave no hint of | 18 |
| Outside the documentation areas of the exam's course | 8 |
| It was on a shortlist | 3 |

The step that was made for such pages, a model that names them, was missing in the playbook and had been used for 3 of 47 exams. It also threw away every live page without a title and every page of GitHub Docs. And a build with empty skills only printed a warning, of which nobody made a task.

**What the new search finds.** Measured on the same 265 skills with 30 pages per site; a skill counts only when exactly the page found by hand is among them:

| Search | Skills |
| --- | --- |
| The tooling before | 3 of the 397 pages |
| Cache, with the skill's words only | 152 of 265 (57%) |
| Cache, with search phrases of a model | 204 of 265 (77%) |
| Cache and the sites' searches, with the skill's words only | 205 of 265 (77%) |
| Cache, sites and search phrases | 248 of 265 (94%) |

Read these numbers with care. The phrases were written by someone who had seen the pages, so a model that has not will do somewhat worse. On the other hand another page is often as good as the one found by hand, which the count ignores. And all 265 are skills the old search had left empty: for the others it had found pages.

A live gap round on the AB-250 course as it was before (10 empty skills): 30 questions, 33 pages read, 33 seconds. The page found by hand was among the candidates for all 10, for 6 of them in first or second place.

**The limits** come from the same skills (cache, with phrases). On Learn 5 pages per skill find 79 of 167, 10 find 95, 20 find 104, 30 find 115 and 40 find 116; on GitHub 5 find 60 of 98, 15 find 79, 30 find 89 and 40 find 89. So a gap round takes 30. The first round takes 10 and 15, because every page costs judging time and most skills have pages already.

**What the first round adds** (before the judge, on 2026-12-25; the cache search takes 10 to 16 seconds):

| Exam | Skills | Candidates before | New candidates | Pages to read |
| --- | --- | --- | --- | --- |
| AZ-104 | 82 | 4,777 | 308 | 10 |
| AB-250 | 120 | 1,999 | 773 | 84 |
| MS-721 | 173 | 1,723 | 1,290 | 406 |
| GH-200 | 53 | 493 | 1,236 | 533 |

MS-721 is about Teams, an area learnsync has addresses of but no titles. Reading takes about a second per page.

## Known limits

- **It finds words, not meaning.** The cache search needs a word in common with the title, the address or the sidebar. The search phrases and, in a gap round, the sites' own searches are the answer to that.
- **Pages to read are the slow part.** They go away when learnsync has titles for the area. The search uses two fields as soon as learnsync has them: `titles` in `docs-toc.json` (the title of a page in its sidebar) and `versions` on the GitHub rows of `docs-catalog.json` (which editions have the page, so that nothing has to be confirmed on the site).
- **A skill can have no page.** After the round on 2026-12-25 three skills had none anywhere (an Azure support plan, a VS Code extension, a group policy of Teams Rooms). The course page says so under the skill.
- **The sites' searches are somebody else's service.** They can change or stop. The cache search does not depend on them.

## Tests

Offline: `tests/scripts/course-cache-search.test.mjs`, `course-live-search.test.mjs` (on trimmed real answers of both services in `tests/fixtures/course-search/`), `course-search.test.mjs`, `course-run.test.mjs` and `course-search-cli.test.mjs`. The steps that work with a gap round are tested in `course-propose-cli.test.mjs`, `course-judge-cli.test.mjs` and `course-publish.test.mjs`.
