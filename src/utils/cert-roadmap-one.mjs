// The short route of the Certification Roadmap: one answer per question, ending in exactly one certification to
// take next (the Office apps list their Associate exams instead). Nothing of it is written twice. Its questions
// are single-choice copies of the learning plan's questions, its results are picked from the plan's results, and
// for someone who holds a certification both come from the relationships (cert-relations.json, as `nextSteps`).
// What cannot be derived is in the `oneCertification` block of src/data_files/cert-roadmap.json: the first
// question, the wording of a question that asks for one answer, what "I am not sure" leads to, and which exam to
// take when a result has several.

export const UNSURE_LABEL = "I am not sure yet";

/** The step of the short route that copies a step of the plan. */
export const oneStepId = (id) => `one-${id}`;

const capitalised = (text) => text.charAt(0).toUpperCase() + text.slice(1);
/** "Azure Administrator Associate", "Word Expert": a certification's name without the program and the Office edition. */
const shortTitle = (title) =>
  title
    .replace(
      /^(?:(?:Microsoft(?: 365)?|GitHub) Certified|Microsoft Office Specialist): /,
      "",
    )
    .replace(/ \(Microsoft 365 Apps\)$/, "");

/**
 * What can come next for the holder of a certification, the most recommended first: each step of its `nextSteps`
 * entry with the exam to take now (`pick`). A step that needs another exam first (AZ-700 after AZ-900 needs
 * AZ-104) picks that one, and `order` is the way there. Level 5 (stretch or too early) is not a next
 * certification, unless there is nothing else; neither is a step behind a choice of several exams.
 */
export function nextCandidates(entry) {
  const steps = [entry, ...(entry?.after ?? [])].flatMap((stage) =>
    (stage?.steps ?? []).map((step) => ({ ...step, level: stage.level })),
  );
  const byExam = new Map(steps.map((step) => [step.exam, step]));
  const candidates = [];
  for (const step of steps) {
    const order = [step.exam];
    let first = step.first;
    while (first?.exams.length === 1 && !order.includes(first.exams[0])) {
      order.unshift(first.exams[0]);
      first = byExam.get(order[0])?.first;
    }
    if (first && first.exams.length > 1) continue;
    candidates.push({ ...step, pick: order[0], order });
  }
  const usual = candidates.filter((step) => !(step.level > 4));
  return usual.length > 0 ? usual : candidates;
}

/**
 * The roadmap with the short route in front of the learning plan: a new first question (`goal`) and the steps
 * (`one-<step>`) and results (`r-one-<...>`, `single`) behind its first answer. The plan is left as it is.
 * @param {any} plan the roadmap of the learning plan (withHeldResults)
 * @param {any} config the `oneCertification` block of the data file
 * @param {{ titles: Map<string, string>, experts: Set<string> }} facts
 */
