# Model proposals: the pages a word search cannot find

*Runbook of the proposal step (`scripts/course-propose.mjs`, `scripts/lib/course-propose.mjs`). Repo-wide rules live in [AGENTS.md](../AGENTS.md). It sits between the [candidate generator](course-candidates.md) and the [search](course-search.md), which uses its search phrases; after that comes the [judging protocol](course-judging.md); the classes and sources it feeds are those of [courses.md](courses.md).*

The candidate generator finds a page when the page's title, description, address or link texts share words with a task. A page that teaches the task without those words is invisible to it: on AZ-104, 140 of the 365 pages of a single-prompt course page were on no shortlist even with every limit off, 115 of them relevant when judged (see "Why" below). A model knows such pages. This step asks a model, task by task, which Microsoft Learn pages teach it (for a GitHub exam also which GitHub Docs pages), **checks that every page it names exists**, and adds the ones that do to the shortlist as a fifth source, **`P5`** (`P6` for a page of GitHub Docs). It also asks for two to four **search phrases** per task, in the words the documentation uses; [the search](course-search.md) looks for them. Everything after that is unchanged: the judge decides whether a `P5` page belongs, exactly as for a page the word search found.

No AI is part of the code. The scripts build prompts and look pages up; a person or an agent session gives a prompt to a model and saves its JSON answer.

## What a proposal proves

That the page exists, nothing more. A model writes addresses from memory, so some are old (Learn moved them), some are slightly wrong and some do not exist. The check follows, in this order:

1. **The address.** Host and language stripped, lower case, no query, fragment or trailing slash. A page that is not on `learn.microsoft.com` is dropped (`not-learn`); a learning path, course, credential or video is not a page a course can pick (`not-a-page`).
2. **Learn's moves** (`docs-redirects.json`, followed up to five times): a page that moved lives at its new address whatever the old one still says (`how: moved`).
3. **The address as written**, when it is a live page of the catalog (`how: path`). A training module is looked up in the module catalog; a unit of a module outside the exam's courses becomes its module (`how: unit`).
4. **The title**, when the address failed: the exact title, with or without the product the catalog appends ("Assign roles using the portal - Azure RBAC"), in the area the model named; the same title on several pages is settled by the closest address and never guessed on a tie (`how: title`, `ambiguous-title`). When exact normalized titles still miss because of minor portal suffixes ("Manage agent settings for Copilot" vs "Manage agent settings for Copilot in the Microsoft 365 admin center"), a scoped core-word title fallback checks pages inside the exact proposed documentation family (`>= 0.85` recall and F1 with a clear winner, returning `ambiguous-title` on ties).
5. The hard filters of the generator (retired, classic, moved, not in the cache, boilerplate, not English) drop what exists but must not be offered (`dropped`).

A page that is live but has no text in the catalog (Teams, Power BI, Purview and other areas that learnsync has only addresses of), and a page of GitHub Docs, is known once somebody has read it: `merge --probe` reads each on its site, one at a time, and keeps it in the run (`search/<CODE>.answers.json`, shared with the search). It is then found with `how: read` and carries what it says as `excerpts`, which is what the judge may quote. Without `--probe` it is counted as `no-catalog-text`.

## The files

All of a batch's files share a prefix, `<CODE>.<nn>-<group>`, in `<tmp>/course-propose` unless `--out` says otherwise. Nothing is written to the repository.

| File | Written by | What it is |
|------|-----------|------------|
| `<prefix>.propose-batch.json` | `prepare` | The skill group and its tasks (key and wording). **Nothing the word search found is in it.** |
| `<prefix>.propose.md` | `prepare` | The prompt: the tasks, what to name, the rules, the answer format. |
| `<prefix>.proposals.json` | the model | The answer: per task a list of `{ path, title, why }` and a list of `searches`. |

