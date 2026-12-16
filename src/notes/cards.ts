// A notes quiz as a normal review card (Settings > Notes > Quizzes: "Add to review" or "Ask each time").
import { makeCards } from "../ai";
import { toCards } from "../cards";
import type { Grade } from "../srs";
import type { CardData, Model } from "../types";
import type { Mark, Quiz } from "./study";

export const FROM_NOTES = "From notes";

/** How the quiz went, as the first review: clean answer Good, hints or nearly Hard, wrong (or answer shown) Again. */
export const gradeFor = (mark: Mark, hinted: boolean): Grade => (mark === "wrong" ? 1 : mark === "partly" || hinted ? 2 : 3);

/** Last line of the worked solution, usually the final answer. */
export const finalAnswer = (solution: string) => solution.trim().split("\n").filter((l) => l.trim()).pop()?.trim() ?? solution;

export function quizCard(q: Quiz): CardData {
  const template = { vars: [], constraints: [], variants: [{ question: q.problem, answer: finalAnswer(q.solution), solution: q.solution }] };
  return { ...toCards(FROM_NOTES, [{ title: q.topic, topic: q.topic, template }], "Notes")[0], tags: ["notes"] };
}

/** Claude rewrites the quiz as a template with random values, so each review shows new numbers. null if it can't. */
export async function asTemplate(q: Quiz, s: { apiKey: string }) {
  const text = `Topic: ${q.topic}\nPrinciple: ${q.principle}\nProblem: ${q.problem}\nSolution: ${q.solution}`;
  const extra = "Make exactly 1 card: this same problem as a template with random values, so each review uses new numbers. Keep the method and difficulty.";
  const res = await makeCards({ kind: "text", text, name: q.topic }, { apiKey: s.apiKey, model: "claude-sonnet-5-5" as Model }, extra);
  return res.cards.find((c) => !c.error) ?? null;
}