export function withOneCertification(plan, config, { titles, experts }) {
  const steps = {};
  const results = {};
  const titleOf = (code) => titles.get(code) ?? `Exam ${code}`;

  const addResult = (id, exam, summary, plannedAt, heldExam) => {
    results[id] = {
      title: titleOf(exam),
      summary,
      single: true,
      ...(heldExam ? { heldExam } : {}),
      exams: [{ code: exam, role: "start" }],
      next: { label: "See the full learning plan from here", to: plannedAt },
    };
    return id;
  };

  /** The one exam of a result of the plan. */
  const pickOf = (id, replacing) => {
    const result = plan.results[id];
    // a result without an exam (retired exams without a successor) is shown as it is
    if (result.exams.length === 0) return id;
    const target = result.exams
      .filter((exam) => exam.role === "start")
      .map((exam) => exam.code);
    const key = id.replace(/^r-/, "");
    // the holder of a retired exam wants its successor, not the exam before it
    if (replacing) {
      const exam = target.at(-1);
      return addResult(
        `r-one-new-${key}`,
        exam,
        experts.has(exam)
          ? `${result.summary} It is an Expert certification, so it also needs an active prerequisite certification: the full plan lists the ones that count.`
          : result.summary,
        id,
      );
    }
    const split = config.splits?.[id];
    if (split) {
      steps[oneStepId(key)] = {
        question: split.question,
        one: true,
        answers: split.answers.map((answer) => ({
          label: answer.label,
          next: addResult(
            `r-one-${key}-${answer.exam.toLowerCase()}`,
            answer.exam,
            answer.summary,
            id,
          ),
        })),
      };
      return oneStepId(key);
    }
    const exam = config.picks?.[id] ?? target[0];
    const goal = target.includes(exam)
      ? target.filter((code) => code !== exam)
      : target;
    return addResult(
      `r-one-${key}`,
      exam,
      goal.length > 0
        ? `Take ${exam} first, then ${goal.join(" and ")}. ${result.summary}`
        : result.summary,
      id,
    );
  };

  /** What comes next for the holder of `code`: a question about their interest, or the result when there is one. */
  const after = (id) => {
    const held = plan.results[id].heldExam;
    const candidates = nextCandidates(plan.nextSteps?.[held]);
    // nothing comes after it: the plan's result says so
    if (candidates.length === 0) return id;
    const key = held.toLowerCase();
    const resultOf = (step) =>
      addResult(
        `r-one-${key}-${step.exam.toLowerCase()}`,
        step.pick,
        step.order.length > 1
          ? `The recommended order is ${step.order.join(", then ")}. ${step.text}`
          : step.text,
        id,
        held,
      );
    if (candidates.length === 1) return resultOf(candidates[0]);
    const named = candidates.map((step) => ({
      step,
      label: step.interest
        ? capitalised(step.interest)
        : `${shortTitle(titleOf(step.exam))} (${step.exam})`,
    }));
    const preferred = config.unsureAfter?.[held];
    const usual =
      candidates.find((step) => step.exam === preferred) ?? candidates[0];
    steps[`one-after-${key}`] = {
      question: `What would you like to do after ${held}?`,
      one: true,
      answers: [
        ...named.map(({ step, label }) => ({
          label:
            named.filter((other) => other.label === label).length > 1
              ? `${label} (${step.exam})`
              : label,
          next: resultOf(step),
        })),
        { label: UNSURE_LABEL, next: resultOf(usual) },
      ],
    };
    return `one-after-${key}`;
  };

  /** A result that lists a few exams to choose from, in place of the answers it `replaces` (the Office apps). */
  const listOf = (list, id) => {
    results[list.id] = {
      title: list.title,
      summary: list.summary,
      single: true,
      list: true,
      exams: list.exams.map((code) => ({ code, role: "start" })),
      next: { label: list.next, to: id },
    };
    return list.id;
  };

  const copied = new Set();
  const copy = (id, replacing) => {
    const target = oneStepId(id);
    if (copied.has(id)) return target;
    copied.add(id);
    const step = plan.steps[id];
    const wording = config.questions?.[id] ?? {};
    const list = config.lists?.[id];
    const help = "help" in wording ? wording.help : step.help;
    const lead = (next) =>
      next in plan.steps
        ? copy(next, replacing)
        : plan.results[next].heldExam
          ? after(next)
          : pickOf(next, replacing);
    // set before its answers, so the steps keep the order of the questions
    steps[target] = {
      question:
        wording.question ??
        (id.startsWith("certified-")
          ? "Which certification do you want to build on?"
          : step.question),
      ...(help ? { help } : {}),
      one: true,
      answers: [],
    };
    steps[target].answers = [
      ...step.answers
        .filter(
          (answer) =>
            !answer.exclusive && !list?.replaces.includes(answer.next),
        )
        .map((answer) => ({ label: answer.label, next: lead(answer.next) })),
      ...(list ? [{ label: list.label, next: listOf(list, id) }] : []),
      ...(wording.unsure
        ? [{ label: UNSURE_LABEL, next: pickOf(wording.unsure, false) }]
        : []),
    ];
    return target;
  };

  steps[config.goal.id] = {
    question: config.goal.question,
    ...(config.goal.help ? { help: config.goal.help } : {}),
    answers: [
      { label: config.goal.one, next: config.start.id },
      { label: config.goal.plan, next: plan.start },
    ],
  };
  steps[config.start.id] = {
    question: config.start.question,
    one: true,
    answers: [],
  };
  steps[config.start.id].answers = config.start.answers.map((answer) => ({
    label: answer.label,
    next: copy(answer.next, answer.next.startsWith("retired-")),
  }));
  for (const id of [...Object.keys(steps), ...Object.keys(results)])
    if (id in plan.steps || id in plan.results)
      throw new Error(
        `cert-roadmap.json: "${id}" is derived for the short route and must not be written`,
      );
  return {
    ...plan,
    start: config.goal.id,
    planStart: plan.start,
    steps: { ...steps, ...plan.steps },
    results: { ...plan.results, ...results },
  };
}
