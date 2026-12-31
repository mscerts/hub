# Passed Dates

_Runbook of the daily check for sentences whose date has passed. Repo-wide rules live in [AGENTS.md](../../AGENTS.md); the other monitors are listed in the [index](README.md)._

"The course will be available on December 11, 2026", "replaces MB-330, which retires on February 1, 2027", "a survey, which is open until January 12, 2027": such a sentence is right when it is written and wrong from the next day on, and nothing on the page changes by itself. The AB-731 page announced a course for December 11 more than two weeks after it had come out. This check reads the pages every day and keeps **one issue** with the sentences whose day is over.

- **Workflow:** `.github/workflows/passed-dates.yml` — daily 07:10 UTC (cron `10 7 * * *`) and by hand with a `dry_run` checkbox. Permissions `issues: write` and `contents: read`; 10 minute timeout. It never pushes.
- **Script:** `scripts/passed-dates.mjs` — Node, no dependencies. It reads the pages in `src/content/docs`, asks no other site and keeps no tracker.
- **Tests:** `tests/scripts/passed-dates.test.mjs`, offline, with an in-memory `gh`. The steps that raise and close the failure issue are checked in `tests/scripts/failure-issue.test.mjs`.

## Which sentences count

A date is a day or a month with its year ("February 1, 2027", "January 2027"). A sentence counts from the day after it (UTC), after the last day of a month, and after the end of a range.

The word that stands nearest before the date decides. One that looks ahead makes it an announcement: "will", "retires", "opens", "is expected", "open until", "eligible". One that looks back makes it a report: "retired", "was", "since", "checked". So "retired March 31, 2026; eligible for points through March 31, 2027" counts from April 1, 2027. Without such a word a sentence counts only when it opens with the date and goes on in the future ("On February 1, 2027 the exam will retire"). Both lists are at the top of the script: add a word there when a sentence was missed or reported by mistake, with a line in the test.

Left out:

- the generated course pages, which follow the day by themselves, drafts, comments and the archive;
- the timeline note of a beta exam ("The beta period began on ..."): its dates are estimates, and the [Beta Exam Monitor](beta-and-retiring-exams.md) says when the exam is live;
- a voucher page without `voucherCategory` (an ended or paused offer is a record), and on a live one the day in `voucherEnds`, which the [Voucher Review Monitor](voucher-review.md) looks after.

A date without its year ("on December 11"), a date in a table whose heading says what it means, and an announcement written without one of the words are not seen.

## The issue

"Pages: sentences whose date has passed" (label `enhancement`) lists each sentence with its page and day. It is created with the first sentence, rewritten with a comment when the list changes, and closed when the list is empty.

## Working the list

1. Look up what the sentence is about: a course that was announced is there now or late, and a retirement date can have moved.
2. Say it as it is today ("which retired on February 1, 2027"), or take the sentence out when nobody needs it any more. A new date from Microsoft goes in as it is.
3. Push the change. The next run closes the issue; close it by hand if you do not want to wait (a list on which nothing changed comes back [after 7 days](README.md#shared-conventions)).

## Failsafes

A folder with fewer than 100 pages (`MIN_PAGES`; it had 201 in December 2026) stops the run: the issue stays as it is, and the workflow opens "Passed Dates Failed".

## Running it

```bash
node scripts/passed-dates.mjs                # prints today's list, touches no issue
node scripts/passed-dates.mjs 2027-02-02     # what the list will be on that day
```
