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
  description?: string;
  category: string;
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
    status?: string;
    retirementDate?: string;
    replacementCode?: string;
  }[];
  /** Certifications that meet its prerequisite: one of them, or all when prerequisitesAll. */
  prerequisites: string[];
  prerequisitesAll: boolean;
  qualifiesToward: string[];
  replacedBy: string[];
  partnerDesignations: { designation: string; required: boolean }[];
  /** What usually comes next, from the Certification Roadmap, by stage. */
  nextSteps: {
    label: string;
    summary?: string;
    certifications: string[];
  }[];
}

export interface ContentBundle {
  docs: DocPage[];
  blog: BlogPost[];
  certifications?: MapCertification[];
  generatedAt: string;
  contentTrust: "untrusted";
}
