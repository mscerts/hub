# Course Ended Pages

_Runbook of the check for ended pages and new titles on the courses. Repo-wide rules live in [AGENTS.md](../../AGENTS.md); the other monitors are listed in the [index](README.md). The courses are described in [courses.md](../courses.md)._

A course page links thousands of Learn pages. Microsoft ends features and keeps their pages, with a mark in the title: "(legacy)", "[deprecated]", "(retired)", or a title that starts with "Deprecated". A course never takes such a page when it is built, but the mark often comes later, and then the course teaches something that has ended. SC-300 linked a preview for seven weeks after Microsoft had stopped it. This check looks for the mark twice a week and keeps **one issue** with the pages to replace. It also **takes over the new titles** that Learn gave our pages, and pushes them to `main`.

- **Workflow:** `.github/workflows/course-ended-pages.yml` — Tuesday and Friday 10:40 UTC (cron `40 10 * * 2,5`, the day after learnsync's runs; Tuesdays only until 2026-12-30) and by hand with a `dry_run` checkbox. Permissions `issues: write` and `contents: write`; 10 minute timeout. It pushes the course files, the decision lists and the course pages when a title changed ("Update course page titles"), after the course tests have passed in the same run, because a push with the workflow's own token starts no CI. The MCP server is deployed again after it.
- **Script:** `scripts/course-ended-pages.mjs` — Node, no dependencies. It reads the course files in `src/data_files/courses` (the course in force and an upcoming one, not a previous one, which is history) and the titles in learnsync's `docs-catalog.json`; for the titles also the modules in `learn-catalog.json` (`compareTitles` and `writeTitles` of `scripts/course-titles.mjs`, which take the previous courses and the decision lists along). It asks Learn nothing and keeps no tracker.
- **The rule** is `isClassic` in `scripts/lib/course-classic.mjs`, the same one that keeps such a page out of a new course ([courses.md](../courses.md), "Classic and ended material is left out"). Only Microsoft's own mark counts. The words alone do not: "Block legacy authentication with Conditional Access" is current work.
- **Tests:** `tests/scripts/course-ended-pages.test.mjs`, offline, with an in-memory `gh`. The steps that raise and close the failure issue are checked in `tests/scripts/failure-issue.test.mjs`.

## The issues

- **"Courses: pages that Microsoft marks as ended"** (label `courses`) lists each page with its course and skill. It is created with the first page, rewritten with a comment when the list changes, and closed when the list is empty.
- **"Courses: old page titles on the cards"** (label `courses`) is created when more than 100 pages (`MAX_TITLES`) have a new title at once, and closed when there are fewer. In that run no title is taken over: about 30 pages of our courses get a new title in a week, so several hundred at once look like a change of the catalog. It shows the first 50 pages; GitHub does not take a text with several hundred.

## New titles

What counts as a new title is in [courses.md](../courses.md), "Titles". Nobody is asked about them; the run's summary lists the old and the new title of each. A title that marks the page as ended is never taken over: that page goes onto the first issue.

With its title a page can also change its subject, and the program cannot see that. On 2026-12-29 it was so for 2 of 351 pages. The card then says what the page is about now, and the next rebuild of the course judges the page again. To look earlier, read the summary of a run, or `git log -p --grep "Update course page titles"`.

## Working the list

1. Open the page. The note at its top usually links the page that takes its place. Read that one: does it cover the skill?
2. Take the ended page off, and add the current one when the skill does not have it yet:

   ```bash
   node scripts/course-add.mjs SC-300 --drop /entra/identity/users/groups-dynamic-rule-member-of --reason "The preview ended on November 3, 2026." --write
   node scripts/course-add.mjs SC-300 --task "<task key>" --page /entra/identity/users/groups-dynamic-rule-advanced --quote "<a sentence of the page>" --write
   ```

   Both change every course file of the exam and the decision list, so a rebuild keeps the choice ([course-gates.md](../course-gates.md)).
3. Push the change. The next run closes the issue; close it by hand if you do not want to wait (a list on which nothing changed comes back [after 7 days](README.md#shared-conventions)).

A page about a feature that exams still ask for can stay for a while. The issue then stays open as the reminder.

For the issue about titles: look at its list first. When these are real titles, run `node scripts/course-titles.mjs --write`, look through the diff, open a page whose title changed completely (is it still about the skill?), and push. When they are not (a site name in every title, an error page), the catalog in learnsync needs the fix.

## What it does not see

Microsoft ends many features without a mark in the title and says so only in a note on the page ("Backup center will be retired"). Nothing here reads the pages, so those are found by reading a course or when Learn removes the page, which the [Learn URL Check](learn-url-check.md) reports. On 2026-12-27 a review by hand of the titles with words such as "legacy", "migrate" and "deprecated" took 29 pages off eleven courses; six of them carried the mark.

## Failsafes

A catalog that cannot be downloaded after three tries, or that has fewer than 50,000 pages (`MIN_PAGES`; it had 116,000 in December 2026), stops the run: nothing is said about the courses, no page is written, the issues stay as they are, and the workflow opens "Course Ended Pages Failed". The same happens when a course page cannot be written with its new titles. When the course tests fail after the titles were written, or the push is rejected three times, nothing reaches `main` and the run is red; the [Schedule Watch](schedule-watch.md) names it when the next one fails too.

## Running it

```bash
node scripts/course-ended-pages.mjs                                 # prints the ended pages and counts the new titles, touches no issue and no file
LEARNSYNC_DIR=../learnsync node scripts/course-ended-pages.mjs      # reads a local checkout instead of the download
```
