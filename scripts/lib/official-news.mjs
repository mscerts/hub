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
      if (
        !validDay(date) ||
        date > day ||
        Date.parse(day) - Date.parse(date) > 30 * 86400000
      )
        continue;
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

// A publication date here is the day the hub reports a verified change.
// Trackers without release dates must never imply a Microsoft launch date.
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
        `Applied Skills: ${skill.name} retires on ${longDay(end)}`,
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
  for (const { code, state, url, assessmentId } of after.content
    .practiceAssessments) {
    if (
      !exams.has(code) ||
      state !== "link" ||
      !assessmentId ||
      before.content.practiceAssessments.some(
        (p) => p.code === code && p.state === "link",
      )
    )
      continue;
    if (
      !url?.includes(`/exams/${code.toLowerCase()}/practice/assessment?`) ||
      new URL(url).searchParams.get("assessmentId") !== String(assessmentId)
    )
      continue;
    add(
      `assessment:${code}:${assessmentId}`,
      `${code} practice assessment available on Microsoft Learn`,
      url,
    );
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
    const old = availability(before);
    if (
      old &&
      (!old.availableOn || old.availableOn <= before.day) &&
      before.courses.courses.some(
        (c) => c.key === course.key && c.state === "active",
      )
    )
      continue;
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
    if (
      before.retirements.exams.some(
        (e) => e.code === code && e.retirementDate === end,
      )
    )
      continue;
    items.push({
      id: `retirement:${code}:${end}`,
      date: day,
      title: `Exam ${code} retires on ${longDay(end)}`,
      url: `/certs/${area}/${code.toLowerCase()}/`,
      category: "Exams",
    });
  }
  if (items.length > 12)
    throw new Error(
      "Review unusually large Microsoft credential change before publishing",
    );
  return items;
}
