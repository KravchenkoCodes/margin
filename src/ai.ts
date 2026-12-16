// Lecture -> card templates with Claude.
import { invoke, isTauri } from "@tauri-apps/api/core";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { checkTemplate } from "./engine";
import type { Model, Template } from "./types";

z.config({ jitless: true }); // the desktop app's CSP blocks eval, which zod's fast path probes for

const DeckSchema = z.object({
  deck: z.string(),
  cards: z.array(
    z.object({
      title: z.string(),
      topic: z.string(),
      vars: z.array(z.object({ name: z.string(), expr: z.string() })),
      constraints: z.array(z.string()),
      variants: z.array(z.object({ question: z.string(), answer: z.string(), solution: z.string() })),
    }),
  ),
});
export type GeneratedDeck = z.infer<typeof DeckSchema>;

export const SYSTEM = String.raw`You write spaced-repetition cards for university engineering, maths and computer science students.
Each card is a GENERATOR, not a fixed question: every review it is re-instantiated with new random numbers and a randomly chosen variant, so the student must apply the idea, not remember an answer.

TEMPLATE FORMAT
- vars: ordered list of {name, expr}. expr is a math.js expression evaluated in order; later vars may use earlier ones.
  Random helpers: randint(a,b) inclusive integer, randnz(a,b) non-zero integer, randf(a,b,dp) decimal, choice(x,y,z) pick one.
  Any math.js function works: sqrt, sin (radians), atan2, log, log2, exp, factorial, combinations, det, inv, complex(re,im), pi, e.
  Symbolic: expr("a*x^2 + b*x") substitutes current numeric vars and simplifies; derivative(f, 'x') differentiates (use single quotes for strings inside expressions).
  Lists: mats = ["steel","copper"] then mats[i] (1-based).
- constraints: boolean math.js expressions; values are re-drawn until all hold (e.g. "p != q", "b^2 - 4*a*c > 0").
- variants: 2-3 per card, each {question, answer, solution}. Variants are different TWISTS on the same concept: forward vs inverse problem, numeric vs symbolic, a physical application, "find the input that gives this output", spot-the-error. All variants share the vars.
- In question/answer/solution text, {{expr}} is replaced by the evaluated math.js expression (numbers are shown to 4 s.f.; use sf(x, n) to round).
  Helpers for nice LaTeX: signed(b) gives "+ 3" or "- 3" (use for middle terms: "x^2 {{signed(b)}}x"), coef(a) gives "" for 1 and "-" for -1 (use for leading coefficients).
- Text is Markdown-lite with LaTeX: $inline$ and $$display$$, **bold**, ` + "`code`" + String.raw` and fenced code blocks for programming questions.
- When {{...}} sits inside LaTeX braces, add spaces: x^{ {{n}} }, \frac{ {{a}} }{ {{b}} }. Never write {{{.

QUALITY RULES
- Choose ranges and constraints so answers are clean (integers or short decimals) and never degenerate (no division by zero, no 0x or 1x terms).
- Build the answer from chosen values backwards when that keeps numbers nice (pick the roots, then build the polynomial).
- Every answer must be exactly correct for every possible draw. Double-check algebra.
- solution: 1-3 short sentences with the key step or formula, not a full essay.
- Cover the lecture's core, examinable ideas: 6-15 cards. Skip trivia, history and admin.
- Conceptual ideas with no numbers are fine: leave vars empty and make the variants ask the idea from different angles.
- title: short (2-5 words). topic: the lecture's sub-topic. deck: the module or lecture name.`;

export const USER = (extra: string) =>
  `Make cards from the attached lecture.${extra ? `\nFocus: ${extra}` : ""}\nReturn JSON matching the schema.`;

export interface Checked {
  title: string;
  topic: string;
  template: Template;
  error: string | null;
}

export function checkDeck(raw: unknown): { deck: string; cards: Checked[] } {
  const d = DeckSchema.parse(raw);
  return {
    deck: d.deck,
    cards: d.cards.map((c) => {
      const template: Template = { vars: c.vars, constraints: c.constraints, variants: c.variants };
      return { title: c.title, topic: c.topic, template, error: checkTemplate(template) };
    }),
  };
}

export type Source =
  | { kind: "pdf"; base64: string; name: string }
  | { kind: "text"; text: string; name: string }
  | { kind: "image"; base64: string; text: string; name: string }; // a boxed selection plus what surrounds it

