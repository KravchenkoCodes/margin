// What the notes ask Claude. Same wording as Dynamic Island (web/js/ai.js and Study.cs): keep them in step.
const MathReply = "Write any maths as LaTeX: $…$ inside a sentence, $$…$$ for an equation on its own line. Use only basic commands.";
const Plain = "Plain text, no Markdown, short: it shows in a small card. " + MathReply;
const Page = "The image is part of a student's notes or homework, often handwritten. If a handwritten symbol is unclear, say what you took it to be. ";

export type Kind = "explain" | "question" | "solution" | "hint" | "quiz" | "grade";

export const Prompts = {
  explain: Page + "Explain it simply. If it is a problem or question, show how to solve it step by step. " + Plain,
  question: (q: string) => Page + "The student asks: " + q + "\nAnswer that. " + Plain,
  solution: "Show the complete worked solution to the problem, step by step, ending with the final answer. " + Plain,
  hint: (level: number) => `A student is stuck on the problem and has asked for hint ${level} of 3. ` + [
    "Hint 1: only point at which idea or principle applies. No equations, nothing from the final answer.",
    "Hint 2: name the method and say what the first step is, without doing it.",
    "Hint 3: do the first step for them and say what comes next."][level - 1] + " Never give the final answer. Two sentences at most. " + Plain,
  quiz: "The student has just studied the material given. Write ONE new practice problem that needs the same method or principle, with different numbers or a different setting, at about the same difficulty. " +
    "It must have one clear answer. Reply in exactly this layout and nothing else:\nTOPIC: a name for the principle, three to six words\nPRINCIPLE: one sentence on the method\n" +
    "PROBLEM: the problem, short enough for a small card\nSOLUTION: the full worked solution, ending with the final answer\nPlain text, no Markdown. " + MathReply,
  grade: "You are marking a student's answer. The problem, the reference solution and the student's answer follow; a handwritten answer is in the image, so judge their working as well as the final answer. " +
    "Accept any answer that is mathematically or logically equivalent to the reference. The first line of your reply must be exactly VERDICT: CORRECT, VERDICT: PARTLY or VERDICT: WRONG. " +
    "Then, in at most three short sentences, say what is right, where it went wrong and how to fix it. Do not repeat the whole solution. " + Plain,
};

/** Demo mode (?demo in the address, or localStorage margin.demo = 1): canned answers, so every button can be tried with no AI. */
export const isDemo = () => {
  if (typeof location !== "undefined" && new URLSearchParams(location.search).has("demo")) localStorage.setItem("margin.demo", "1");
  return typeof localStorage !== "undefined" && localStorage.getItem("margin.demo") === "1";
};

let demoQuiz = 0;
export async function demo(kind: Kind, instruction: string) {
  await new Promise((r) => setTimeout(r, 300));
  switch (kind) {
    case "quiz": demoQuiz++; return `TOPIC: Solving linear equations\nPRINCIPLE: Do the same to both sides until x is alone.\nPROBLEM: Solve $3x + ${demoQuiz} = ${3 * 4 + demoQuiz}$.\nSOLUTION: Subtract ${demoQuiz}: $3x = 12$. Divide by 3: $x = 4$.`;
    case "grade": return "VERDICT: CORRECT\nDemo marking: right method, right answer.";
    case "hint": return "Demo hint " + (instruction.match(/hint (\d)/)?.[1] ?? "1") + ": undo the addition first.";
    case "solution": return "Demo solution:\n$$2x + 3 = 11$$\n$$2x = 8$$\n$$x = 4$$";
    default: return "Demo answer. It reads like a linear equation:\n$$2x + 3 = 11 \\Rightarrow x = 4$$\nSubtract 3 from both sides, then divide by 2.";
  }
}
