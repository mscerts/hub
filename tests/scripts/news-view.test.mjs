// The view of the News page: the choice in its address, and what is new since the last visit. Offline.
import assert from "node:assert/strict";
import { test } from "node:test";
import { topics } from "../../src/utils/news-topics.mjs";
import {
  addressOf,
  choiceInAddress,
  cleanChoice,
  entryId,
  newSince,
  SAVED,
  VISIT_MS,
} from "../../src/utils/news-view.mjs";
import { SAVED_EXAMS_NEWS } from "../../src/utils/bookmarks-format.mjs";

const NEWS = "https://msfthub.com/news/";

test("a shared address opens the topics it names", () => {
  assert.deepEqual(choiceInAddress(`${NEWS}?topics=exams,beta`), {
    topics: ["exams", "beta"],
    exam: "",
  });
  // unknown topics are left out, and an address without a topic says nothing
  assert.deepEqual(choiceInAddress(`${NEWS}?topics=Beta,nonsense`), {
    topics: ["beta"],
    exam: "",
  });
  for (const query of [
    "",
    "?topics=",
    "?topics=nonsense",
    "?utm_source=x",
    "?exam=",
    "?exam=az-104,az-305",
    "?exam=%22%5D",
  ])
    assert.equal(choiceInAddress(NEWS + query), null, query);
  assert.deepEqual(cleanChoice(undefined), { topics: [], exam: "" });
  assert.deepEqual(cleanChoice({ topics: "beta" }), { topics: [], exam: "" });
});

test("a shared address opens the news of an exam, or of the reader's saved exams", () => {
  assert.deepEqual(choiceInAddress(`${NEWS}?exam=AZ-104`), {
    topics: [],
    exam: "az-104",
  });
  assert.deepEqual(
    choiceInAddress(new URL(SAVED_EXAMS_NEWS, NEWS).href),
    { topics: [], exam: SAVED },
    "the link under the bookmarks",
  );
});

test("the address of a choice opens the same view and keeps the rest of the address", () => {
  const choices = topics.map(({ slug }) => ({ topics: [slug], exam: "" }));
  choices.push(
    cleanChoice({ topics: ["videos", "exams"] }),
    { topics: [], exam: "dp-1000" },
    { topics: ["guides"], exam: SAVED },
  );
  for (const choice of choices)
    assert.deepEqual(choiceInAddress(addressOf(NEWS, choice)), choice);
  assert.equal(
    addressOf(
      `${NEWS}?utm_source=x&topics=hub&exam=sc-200#resources-2026-12-27`,
      {
        topics: ["exams", "beta"],
        exam: "az-104",
      },
    ),
    `${NEWS}?utm_source=x&topics=exams,beta&exam=az-104#resources-2026-12-27`,
  );
  // the same address whichever topic was chosen first
  assert.equal(
    addressOf(NEWS, { topics: ["beta", "exams"] }),
    addressOf(NEWS, { topics: ["exams", "beta"] }),
  );
  assert.equal(addressOf(`${NEWS}?topics=beta`, { topics: [] }), NEWS);
  assert.equal(addressOf(NEWS, { topics: [] }), NEWS);
});

test("an entry is new when it was not on the page at the last visit", () => {
  const day = 24 * 60 * 60 * 1000;
  const first = newSince(null, ["a", "b"], day);
  assert.deepEqual([...first.fresh], []);
  assert.equal(first.since, null);

  const second = newSince(first.record, ["c", "a", "b"], 3 * day);
  assert.deepEqual([...second.fresh], ["c"]);
  assert.equal(second.since, day);

  // a reload is the same visit: the mark stays, also when another entry comes in meanwhile
  const reload = newSince(second.record, ["d", "c", "a", "b"], 3 * day + 1000);
  assert.deepEqual([...reload.fresh], ["d", "c"]);
  assert.equal(reload.since, day);

  // the next visit knows all of them, however old the day of a later entry is
  const third = newSince(
    reload.record,
    ["d", "c", "a", "late", "b"],
    3 * day + 1000 + VISIT_MS,
  );
  assert.deepEqual([...third.fresh], ["late"]);
  assert.equal(third.since, 3 * day + 1000);
});

test("a record that cannot be read counts as a first visit", () => {
  const now = 10 * VISIT_MS;
  for (const stored of [
    undefined,
    "text",
    7,
    [],
    {},
    { at: 1, known: "a", seen: ["a"] },
    { at: 1, known: ["a"], seen: [1] },
    { known: ["a"], seen: ["a"] },
    // a clock that was set back
    { at: now + 1, known: ["a"], seen: ["a"] },
  ]) {
    const { fresh, since, record } = newSince(stored, ["a", "b"], now);
    assert.deepEqual([...fresh], [], JSON.stringify(stored));
    assert.equal(since, null);
    assert.deepEqual(record, {
      at: now,
      since: null,
      known: ["a", "b"],
      seen: ["a", "b"],
    });
  }
});

test("the short id of an entry stays the same and tells entries apart", () => {
  assert.match(
    entryId("urn:msfthub:event:new-exam:az-401:2026-12-28"),
    /^[a-z0-9]{1,7}$/,
  );
  assert.equal(entryId("a"), entryId("a"));
  const ids = Array.from({ length: 5000 }, (_, i) =>
    entryId(`urn:msfthub:event:guide-change:az-${i}:2026-12-28`),
  );
  assert.equal(new Set(ids).size, ids.length);
});
