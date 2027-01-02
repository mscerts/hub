/** The banner of a study guide change in words (src/utils/guide-changes/notice.mjs). */
export interface SkillsChange {
  /** The day the new skills count from (YYYY-MM-DD), or the month (YYYY-MM) when Microsoft names no day. */
  date: string;
  /** The first day on which `after` holds in place of `before`, and the last day on which anything is said. */
  firstDay: string;
  lastDay: string;
  before: string;
  after: string;
  summary: string;
  /** The old and new words of the reworded tasks, when the change is only a few of them. */
  reworded?: { old: string; new: string }[];
  /** Course pages only: which of the two versions of the course the text is. */
  course?: string;
  /** The page that shows what changed, from the root of the site. */
  path: string;
}

/** A skill group of a course page. */
export interface CourseGroup {
  title: string;
  skills: string[];
  /** How many modules and documentation pages it links. */
  resources: number;
  /** Its text: every link stands under its skill. */
  content: string;
}

/** A skill area of a course page: "Implement and manage storage (15–20%)". */
export interface CourseArea {
  title: string;
  groups: CourseGroup[];
}

export interface DocPage {
  slug: string;
  title: string;
  examName?: string;
  /** Exam pages only: the certification the exam is for ("Microsoft Certified: Azure Administrator Associate"). */
  certification?: string;
  /** Exam pages only: "Beginner", "Intermediate" or "Advanced". */
  level?: string;
  /** Exam pages only: "100 minutes (+20 minutes if you get labs)". */
  examTime?: string;
  /** Exam pages only: how long the certification is valid ("1 year, free online renewal"). */
  validity?: string;
  description?: string;
  category: string;
  /** Exam pages only: the exam's badge on the site ("Beta", "Retiring", ...); an exam without one is generally available. */
  status?: string;
  /** Exam pages only: the day the exam retires or retired (YYYY-MM-DD). */
  retirementDate?: string;
  /** Exam pages only: the code of the exam that replaces it. */
  replacedBy?: string;
  /** Exam and course pages: a change to the skills measured that is ahead or took effect in the last 30 days. */
  skillsChange?: SkillsChange;
  voucherCategory?: "100%" | "50%" | "Special";
  voucherStarts?: string;
  voucherEnds?: string;
  /**
   * The page as Markdown, made by the program of the site's Markdown copies (src/utils/markdown/serializeMdx.ts): its
   * links stand under their heading, with whole addresses. A course page: only what stands above its skill areas.
   */
  body: string;
  /** Course pages only: the course itself. */
  areas?: CourseArea[];
}

/** An exam that has no page of its own any more: it has retired, or goes on under another code. */
export interface FormerExam {
  /** The code: "MS-102". */
  exam: string;
  description?: string;
  certification?: string;
  /** "Retired", or "No longer listed" when Microsoft gives no retirement date. */
  status: string;
  retirementDate?: string;
  replacedBy?: string;
  /** What our page says about it, in one paragraph. */
  about: string;
  /** The archived page, or the page that the old address leads to. */
  url?: string;
  /** The archived page with its labs. */
  labsUrl?: string;
}

/** An offer that nobody can claim now: it is paused, or it has expired and its page is in the archive. */
export interface ClosedOffer {
  slug: string;
  title: string;
  status: string;
  about: string;
  url: string;
}

export interface BlogPost {
  slug: string;
  title: string;
  description: string;
  pubDate: string;
  updatedDate?: string;
  authors: { name: string }[];
  tags: string[];
  readTime: number;
  body: string;
}

/** A certification of the hub's Certification Poster, with what leads to it and what comes after it. */
export interface MapCertification {
  slug: string;
  title: string;
  name: string;
  area: string;
  column: string;
  tier: string;
  retired: boolean;
  learnUrl?: string;
  roles: string[];
  exams: {
    code: string;
    name: string;
    url: string;
    /** These three as in DocPage. */
    status?: string;
    retirementDate?: string;
    replacedBy?: string;
  }[];
  /** Certifications that meet its prerequisite: one of them, or all when prerequisitesAll. */
  prerequisites: string[];
  prerequisitesAll: boolean;
  qualifiesToward: string[];
  replacedBy: string[];
  partnerDesignations: { designation: string; required: boolean }[];
  /** What usually comes next, by level (1 "Next step" to 5 "Stretch or too early"), from the relationships the Certification Roadmap uses. */
  nextSteps: {
    label: string;
    level?: number;
    summary?: string;
    certifications: string[];
    /** Why each certification of the stage is a next step, by certification slug. */
    notes?: Record<string, string>;
    /** The interest each certification of the stage is for, by certification slug, when there is one. */
    interests?: Record<string, string>;
    /** What to take before a certification of the stage, by certification slug ("Take AZ-104 first. ..."). */
    takeFirst?: Record<string, string>;
  }[];
}

export interface ContentBundle {
  docs: DocPage[];
  formerExams: FormerExam[];
  closedOffers: ClosedOffer[];
  blog: BlogPost[];
  certifications?: MapCertification[];
  generatedAt: string;
  contentTrust: "untrusted";
}
