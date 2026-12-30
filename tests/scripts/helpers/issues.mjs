// An in-memory `gh` for the scripts that keep one running issue: { gh, issues, calls, closeByHand }. An issue is
// { number, title, label, body, state, comments, closedAt, closedBy }.
export function fakeIssues() {
  const issues = [];
  const calls = [];
  const gh = (args, input) => {
    const flag = (name) => args[args.indexOf(name) + 1];
    const find = (number) => issues.find((i) => String(i.number) === number);
    if (args[0] === "api") {
      calls.push("api");
      return find(args[1].split("/").pop()).closedBy;
    }
    const call = args.slice(0, 2).join(" ");
    calls.push(call);
    const issue = find(args[2]);
    switch (call) {
      case "issue list": {
        const wanted = (i) =>
          i.state === flag("--state") && i.label === flag("--label");
        const fields = flag("--json").split(",");
        return JSON.stringify(
          issues
            .filter(wanted)
            .map((i) => Object.fromEntries(fields.map((f) => [f, i[f]]))),
        );
      }
      case "issue view":
        return JSON.stringify({ body: issue.body });
      case "issue create":
        issues.push({
          number: issues.length + 1,
          title: flag("--title"),
          label: flag("--label"),
          body: input,
          state: "open",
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
        issue.state = "closed";
        issue.closedBy = "Bot";
        return "";
      case "label list":
        return "[]";
      default:
        return "";
    }
  };
  /** A person closes the newest issue on this day (YYYY-MM-DD). */
  const closeByHand = (day) =>
    Object.assign(issues.at(-1), {
      state: "closed",
      closedAt: `${day}T17:30:00Z`,
      closedBy: "User",
    });
  return { gh, issues, calls, closeByHand };
}
