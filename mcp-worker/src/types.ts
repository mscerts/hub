export interface ResourceLink {
  title: string;
  href: string;
  description?: string;
  tab?: string;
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
  blog: BlogPost[];
  certifications?: MapCertification[];
  generatedAt: string;
  contentTrust: "untrusted";
}
