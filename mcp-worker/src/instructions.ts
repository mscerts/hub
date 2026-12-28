/**
 * What a client is told when it connects: what the site is, and which tool
 * answers which question. Name a new tool here (tests/http.test.ts checks it).
 */
export const SERVER_INSTRUCTIONS = [
  "msfthub.com is a community site with free study materials for Microsoft certification exams. It is not run by Microsoft. All tools only read.",
  "Which exam to take, or the exams of a product, role or topic: msfthub_search_exams. All exams, or those of one area: msfthub_list_exams.",
  "What a certification needs first, what it counts toward and what usually comes next: msfthub_get_certification_path. All certifications, or those of one tier: msfthub_list_certifications.",
  "Everything for one exam (courses, videos, practice tests, a coming change of its skills, its retirement): msfthub_get_exam. Its hands-on exercises: msfthub_get_exam_labs. The code of an exam that has retired or was renamed is answered with what became of it.",
  "What to learn for each skill of an exam's study guide: msfthub_get_course gives the outline of the course, and with 'section' the training and documentation for one skill group. The exams that have such a course: msfthub_list_courses.",
  "Free and discounted exams: msfthub_list_vouchers, then msfthub_get_voucher for the conditions and the steps. An offer that is not in the list cannot be claimed now.",
  "Booking, taking, retaking and renewing, and how to prepare: msfthub_list_guides, then msfthub_get_guide.",
  "News of the site: msfthub_list_blog_posts, then msfthub_get_blog_post.",
  "Offers, exam dates and skills change. Give the link to the page with your answer, so that people can check it.",
].join("\n");
