export interface ResourceLink {
  title: string;
  href: string;
  description?: string;
  tab?: string;
}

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
  /** Course pages only: which of the two versions of the course the text is. */
  course?: string;
  /** The page that shows what changed, from the root of the site. */
  path: string;
}

export interface DocPage {
  slug: string;
  title: string;
  examName?: string;
  /** Exam pages only: the certification the exam is for ("Microsoft Certified: Azure Administrator Associate"). */
  certification?: string;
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
  links: ResourceLink[];
  body: string;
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

export interface ContentBundle {
  docs: DocPage[];
  blog: BlogPost[];
  generatedAt: string;
  contentTrust: "untrusted";
}
