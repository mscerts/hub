# Schedule Watch

_Runbook of the daily check for scheduled jobs that have had no good run for too long. Repo-wide rules live in [AGENTS.md](../../AGENTS.md); the other monitors are listed in the [index](README.md)._

A monitor opens an issue when its script notices a problem itself. When the script crashes, the job runs out of time, a push is rejected three times or GitHub stops starting the job, there is only a red mark on the Actions page, or nothing at all, and nine of the 29 scheduled workflows had no step that reports a failure (December 2026). This check asks GitHub every evening for the last good run of every workflow with a schedule and keeps **one issue** with the ones that are overdue.

- **Workflow:** `.github/workflows/schedule-watch.yml` — daily 22:25 UTC (cron `25 22 * * *`) and by hand with a `dry_run` checkbox. Permissions `actions: read`, `contents: read` and `issues: write`; 10 minute timeout. It never pushes.
- **Script:** `scripts/schedule-watch.mjs` — Node, no dependencies. It reads the timetables from `.github/workflows` and the runs with `gh api`, one or two questions per workflow. It keeps no tracker.
- **Tests:** `tests/scripts/schedule-watch.test.mjs`, offline, with an in-memory GitHub. The steps that raise and close the failure issue are checked in `tests/scripts/failure-issue.test.mjs`.

A new workflow with a schedule is watched from its first day on; nothing has to be registered.

## When a job is overdue

How long a job may go without a good run follows from its own timetable: the longest pause between two planned runs, a day on top (two days for a job that runs less than once a day), and six hours because GitHub often starts a job late. That makes 54 hours for a daily job, 34 for one that runs every four hours, a little more than six days for one on Tuesdays and Fridays and nine for a weekly one.

- One failed run of a daily job says nothing, two in a row do. A weekly job is reported two days after its failed run.
- Cancelled and timed out runs are bad runs. A good run started by hand counts, and so does a failed run that was started again and went well.
- A job that GitHub does not start is reported too ("GitHub did not start it"). A job whose file changed within its limit is not: its new timetable has not had its first run yet.
- A workflow that somebody disabled on GitHub is left out, and so is this check itself.

Replayed over the 969 scheduled runs of October 28 to December 29, 2026 it would have raised no alarm; the longest gaps between two good runs were 32.5 hours (daily) and 184.5 hours (weekly).

It sees the result of the whole run. A step that is allowed to fail (`continue-on-error`) does not count, and a job with several times of day (Official News Collection) counts as one.

## The issue

"Scheduled jobs without a good run" (label `bug`) lists each job with its last good run and the first bad one after it. It is created with the first job, rewritten with a comment when the list changes, and closed when every job has had a good run again. Closed by hand, an unchanged list comes back [after 7 days](README.md#shared-conventions).

## Working the list

1. Open the bad run and read the step with the red mark. A job without a bad run was not started: look at its page, GitHub says there when it has disabled a workflow.
2. Fix the cause, then start the job with **Run workflow**, or wait for its next run. RSS Publish and the monitors with a failsafe say in their log what they need; their runbooks have the steps.
3. A job that is no longer wanted: take the `schedule` out of its file, or disable it on its page.

## Failsafes

Fewer than 10 workflows with a schedule (`MIN_JOBS`; there were 30 in December 2026), a cron line that cannot be read or an answer of GitHub that is not JSON stops the run: the issue stays as it is, and the workflow opens "Schedule Watch Failed". Nobody watches this check itself: GitHub mails a failed run to the person who last changed its timetable.

## Running it

```bash
node scripts/schedule-watch.mjs     # prints today's list, touches no issue (needs the gh CLI, signed in)
```