export async function generate(
  src: Source,
  opts: { apiKey: string; model: Model; extra: string; onProgress?: (chars: number) => void; baseURL?: string },
) {
  const { baseURL } = opts; // tests only; the app always hits api.anthropic.com
  const client = new Anthropic({ apiKey: opts.apiKey, dangerouslyAllowBrowser: true, ...(baseURL ? { baseURL } : {}) });
  const doc =
    src.kind === "pdf"
      ? ({ type: "document", source: { type: "base64", media_type: "application/pdf", data: src.base64 }, title: src.name } as const)
      : ({ type: "document", source: { type: "text", media_type: "text/plain", data: src.text }, title: src.name } as const);
  const image = src.kind === "image" ? [{ type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data: src.base64 } }] : [];
  // Haiku has no server-side refusal fallback; the larger models fall back automatically if they decline.
  const fallback = opts.model === "claude-haiku-5-5" ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };
  const stream = client.beta.messages.stream({
    model: opts.model,
    max_tokens: 64000,
    system: SYSTEM,
    output_config: { effort: "high", format: betaZodOutputFormat(DeckSchema) },
    messages: [{ role: "user", content: [...image, doc, { type: "text", text: USER(opts.extra) }] }],
    ...fallback,
  });
  let chars = 0;
  stream.on("text", (t) => {
    chars += t.length;
    opts.onProgress?.(chars);
  });
  // Track the stop reason ourselves: the SDK's JSON parse fails first when output is truncated or refused.
  let stop: string | null = null;
  stream.on("streamEvent", (ev) => {
    if (ev.type === "message_delta") stop = ev.delta.stop_reason;
  });
  const stopError = () =>
    stop === "refusal" ? new Error("Claude declined this document.")
    : stop === "max_tokens" ? new Error("Output was cut off. Try a shorter lecture or add a focus.")
    : null;
  let msg;
  try {
    msg = await stream.finalMessage();
  } catch (e) {
    if (e instanceof Anthropic.APIError) throw e;
    throw stopError() ?? new Error("Claude's reply was not valid card JSON. Try again.");
  }
  const err = stopError();
  if (err) throw err;
  if (!msg.parsed_output) throw new Error("Claude's reply was not valid card JSON. Try again.");
  return checkDeck(msg.parsed_output);
}

/** Bridge to the Rust side (src-tauri/src/lib.rs). Only unit tests run without it. */
export type Desktop = {
  claudeStatus(): Promise<{ ok: boolean; version?: string; error?: string }>;
  generate(r: { system: string; schema: string; prompt: string; model: string; pdfBase64?: string; imageBase64?: string }): Promise<Reply>;
  ask(r: { system: string; prompt: string; model: string; imageBase64?: string }): Promise<Reply>;
  capture(rect: { x: number; y: number; width: number; height: number }): Promise<string>;
  readApkg(bytes: ArrayBuffer): Promise<Reply>;
};
type Reply = { ok: true; data: unknown } | { ok: false; error: string };
/** Only in the Windows app (Tauri). Missing in the web version (iPad, phone, browser): there Claude is reached with an API key only. */
export const desktop: Desktop | undefined = isTauri() ? {
  claudeStatus: () => invoke("claude_status"),
  generate: (req) => invoke("claude_generate", { req }),
  ask: (req) => invoke("claude_ask", { req }),
  readApkg: (bytes) => invoke("read_apkg", bytes), // raw body: no JSON copy of a large file
  capture: async (box) => crop(await invoke<string>("capture"), box),
} : undefined;
export const NO_KEY = "Add your Claude API key in Settings. The web version can't use your Claude plan.";

/** Cuts the boxed part (CSS pixels) out of a whole-window PNG (device pixels), at most 1600 px wide, as base64 PNG. */
async function crop(png: string, box: { x: number; y: number; width: number; height: number }) {
  const img = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: "image/png" }));
  const k = img.width / innerWidth;
  const [x, y, w, h] = [box.x, box.y, box.width, box.height].map((n) => Math.round(n * k));
  const scale = Math.min(1, 1600 / w);
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
  canvas.getContext("2d")!.drawImage(img, x, y, w, h, 0, 0, canvas.width, canvas.height);
  const url = await new Promise<string>((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as string);
    r.onerror = () => fail(r.error);
    canvas.convertToBlob({ type: "image/png" }).then((b) => r.readAsDataURL(b), fail);
  });
  return url.slice(url.indexOf(",") + 1);
}

/** Runs the local Claude Code CLI, which uses the Claude plan you are logged in with. */
export async function generateViaPlan(src: Source, opts: { model: Model; extra: string }, bridge: Pick<Desktop, "generate"> | undefined = desktop) {
  if (!bridge) throw new Error(NO_KEY);
  const boxed = src.kind === "image" ? "The part the student boxed is the image selection.png in the current folder. Open it with the Read tool.\n" : "";
  const prompt = src.kind === "pdf"
    ? `The lecture "${src.name}" is the file lecture.pdf in the current folder. Read all of it with the Read tool (page ranges if long).\n${USER(opts.extra)}`
    : `${boxed}<lecture title="${src.name}">\n${src.text}\n</lecture>\n${USER(opts.extra)}`;
  const { $schema: _, ...schema } = z.toJSONSchema(DeckSchema); // the CLI's validator rejects the 2020-12 $schema key
  const r = await bridge.generate({
    system: SYSTEM, schema: JSON.stringify(schema), prompt, model: opts.model,
    ...(src.kind === "pdf" ? { pdfBase64: src.base64 } : src.kind === "image" ? { imageBase64: src.base64 } : {}),
  });
  if (!r.ok) throw new Error(r.error);
  return checkDeck(r.data);
}

/** API key wins if set; otherwise your Claude plan. */
export const makeCards = (src: Source, s: { apiKey: string; model: Model }, extra: string, onProgress?: (n: number) => void) =>
  s.apiKey ? generate(src, { apiKey: s.apiKey, model: s.model, extra, onProgress }) : generateViaPlan(src, { model: s.model, extra });

export function errorText(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "API key rejected. Check it in Settings.";
  if (e instanceof Anthropic.RateLimitError) return "Rate limited. Wait a minute and retry.";
  if (e instanceof Anthropic.BadRequestError) return `Request rejected: ${e.message}`;
  if (e instanceof Anthropic.APIConnectionError) return "Could not reach the Claude API. Check your connection.";
  if (e instanceof z.ZodError) return "The JSON did not match the card format.";
  return e instanceof Error ? e.message : String(e);
}
