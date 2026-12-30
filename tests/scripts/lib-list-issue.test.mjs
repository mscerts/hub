// The rule for an issue that a person closes while its list is not empty (scripts/lib/list-issue.mjs): the same list
// comes back after seven days, a changed one at once. Fully offline: an in-memory `gh`.
import assert from "node:assert/strict";
import test from "node:test";
import {
  ASK_AGAIN_DAYS,
  dueAgain,
  keepListIssue,
} from "../../scripts/lib/list-issue.mjs";
import { fakeIssues } from "./helpers/issues.mjs";

const about = { title: "A list", label: "bug" };
const list = (gh, today, body = "| one |") =>
  keepListIssue({ ...about, gh, body, changed: "c", empty: "e", today });

test("the same list stays closed for a week, then a new issue asks again", () => {
  const { gh, issues, closeByHand } = fakeIssues();
  list(gh, "2027-01-04");
  closeByHand("2027-01-05");
  for (const day of ["2027-01-05", "2027-01-06", "2027-01-11"])
    assert.match(list(gh, day), /left #1 closed for now/, day);
  assert.equal(ASK_AGAIN_DAYS, 7);
  assert.equal(list(gh, "2027-01-12"), "created the issue");
  assert.deepEqual(
    issues.map((issue) => issue.state),
    ["closed", "open"],
  );
  // the newest close counts, not the first
  closeByHand("2027-01-13");
  assert.match(list(gh, "2027-01-14"), /left #2 closed for now/);
});

test("a changed list, and any list after the check closed the issue itself, gets an issue at once", () => {
  const changed = fakeIssues();
  list(changed.gh, "2027-01-04");
  changed.closeByHand("2027-01-05");
  assert.equal(
    list(changed.gh, "2027-01-06", "| one |\n| two |"),
    "created the issue",
  );
  const own = fakeIssues();
  list(own.gh, "2027-01-04");
  assert.equal(list(own.gh, "2027-01-05", ""), "closed the issue");
  own.issues[0].closedAt = "2027-01-05T07:10:00Z";
  assert.equal(list(own.gh, "2027-01-06"), "created the issue");
});

test("when GitHub does not say who closed the issue, or when, the check asks early instead of never", () => {
  for (const broken of ["api", "issue view"]) {
    const { gh, issues, closeByHand } = fakeIssues();
    list(gh, "2027-01-04");
    closeByHand("2027-01-05");
    const failing = (args, input) => {
      if (args.slice(0, broken.split(" ").length).join(" ") === broken)
        throw new Error("HTTP 502");
      return gh(args, input);
    };
    assert.equal(list(failing, "2027-01-06"), "created the issue", broken);
    assert.equal(issues.length, 2);
  }
});

test("a check that remembers its last list asks again when nobody has the issue open and no person closed it lately", () => {
  const { gh, closeByHand } = fakeIssues();
  const due = (today) => dueAgain(gh, { ...about, today });
  assert.equal(due("2027-01-04"), true, "there never was an issue");
  list(gh, "2027-01-04");
  assert.equal(due("2027-03-01"), false, "it is open, however old");
  closeByHand("2027-01-05");
  assert.equal(due("2027-01-11"), false);
  assert.equal(due("2027-01-12"), true);
});
