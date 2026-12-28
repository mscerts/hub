/**
 * The parts of a study guide course that can be asked for one by one. A whole course has up to 300,000 characters, and
 * Claude for one accepts about 150,000 in an answer, so a course is answered with its outline first.
 */
import type { CourseArea } from "./types.ts";

/** A skill area is answered as a whole up to this many characters, a longer one with the list of its skill groups. */
export const MAX_AREA = 50_000;

/** A skill area ("2") or one of its skill groups ("2.1"). */
export interface Section {
  section: string;
  title: string;
  /** Skill groups only: the title of their area, and the skills. */
  area?: string;
  skills?: string[];
  content: string;
}

/** The skill areas and groups of a course with their numbers, and the skills of each group. */
export const outlineOf = (areas: CourseArea[]) =>
  areas.map((area, i) => ({
    section: `${i + 1}`,
    title: area.title,
    groups: area.groups.map(({ title, resources, skills }, j) => ({
      section: `${i + 1}.${j + 1}`,
      title,
      resources,
      skills,
    })),
  }));

const sectionsOf = (areas: CourseArea[]): Section[] =>
  areas.flatMap((area, i) => [
    {
      section: `${i + 1}`,
      title: area.title,
      content: [
        `## ${area.title}`,
        ...area.groups.map((group) => group.content),
      ].join("\n\n"),
    },
    ...area.groups.map((group, j) => ({
      section: `${i + 1}.${j + 1}`,
      title: group.title,
      area: area.title,
      skills: group.skills,
      content: group.content,
    })),
  ]);

/** The words of a title, without its share of the exam: "Implement storage (15–20%)" -> "implement storage". */
const wordsOf = (title: string): string =>
  title
    .toLowerCase()
    .replace(/\([^()]*%\)/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * The parts of a course that `wanted` can mean: by number, else by the title of an area or a group, else by a skill,
 * else by words that stand next to each other in one of them. More than one when the words do not tell them apart.
 */
export function findSections(areas: CourseArea[], wanted: string): Section[] {
  const sections = sectionsOf(areas);
  const number = /^\s*(\d+(?:\.\d+)?)\.?\s*$/.exec(wanted)?.[1];
  if (number) return sections.filter(({ section }) => section === number);
  const words = wordsOf(wanted);
  if (!words) return [];
  const has = (title: string) => ` ${wordsOf(title)} `.includes(` ${words} `);
  for (const fits of [
    ({ title }: Section) => wordsOf(title) === words,
    ({ skills = [] }: Section) =>
      skills.some((skill) => wordsOf(skill) === words),
    ({ title, skills = [] }: Section) => has(title) || skills.some(has),
  ]) {
    const found = sections.filter(fits);
    if (found.length > 0) return found;
  }
  return [];
}
