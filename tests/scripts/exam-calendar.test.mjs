import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CALENDAR_NAME,
  calendarEntries,
  calendarFile,
} from "../../src/utils/exam-calendar.mjs";

const NOW = new Date("2026-12-30T17:00:00Z");
const PAGES = {
  docsIds: ["azure/az-400", "azure/az-104", "github/gh-300"],
  archiveIds: ["azure/az-800"],
};
const entries = (options) =>
  calendarEntries({ ...PAGES, now: NOW, ...options });
const brief = (list) => list.map(({ day, title }) => `${day} ${title}`);

test("calendarEntries: an exam retires on Microsoft's day, and the entry stays for half a year", () => {
  const retiringExams = [
    {
      code: "AZ-400",
      name: "Designing and Implementing Microsoft DevOps Solutions",
      retirementDate: "2027-02-01",
      replacementCode: "AZ-401",
    },
    { code: "AZ-800", retirementDate: "2026-09-30" },
    { code: "PL-600", retirementDate: "2026-06-30" },
  ];
  const [past, coming, ...more] = entries({ retiringExams });
  assert.deepEqual(more, []);
  assert.deepEqual(past, {
    id: "retirement-AZ-800",
    day: "2026-09-30",
    title: "Exam AZ-800 retires",
    text: "Microsoft retires Exam AZ-800.",
    link: "/certs/archive/azure/az-800/",
  });
  assert.equal(
    coming.text,
    "Microsoft retires Exam AZ-400: Designing and Implementing Microsoft DevOps Solutions. Its replacement is Exam AZ-401.",
  );
  assert.equal(coming.link, "/certs/azure/az-400/");
});

test("calendarEntries: a study guide change once, on the day the skills change", () => {
  const log = {
    "AZ-104": [
      // announced, and in effect since
      {
        kind: "announced",
        date: "2026-12-18",
        seen: "2026-11-20",
        summary: "Added 1 task.",
      },
      { kind: "changed", date: "2026-12-18", summary: "Added 1 task." },
      { kind: "withdrawn", date: "2027-01-05", seen: "2026-12-20" },
      {
        kind: "announced",
        date: "2027-01-19",
        seen: "2026-12-22",
        summary: "Reworded two tasks.",
        dateNote: "Microsoft moved the day.",
      },
    ],
    // a guide that names only the month
    "GH-300": [
      {
        kind: "announced",
        date: "2027-03",
        seen: "2026-12-29",
        summary: "Removed 2 tasks.",
      },
    ],
    // a retired exam has no change page any more
    "AZ-800": [
      { kind: "changed", date: "2026-08-01", summary: "Added 2 tasks." },
    ],
    // no page on the hub
    "XX-100": [{ kind: "changed", date: "2026-12-01", summary: "Nothing." }],
  };
  const list = entries({ changeLog: (code) => log[code] ?? [] });
  assert.deepEqual(brief(list), [
    "2026-08-01 Exam AZ-800: study guide changes",
    "2026-12-18 Exam AZ-104: study guide changes",
    "2027-01-19 Exam AZ-104: study guide changes",
    "2027-03-01 Exam GH-300: study guide changes in March 2027",
  ]);
  assert.deepEqual(
    list.map(({ link }) => link),
    [
      "/certs/archive/azure/az-800/",
      "/certs/changelog/az-104/",
      "/certs/changelog/az-104/",
      "/certs/changelog/gh-300/",
    ],
  );
  assert.equal(list[2].text, "Microsoft moved the day. Reworded two tasks.");
});

test("calendarEntries: the last day of an offer, when its page states one", () => {
  const voucher = (id, data) => ({
    id: `vouchers/${id}`,
    data: { title: id, voucherCategory: "50%", ...data },
  });
  const day = new Date("2027-01-31T00:00:00Z");
  const list = entries({
    vouchers: [
      voucher("datadays", {
        title: "Data Days",
        description: "Half price.",
        voucherEnds: day,
      }),
      voucher("no-day", {}),
      voucher("draft", { voucherEnds: day, draft: true }),
      // a paused offer has no category
      voucher("paused", { voucherEnds: day, voucherCategory: undefined }),
      voucher("long-over", { voucherEnds: new Date("2026-03-31T00:00:00Z") }),
    ],
  });
  assert.deepEqual(list, [
    {
      id: "vouchers-datadays",
      day: "2027-01-31",
      title: "Last day of the offer: Data Days",
      text: "Half price.",
      link: "/certs/vouchers/datadays/",
    },
  ]);
});

test("calendarFile: all-day entries that keep their id, with text and line lengths a calendar app can read", () => {
  const entry = {
    id: "study-guide-AB-100-2026-12-31",
    day: "2026-12-31",
    title: "Exam AB-100: changes, all of them; a \\ too",
    text: "Plan +10, Design +5, Deploy −20 points. ".repeat(4).trim(),
    link: "/certs/changelog/ab-100/",
  };
  const file = calendarFile([entry], {
    siteUrl: "https://msfthub.com",
    now: NOW,
  });
  assert.ok(file.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:"));
  assert.ok(file.endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n"));
  assert.doesNotMatch(file, /[^\r]\n/);
  const lines = file.split("\r\n");
  for (const line of lines) assert.ok(Buffer.byteLength(line) <= 75, line);

  const unfolded = file.replaceAll("\r\n ", "").split("\r\n");
  const text = entry.text.replaceAll(",", "\\,");
  for (const line of [
    `X-WR-CALNAME:${CALENDAR_NAME}`,
    "UID:study-guide-ab-100-2026-12-31@msfthub.com",
    "DTSTAMP:20261230T000000Z",
    "DTSTART;VALUE=DATE:20261231",
    "DTEND;VALUE=DATE:20270101",
    "SUMMARY:Exam AB-100: changes\\, all of them\\; a \\\\ too",
    `DESCRIPTION:${text}\\n\\nhttps://msfthub.com/certs/changelog/ab-100/`,
    "URL:https://msfthub.com/certs/changelog/ab-100/",
  ])
    assert.ok(unfolded.includes(line), line);
  assert.equal(
    file,
    calendarFile([entry], {
      siteUrl: "https://msfthub.com",
      now: new Date("2026-12-30T01:00:00Z"),
    }),
    "the same on the whole day",
  );
});

test("calendarFile: a calendar without entries is still one", () => {
  const file = calendarFile([], { siteUrl: "https://msfthub.com", now: NOW });
  assert.doesNotMatch(file, /VEVENT/);
  assert.match(file, /^BEGIN:VCALENDAR[\s\S]+END:VCALENDAR\r\n$/);
});
