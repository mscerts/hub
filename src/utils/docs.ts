export interface DocsHero {
  title: string;
  tagline?: string;
  image?: { src: string; width: number; height: number };
  actions?: {
    text: string;
    link: string;
    variant?: "primary" | "secondary" | "minimal";
  }[];
}

export function docsPath(id: string): string {
  return id === "wiki" || id === "certs"
    ? "/certs/"
    : `/certs/${id.toLowerCase()}/`;
}

export function docsSectionLabel(id: string): string {
  const section = id.split("/")[0];

  switch (section) {
    case "guide":
      return "Certification Program Guide";
    case "prepare":
      return "How to Prepare";
    case "labs":
      return "Exam Labs";
    case "vouchers":
      return "Discounted Exam Vouchers";
    case "courses":
      return "Training Courses";
    case "studyguides":
      return "Study Guides";
    case "azure":
    case "aibusiness":
    case "dynamics":
    case "github":
    case "microsoft365":
    case "office":
    case "power":
    case "security":
      return "Exam Study Materials";
    default:
      return "Microsoft Certification Hub";
  }
}
