// An in-memory `gh` for the scripts that keep one running issue: { gh, issues, calls }. An issue is
// { number, title, label, body, open, comments }.
export function fakeIssues() {
  const issues = [];
  const calls = [];
  const gh = (args, input) => {
    const call = args.slice(0, 2).join(" ");
    calls.push(call);
    const issue = issues.find((i) => String(i.number) === args[2]);
    switch (call) {
      case "issue list":
        return JSON.stringify(issues.filter((i) => i.open));
      case "issue view":
        return JSON.stringify({ body: issue.body });
      case "issue create":
        issues.push({
          number: issues.length + 1,
          title: args[args.indexOf("--title") + 1],
          label: args[args.indexOf("--label") + 1],
          body: input,
          open: true,
          comments: [],
        });
        return `https://github.com/x/y/issues/${issues.length}`;
      case "issue edit":
        issue.body = input;
        return "";
      case "issue comment":
        issue.comments.push(input);
        return "";
      case "issue close":
        issue.open = false;
        return "";
      case "label list":
        return "[]";
      default:
        return "";
    }
  };
  return { gh, issues, calls };
}