The prompt tells the model to answer from what it knows (no files, browsing or search), that there is **no limit and no minimum** per task (the maintainer's rule: a relevant page is a pick, however many there are), to give its best guess and the exact title when it is unsure of an address, and not to pad. Its examples are from an unrelated product so that they do not steer the answer.

`check` validates an answer against its batch: the right `kind`, `schemaVersion` and `batchId`, every task a key of the batch and answered once, every page with a path or a title, a `why` of at most 200 characters, at most six `searches` of at most 120 characters each. A task left out is not an error (the model may know nothing for it).

## The merge

`merge` reads the generator's candidates file and every `<CODE>.*.proposals.json` of the answers folder, looks each page up, and writes a copy of the candidates file in which:

- a proposed page the generator already had is marked **`alsoProposed: true`** (the word search and a model agree), and is not added again; a proposed module counts as already there when one of its units is a candidate;
- every other page that exists is added with `source: "P5"`, after the task's other candidates, with the word search's score and coverage as a hint (they are often low; the judge is told they are not evidence), the model's `why` and how the page was found (`proposal: { why, asked, how }`);
- `stats.bySource` counts `P5`.

`--only-new` keeps just the new `P5` candidates (every task stays, so a skill group keeps its tasks), to judge them without judging the shortlist again. The report (`<out>.report.json` and the printed summary) says how many pages were proposed, how many exist and how (address, move, unit, title), how many were already candidates or new, and the ones that were not found or were dropped, with the reason.

## Running it

```bash
node scripts/course-candidates.mjs AZ-104 --run-dir .course-runs/AZ-104  # the word search first (course-candidates.md)
node scripts/course-propose.mjs prepare AZ-104 --run-dir .course-runs/AZ-104  # one batch/prompt per skill group (injects exam folder prefixes, never candidate pages)
# give each <prefix>.propose.md to a FRESH model session, save its JSON as <prefix>.proposals.json
node scripts/course-propose.mjs check <prefix>                           # exit 1: the model corrects the entries listed
node scripts/course-propose.mjs merge AZ-104 --run-dir .course-runs/AZ-104 --probe    # candidates/AZ-104.merged.json
node scripts/course-search.mjs AZ-104 --run-dir .course-runs/AZ-104                   # adds what the search finds to the same file
```

**In a gap round** (`--gaps [--course FILE]`, [course-search.md](course-search.md)) `prepare` asks only for the tasks that no page of the course covers, in batches named `<CODE>.gaps-01-<group>`, and `merge` writes `<CODE>.gaps.json` without the pages a judge has already decided. Useful when the search alone found nothing that fits.

- **Who proposes:** a local Claude session per few skill groups, given only the prompt. It must not see the exam's existing course page or the shortlist: a proposal is only independent of the word search, and a fair test of the step, if the model answers from its own knowledge.
- **Judge the new pages only.** `--only-new` makes a candidates file with just the `P5` pages the shortlist did not have. If the earlier shortlist was judged already, judge this file into its own folder and give `course-gates.mjs gate --judged` one folder that holds the judged files of both runs (rename the second run's files so that their prefixes differ, for example `AZ-104.p5-01-...`). A page that both found is judged in the first run only; the flag `alsoProposed` is in the full merged candidates file (without `--only-new`).
- **The judge's rubric** says what `P5` is and that being named is no evidence.

## Policy

A `P5` pick is judged like any other and the gates decide it like any other: since 2026-10-20 a pick of any source is accepted when the judge picked it and is sure of it, and did not flag it as out of scope ([course-gates.md](course-gates.md)); before that a `P5` or `P4` pick always waited for the maintainer. Being named by a model is no evidence: the judge is told so, and a pick it is unsure of or flagged still waits.

## Why (AZ-104, 2026-10-20)

Measured with the single-prompt course page as a source of proposals: of its 212 pages the pipeline had never judged, the judge and a skeptic (a stage since removed, see [course-judging.md](course-judging.md)) found 185 relevant (87%); the 134 of them on no shortlist at all, even with no limits, were 86% relevant, and for 45 of the 82 tasks they were the only relevant page. Thresholds do not reach them: asking less of a page's words gives 5 to 8 points of reach for 2 to 3.5 times the candidates. The generator's index holds a page's title, description, address words and link texts, not its body (of 41 task words the index missed on a sample of 16 pages, 28 were in the body), and a task whose exam course has no strong module of its own asks a search-found page to cover 80% of the task's words (29 of the 82 tasks; the generator reaches 38% of the original page's picks there against 75% elsewhere).

**The run** (AZ-104, 2026-10-20): one session per skill group (15), prompt only, no shortlist and no course page. The model proposed 507 pages; 481 exist (418 by the address, 53 found by asking Learn where the old address leads, 10 by the exact title), 26 do not or cannot be judged. 150 were on the judged shortlist already, 12 were repeats and **319 were new** (308 docs pages, 11 modules; 75 tasks gain at least one). The judge picked 308 (the skeptic, since removed, refuted 4 of them): 304 stood, 296 of them firm, against the shortlist's 599 picks of 1,496 candidates; 6 were rejected with confidence. On the 95 pages that this judge and the earlier experiment's judge both saw, the relevant/rejected call was the same every time. A pick rate this high is expected for pages chosen for a task and is **not a measure of precision**: the judge reads titles and descriptions only, and a person has not checked a sample (a read of 28 of the 196 firm proposals that are not on the original page found them all plausible, 6 of them broad overview pages labelled prerequisite).

What it adds: with the 599 picks of the first run, 903 picks and all 82 tasks with 3 or more (73 before; 9 tasks lifted, 72 gain a page). It reaches 193 of the original page's 365 picks, the word search with every limit off 225, the two together 285; of the 140 picks no word search reaches, the model names 60. In the 29 tasks without a strong module the model reaches 48% of the original page's picks there and the search 38%. The two sources are complements.

Under the old policy the gates left every proposal in the queue, so the accepted page did not change (196 picks). With the rule of 2026-10-20 (a pick of any source is accepted unless a skeptic, since removed, refuted it; since 2026-10-21: when the judge is sure of it) the same run gives 513 picks after the page rules at the first step and more after the second, 76 of 82 tasks with 3 or more, and marked samples of the added pages were kept almost in full. The full comparison with the single-prompt page is in the run folder, not in the repository.

## Tests

`tests/scripts/course-propose.test.mjs` (prompt, answer check, lookup, merge) and `course-propose-cli.test.mjs` (the commands), offline, on the invented corner of Learn of `tests/scripts/helpers/example-candidates.mjs`: addresses in every written form, a moved page, a title rescue, a tie, a module, a unit, a removed module, a retired page, a live page without text, and a merge in which the word search and the model agree.
