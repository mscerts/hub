/**
 * Cuts the text of a course page into its skill areas and skill groups, so that the server can answer with the outline
 * of a course and with one part of it: a whole course can be longer than an assistant accepts.
 */
import type { CourseArea } from "../src/types.ts";
import { cutAt, linkTitles, plainTitle } from "../src/markdown.ts";

/** The theory behind the tasks of a skill group (docs/courses.md): in its text, but no skill of the study guide. */
const FUNDAMENTALS = "Fundamentals";

/**
 * A course page is written by the course renderer (scripts/lib/course-render.mjs): a note, the audience profile, and
 * then the skill areas (second level), their skill groups (third) and the skills (fourth). `opening` is what stands
 * above the first skill area.
 */
export function cutCourse(text: string): {
  opening: string;
  areas: CourseArea[];
} {
  const { before, parts } = cutAt(2, text);
  const hasSkills = (part: { text: string }) => /^#### /m.test(part.text);
  const first = parts.findIndex(hasSkills);
  const front = first === -1 ? parts : parts.slice(0, first);
  return {
    opening: [before, ...front.map((part) => part.text)]
      .filter(Boolean)
      .join("\n\n"),
    areas: parts.slice(front.length).map((area) => ({
      title: area.title,
      groups: cutAt(3, area.text).parts.map((group) => ({
        title: group.title,
        skills: [...group.text.matchAll(/^#### (.+)$/gm)]
          .map(([, skill = ""]) => plainTitle(skill))
          .filter((skill) => skill !== FUNDAMENTALS),
        resources: linkTitles(group.text).length,
        content: group.text,
      })),
    })),
  };
}
