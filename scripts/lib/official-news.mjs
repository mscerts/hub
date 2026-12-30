import { AREA_BY_PREFIX } from "./areas.mjs";
import { isCertificationTitle } from "./cert-news.mjs";

export const channels = new Map([
  ["UCFs5990vNpA2C2ijzgiJ59Q", "Microsoft Learn"],
  ["UCkm6luGCS3hD25jcEhvRMIA", "Microsoft Reactor"],
]);

const validDay = (value) =>
  /^\d{4}-\d\d-\d\d$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;

/** "2027-02-01" -> "February 1, 2027", the way the site writes dates. */
const longDay = (value) =>
  new Date(value).toLocaleDateString("en-US", {
    dateStyle: "long",
    timeZone: "UTC",
  });

export function officialVideos(feeds, day, exams) {
  const videos = [];
  for (const { channelId, videos: entries } of feeds) {
    const publisher = channels.get(channelId);
    if (!publisher) continue;
    for (const { id, title, published } of entries) {
      if (
        !/^[\w-]{11}$/.test(id) ||
        typeof title !== "string" ||
        !isCertificationTitle(title)
      )
        continue;
      const name = title
        .replace(/\s+/g, " ")
        .replace(/\u2014/g, ": ")
        .trim();
      const date = published?.slice(0, 10);
      if (!validDay(date) || date > day || !recent(date, day)) continue;
      const codes = name.toUpperCase().match(/\b[A-Z]{2}-\d{3}\b/g) ?? [];
      if (
        !codes.some((code) => exams.has(code)) &&
        !/\b(?:Microsoft|GitHub) (?:Certified|Certifications?|Applied Skills)\b/i.test(
          name,
        )
      )
        continue;
      if (
        /\b(?:episode|part|module|lesson)\s*#?\d+|\b[A-Z]{2}-\d{4}\b/i.test(
          name,
        )
      )
        continue;
      videos.push({
        id,
        date,
        title: name,
        url: `https://www.youtube.com/watch?v=${id}`,
        publisher,
        category: "Videos",
      });
    }
  }
  return videos;
}

/** What a notice says about a retirement: "now" when another day had been announced before. */
const retires = (before, end) =>
  `${validDay(before) ? "now " : ""}retires on ${longDay(end)}`;

/**
 * The notices with the newly found ones first. A new one takes the place of the
 * older one about the same thing: only the date at the end of their ids differs
 * (`retirement:AZ-400:2027-02-01`) when Microsoft moves a retirement.
 */
export function withNotices(found, notices) {
  const about = (id) => id.replace(/:\d{4}-\d{2}-\d{2}$/, "");
  const replaced = new Set(found.map(({ id }) => about(id)));
  return [...found, ...notices.filter(({ id }) => !replaced.has(about(id)))];
}

/** Whether a day lies at most 30 days before `day`: older things are no news any more. */
const recent = (date, day) =>
  Date.parse(day) - Date.parse(date) <= 30 * 86400000;

/** The address of an exam's page on the hub. */
const examPage = (code) =>
  `/certs/${AREA_BY_PREFIX[code.split("-")[0]]}/${code.toLowerCase()}/`;

// A publication date here is the day the hub reports a verified change.
// Trackers without release dates must never imply a Microsoft launch date.
// `before` (with the `day` of the last comparison) and `after` are the trackers
// of two commits; `assessmentCards` are the exams whose own page links a
// practice assessment in that commit.
export function discoveries(before, after, day, exams) {
  const items = [];
  const add = (id, title, url, category = "Resources") => {
    if (
      !/^https:\/\/learn\.microsoft\.com\/(?:credentials|training)\//.test(
        url,
      ) ||
      /\s/.test(url)
    )
      return;
    items.push({
      id,
      date: day,
      title: title.replace(/\u2014/g, ":"),
      url,
      category,
    });
  };
  const skills = (data) => [
    ...data.skills.active,
    ...data.skills.new,
    ...data.skills.retiring,
  ];
  const known = new Map(skills(before).map((s) => [s.url, s]));
  for (const skill of skills(after)) {
    const old = known.get(skill.url);
    const end = skill.retirementDate;
    if (validDay(end) && end >= day && old?.retirementDate !== end)
      add(
        `skill-end:${skill.url}:${end}`,
        `Applied Skills: ${skill.name} ${retires(old?.retirementDate, end)}`,
        skill.url,
        "Certification news",
      );
    else if (!old && !end && !after.skills.retiring.includes(skill))
      add(
        `skill:${skill.url}`,
        `New on Microsoft Learn: Applied Skills: ${skill.name}`,
        skill.url,
        "Certification news",
      );
  }
  // A practice assessment is news once our exam page links it: it can be on AI
  // Skills Navigator, behind a sign-in, or carry the address of another
  // certification, so a person checks it first. Only an exam that was waiting
  // for one counts, not a page added with an assessment that has long existed.
  for (const { code } of before.content.practiceAssessments) {
    if (
      !exams.has(code) ||
      before.assessmentCards.has(code) ||
      !after.assessmentCards.has(code)
    )
      continue;
    items.push({
      id: `assessment:${code}`,
      date: day,
      title: `Exam ${code}: the free practice assessment is available`,
      url: examPage(code),
      category: "Resources",
    });
  }
  for (const course of after.courses.courses) {
    const { code, title, url, kind, state } = course;
    if (
      kind !== "exam" ||
      state !== "active" ||
      !exams.has(code) ||
      !url.startsWith("/training/courses/")
    )
      continue;
    const availability = (data) =>
      data.content.courses.find(
        (c) => c.code === code && !c.removedAt && !c.missingSince,
      );
    const current = availability(after);
    if (
      !current ||
      (current.availableOn &&
        (!validDay(current.availableOn) || current.availableOn > day))
    )
      continue;
    // New is what Microsoft has just added to its catalog, or a course whose
    // announced day has come since the last comparison. The course of an older
    // exam is not: the hub only begins to watch it with a page for the exam.
    const known = before.courses.courses.some((c) => c.key === course.key);
    const watched = before.content.courses.find((c) => c.code === code);
    const added = !known || (!watched && recent(course.firstSeen, day));
    const opened = watched?.availableOn > before.day;
    if (!added && !opened) continue;
    add(
      `course:${course.key}`,
      `${code} course available: ${title}`,
      `https://learn.microsoft.com${url}?WT.mc_id=studentamb_165290`,
    );
  }
  for (const { code, retirementDate: end, area } of after.retirements.exams) {
    if (
      !exams.has(code) ||
      AREA_BY_PREFIX[code.split("-")[0]] !== area ||
      !validDay(end) ||
      end <= day
    )
      continue;
    const old = before.retirements.exams.find((e) => e.code === code);
    if (old?.retirementDate === end) continue;
    items.push({
      id: `retirement:${code}:${end}`,
      date: day,
      title: `Exam ${code} ${retires(old?.retirementDate, end)}`,
      url: examPage(code),
      category: "Exams",
    });
  }
  if (items.length > 12)
    throw new Error(
      "Review unusually large Microsoft credential change before publishing",
    );
  return items;
}
