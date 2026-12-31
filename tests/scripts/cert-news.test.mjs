/**
 * Offline tests of scripts/lib/cert-news.mjs: the certification-title check
 * and the article dedupe. No network, no build, no fixtures beyond the
 * literals here (real Skills Hub style titles and URLs).
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  articleKey,
  canonicalUrl,
  dedupeArticles,
  isCertificationTitle,
  normalizedHeadline,
} from "../../scripts/lib/cert-news.mjs";

const POSITIVE_TITLES = [
  "Exam AZ-104: Administrator Associate study guide update",
  "AB-730 goes live in December",
  "New AI-901 beta opens for registration",
  "DP-700 exam prep: what changed in the skills outline",
  "PL-300 study cram returns next week",
  "MS-102 practice assessment is now available",
  "Practice assessments have moved to AI Skills Navigator",
  "A new practice assessment experience",
  "MD-102 retires in June",
  "MB-330 voucher code for the first 300 readers",
  "GH-700 hands-on guidance for agentic AI",
  "MO-110 skills outline refreshed",
  "Microsoft Certified: Azure Solutions Architect Expert announces retirement",
  "GitHub Certified: Copilot certifications now generally available",
  "Introducing a new Microsoft certification",
  "Introducing a credential based on real work experience",
  "Introducing three credentials for Power Platform",
  "Applied Skills assessment: secure identity and access",
  "New applied skill for GitHub Actions",
  "Exam prep resources for the December window",
  "Certification Renewal policies change in March",
  "The certification exam voucher offer returns",
  "EXAM PREP FOR AZ-900",
  "Announcing Free Certification Vouchers for Students",
];

const NEGATIVE_TITLES = [
  "Beta",
  "beta now open",
  "Grab your badge",
  "Badge",
  "Roundup of this week's links",
  "roundup",
  "A discount inside",
  "Discount",
  "Retirement",
  "Retirement of an old policy",
  "Azure AI Search adds a new vector mode",
  "Windows 11 feature update lands",
  "Power BI releases a new visual",
  "Training course: Introduction to Python",
  "Training on the new dashboard",
  "March 12, 2027",
  "2027-03-12",
  "A walkthrough with an example",
  "We examine the results of the survey",
  "Examples of good documentation",
  "Best practices for assessing your data estate",
  "Security assessment in practice",
  "Use this template for your announcement",
  "The community template got a refresh",
  "Exam dumps shared on social media",
  "brain dumps",
  "",
];

test("isCertificationTitle accepts real certification news", () => {
  for (const title of POSITIVE_TITLES) {
    assert.equal(
      isCertificationTitle(title),
      true,
      `expected positive: ${title}`,
    );
  }
});

test("isCertificationTitle rejects everything else", () => {
  for (const title of NEGATIVE_TITLES) {
    assert.equal(
      isCertificationTitle(title),
      false,
      `expected negative: ${title}`,
    );
  }
});

test("isCertificationTitle rejects non-strings deterministically", () => {
  assert.equal(isCertificationTitle(undefined), false);
  assert.equal(isCertificationTitle(null), false);
  assert.equal(isCertificationTitle(42), false);
});

test("isCertificationTitle is case-insensitive and whitespace-punct tolerant", () => {
  assert.equal(isCertificationTitle("applied skills"), true);
  assert.equal(isCertificationTitle("APPLIED SKILLS"), true);
  assert.equal(isCertificationTitle("Applied\u00A0skills assessment"), true);
  assert.equal(isCertificationTitle("exam!"), true);
  assert.equal(isCertificationTitle("beta-exam"), true);
  // Words that merely contain "exam" are not certification news.
  assert.equal(isCertificationTitle("example"), false);
  assert.equal(isCertificationTitle("examine"), false);
});

test("isCertificationTitle keeps every exam code family distinct", () => {
  const codes = [
    "AZ-104",
    "AB-100",
    "AI-102",
    "DP-420",
    "PL-400",
    "MS-102",
    "MD-102",
    "MB-335",
    "SC-300",
    "GH-500",
    "MO-210",
  ];
  for (const code of codes) {
    assert.equal(isCertificationTitle(`${code} news`), true, code);
  }
  // Codes with the wrong digit count are not real exam codes.
  assert.equal(isCertificationTitle("AZ-12"), false);
  assert.equal(isCertificationTitle("AZ-12345"), false);
  // A different family does not qualify.
  assert.equal(isCertificationTitle("EX-500 news"), false);
});

test("isCertificationTitle rejects dumps even with an exam code in the title", () => {
  assert.equal(isCertificationTitle("AZ-104 exam dumps, free PDF"), false);
  assert.equal(isCertificationTitle("Exam dumps for GH-200"), false);
});

test("canonicalUrl drops tracking parameters and keeps IDs", () => {
  const base =
    "https://techcommunity.microsoft.com/blog/skills-hub-blog/post-1";
  assert.equal(canonicalUrl(`${base}?WT.mc_id=studentamb_165290`), base);
  assert.equal(
    canonicalUrl(`${base}?utm_source=feed&WT.mc_id=x#section`),
    `${base}#section`,
  );
  assert.equal(canonicalUrl(`${base}?WT.mc_id=x&id=42`), `${base}?id=42`);
  assert.equal(canonicalUrl(`${base}/`), `${base}/`);
  // Host case is normalized, path is untouched.
  assert.equal(
    canonicalUrl("HTTPS://Learn.Microsoft.COM/credentials/exams/AZ-900"),
    "https://learn.microsoft.com/credentials/exams/AZ-900",
  );
  // Real URLs with IDs survive; junk does not.
  assert.equal(
    canonicalUrl(
      "https://learn.microsoft.com/credentials/certifications/exams/az-900/practice/assessment?assessmentId=1234&WT.mc_id=x",
    ),
    "https://learn.microsoft.com/credentials/certifications/exams/az-900/practice/assessment?assessmentId=1234",
  );
  assert.equal(canonicalUrl("not a url"), null);
  assert.equal(canonicalUrl(""), null);
  assert.equal(canonicalUrl(undefined), null);
  assert.equal(canonicalUrl("ftp://example.com/post"), null);
});

test("normalizedHeadline collapses punctuation, case and spacing", () => {
  assert.equal(
    normalizedHeadline("Exam AZ-104: Study Guide, Updated!"),
    normalizedHeadline("exam az 104 study guide updated"),
  );
  assert.equal(
    normalizedHeadline("Exam AZ-104: Study Guide, Updated!"),
    "exam az 104 study guide updated",
  );
  assert.equal(normalizedHeadline(undefined), "");
  // A different exam code is a different headline.
  assert.notEqual(
    normalizedHeadline("Exam AZ-104 study guide update"),
    normalizedHeadline("Exam AZ-204 study guide update"),
  );
});

test("articleKey prefers the id, then the canonical URL", () => {
  assert.equal(
    articleKey({ id: "https://example.com/a", url: "https://b.com/" }),
    "https://example.com/a",
  );
  assert.equal(
    articleKey({ url: "https://b.com/?WT.mc_id=x" }),
    "https://b.com/",
  );
  assert.equal(articleKey({ title: "no identity" }), "");
  assert.equal(articleKey(null), null);
});

test("dedupeArticles drops tracking-only URL variants of the same headline", () => {
  const articles = [
    {
      id: "https://techcommunity.microsoft.com/blog/skills-hub-blog/gh-700",
      date: "2026-12-18",
      title: "GitHub Certified: GH-700 study cram",
      url: "https://techcommunity.microsoft.com/blog/skills-hub-blog/gh-700?WT.mc_id=studentamb_165290",
    },
    {
      date: "2026-12-19",
      title: "GitHub Certified: GH-700 study cram",
      url: "https://techcommunity.microsoft.com/blog/skills-hub-blog/gh-700?WT.mc_id=studentamb_165290&ref=feed",
    },
  ];
  const deduped = dedupeArticles(articles);
  assert.equal(deduped.length, 1);
  // The sorted-first dedupe keeps the newest of the duplicates.
  assert.equal(deduped[0].date, "2026-12-19");
});

test("dedupeArticles collapses the same headline at different URLs", () => {
  const title = "New GitHub Certified: Agentic AI Business Professional";
  const newer = {
    date: "2026-12-19",
    title,
    url: "https://techcommunity.microsoft.com/blog/skills-hub-blog/agentic-ai-business",
  };
  const older = {
    id: "https://learn.microsoft.com/credentials/agentic-ai",
    date: "2026-12-18",
    title,
    url: "https://learn.microsoft.com/credentials/certifications/agentic-ai-business",
  };
  const deduped = dedupeArticles([older, newer]);
  assert.equal(deduped.length, 1);
  // The newest wins, whatever the input order was.
  assert.equal(deduped[0].date, "2026-12-19");
  assert.deepEqual(dedupeArticles([newer, older]), deduped);
});

test("dedupeArticles keeps distinct exam codes at the same URL family", () => {
  const articles = [
    {
      date: "2026-12-19",
      title: "GitHub Certified: GH-700 study cram",
      url: "https://techcommunity.microsoft.com/blog/skills-hub-blog/gh-700-cram",
    },
    {
      date: "2026-12-19",
      title: "GitHub Certified: GH-100 study cram",
      url: "https://techcommunity.microsoft.com/blog/skills-hub-blog/gh-100-cram",
    },
  ];
  const deduped = dedupeArticles(articles);
  // Different exam codes are different headlines and different URLs.
  assert.equal(deduped.length, 2);
  assert.deepEqual(dedupeArticles([...articles].reverse()), deduped);
});

test("dedupeArticles preserves distinct exam codes", () => {
  const articles = [
    {
      date: "2026-12-19",
      title: "Study guide update: AZ-104",
      url: "https://techcommunity.microsoft.com/blog/a",
    },
    {
      date: "2026-12-19",
      title: "Study guide update: AZ-204",
      url: "https://techcommunity.microsoft.com/blog/b",
    },
  ];
  assert.equal(dedupeArticles(articles).length, 2);
});

test("dedupeArticles dedupes on a shared stable id, newest first", () => {
  const articles = [
    {
      id: "https://techcommunity.microsoft.com/blog/post-1",
      date: "2026-12-01",
      title: "Old title, new certification",
      url: "https://techcommunity.microsoft.com/blog/first-address",
    },
    {
      id: "https://techcommunity.microsoft.com/blog/post-1",
      date: "2026-12-05",
      title: "Edited title: new certification",
      url: "https://techcommunity.microsoft.com/blog/first-address",
    },
  ];
  const deduped = dedupeArticles(articles);
  assert.equal(deduped.length, 1);
  // The newest carries the edited title; the shared id collapses them.
  assert.equal(deduped[0].title, "Edited title: new certification");
});

test("dedupeArticles dedupes a changed title on the same canonical URL", () => {
  const articles = [
    {
      date: "2026-12-01",
      title: "Old title: a new certification",
      url: "https://techcommunity.microsoft.com/blog/post-1?WT.mc_id=x",
    },
    {
      date: "2026-12-05",
      title: "New title: a new credential",
      url: "https://techcommunity.microsoft.com/blog/post-1",
    },
  ];
  const deduped = dedupeArticles(articles);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].title, "New title: a new credential");
  assert.deepEqual(dedupeArticles([...articles].reverse()), deduped);
});

test("dedupeArticles sorts newest first with a deterministic tie", () => {
  const newest = {
    date: "2026-12-20",
    title: "Certification renewal window opens",
    url: "https://techcommunity.microsoft.com/blog/renewal",
  };
  const mid = {
    date: "2026-12-19",
    title: "Zebra certification announcement",
    url: "https://techcommunity.microsoft.com/blog/zebra",
  };
  const midTie = {
    date: "2026-12-19",
    title: "Alpaca certification announcement",
    url: "https://techcommunity.microsoft.com/blog/alpaca",
  };
  const oldest = {
    date: "2026-12-01",
    title: "Applied Skills for AZ-104",
    url: "https://techcommunity.microsoft.com/blog/applied",
  };
  const undated = {
    title: "Exam prep without a date",
    url: "https://techcommunity.microsoft.com/blog/undated",
  };
  const expected = [newest, midTie, mid, oldest, undated];
  const forward = dedupeArticles([undated, oldest, mid, midTie, newest]);
  const reversed = dedupeArticles(
    [newest, midTie, mid, oldest, undated].reverse(),
  );
  assert.deepEqual(forward, expected);
  assert.deepEqual(reversed, expected);
});

test("dedupeArticles accepts only arrays and never mutates its input", () => {
  assert.deepEqual(dedupeArticles(null), []);
  assert.deepEqual(dedupeArticles(undefined), []);
  const articles = [
    { date: "2026-12-19", title: "Exam prep", url: "https://a.example/x" },
    { date: "2026-12-19", title: "Exam prep", url: "https://a.example/x" },
  ];
  const snapshot = articles.map((article) => ({ ...article }));
  dedupeArticles(articles);
  assert.deepEqual(articles, snapshot);
});

test("dedupeArticles is deterministic across repeated runs", () => {
  const articles = [
    {
      id: "https://techcommunity.microsoft.com/blog/post-1",
      date: "2026-12-20",
      title: "Exam AZ-900: fundamentals refresh",
      url: "https://techcommunity.microsoft.com/blog/post-1",
    },
    {
      date: "2026-12-19",
      title: "Exam AZ-900: fundamentals refresh",
      url: "https://techcommunity.microsoft.com/blog/post-1?WT.mc_id=x",
    },
    {
      date: "2026-12-19",
      title: "Introducing a credential based on real work experience",
      url: "https://techcommunity.microsoft.com/blog/post-2",
    },
  ];
  const once = dedupeArticles(articles);
  assert.deepEqual(dedupeArticles([...articles].reverse()), once);
  assert.deepEqual(dedupeArticles(articles), once);
  assert.equal(once.length, 2);
  // The id-carrying article wins over its tracking-param variant.
  assert.equal(once[0].id, "https://techcommunity.microsoft.com/blog/post-1");
});
