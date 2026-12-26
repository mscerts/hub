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

export interface ContentBundle {
  docs: DocPage[];
  blog: BlogPost[];
  generatedAt: string;
  contentTrust: "untrusted";
}
