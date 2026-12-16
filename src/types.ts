
/** One way of asking about the concept. All variants share the same random variables. */
export interface Variant {
  question: string;
  answer: string;
  solution: string;
}

/** A card is a question *generator*: random variables + several phrasings ("twists"). */
export interface Template {
  vars: { name: string; expr: string }[];
  constraints: string[];
  variants: Variant[];
  /** LeetCode-style coding problem: the user writes `fn`, which runs against the tests (JS only). */
  code?: CodeTask;
}
export interface CodeTask {
  /** Function the tests call, e.g. "twoSum". */
  fn: string;
  starter: string;
  /** `input` is a JSON array of arguments, `output` the expected JSON value. */
  tests: { input: string; output: string }[];
}

/** FSRS memory state and schedule (same fields ts-fsrs used, so old data still loads). */
export type SrsCard = {
  due: Date; stability: number; difficulty: number; scheduled_days: number; reps: number; lapses: number;
  learning_steps: number; state: number; last_review?: Date;
};

export interface CardData {
  id: string;
  deck: string;
  topic: string;
  title: string;
  template: Template;
  srs: SrsCard;
  created: number;
  suspended?: boolean;
  source?: string;
  /** Anki-style tags; "::" makes a hierarchy. "marked" and "leech" are special like in Anki. */
  tags?: string[];
  /** 0 = none, 1-7 = Anki's red, orange, green, blue, pink, turquoise, purple. */
  flag?: number;
  /** Hidden from the queue until this time (start of the next study day). */
  buriedUntil?: number;
}

export interface ReviewLog {
  cardId: string;
  rating: number;
  at: number;
  wasNew: boolean;
  /** Time spent answering, capped by maxAnswerSecs. Missing on old logs. */
  ms?: number;
  /** Card state before the answer (0 new, 1 learning, 2 review, 3 relearning). Missing on old logs. */
  state?: number;
}

export const FLAGS = ["", "Red", "Orange", "Green", "Blue", "Pink", "Turquoise", "Purple"] as const;

/** Per-deck overrides of the global study limits (Anki's deck presets, simplified). */
export interface DeckOptions {
  newPerDay?: number;
  maxReviewsPerDay?: number;
  retention?: number;
}

export type Model = "claude-opus-5-5" | "claude-sonnet-5-5" | "claude-haiku-5-5";

export const THEMES = ["red", "orange", "yellow", "green", "blue", "indigo", "violet"] as const;

export type ThemeToken = "bg" | "side" | "panel" | "panel-2" | "hover" | "line" | "line-2" | "text" | "muted" | "accent";
/** A full-app colour theme (preset, user-made or imported). Colours are #rrggbb. */
export interface Theme {
  id: string;
  name: string;
  dark: boolean;
  colors: Record<ThemeToken, string>;
  font?: string;
}

export interface Settings {
  apiKey: string;
  model: Model;
  retention: number;
  newPerDay: number;
  autoGenerate: boolean;
  /** Accent of the built-in Recall look. */
  theme: (typeof THEMES)[number];
  /** "recall" (built-in, uses theme + mode) or the id of a preset or custom full theme. */
  look: string;
  customThemes: Theme[];
  mode: "dark" | "light" | "system";
  textSize: "s" | "m" | "l";
  serif: boolean;
  animations: boolean;
  hints: boolean;
  // ---- study options (Anki deck options + preferences) ----
  maxReviewsPerDay: number;
  learningSteps: string;
  relearningSteps: string;
  maxInterval: number;
  fuzz: boolean;
  /** 21 FSRS-6 weights, comma separated (e.g. copied from Anki). Empty = defaults. */
  fsrsParams: string;
  leechThreshold: number;
  leechAction: "suspend" | "tag";
  newOrder: "added" | "random";
  reviewOrder: "due" | "random" | "retrievability";
  newMix: "mix" | "after" | "before";
  dayStartHour: number;
  learnAheadMins: number;
  showTimer: boolean;
  maxAnswerSecs: number;
  showIntervals: boolean;
  showCounts: boolean;
  deckOptions: Record<string, DeckOptions>;
  /** Custom study "increase today's limit": extra cards per deck, valid for one study day. */
  extra: { day: number; decks: Record<string, { n: number; r: number }> };
  // ---- notes ----
  /** Pages in a column, a row, or a row that turns one page at a time. */
  notesScroll: "vertical" | "horizontal" | "paged";
  /** Where Claude's answers show: a card by the selection, written into the page, or a side panel. */
  notesAnswers: "card" | "page" | "panel";
  /** A finished quiz becomes a review card ("auto"), only if you tap Save card ("ask"), or stays in the notes' own review ("separate"). */
  notesQuizzes: "auto" | "ask" | "separate";
  /** Finger draws instead of moving the page (until a pen is used). */
  notesFinger: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  apiKey: "",
  model: "claude-opus-5-5",
  retention: 0.9,
  newPerDay: 20,
  autoGenerate: false,
  theme: "blue",
  look: "recall",
  customThemes: [],
  mode: "light",
  textSize: "m",
  serif: false,
  animations: true,
  hints: true,
  maxReviewsPerDay: 200,
  learningSteps: "1m 10m",
  relearningSteps: "10m",
  maxInterval: 36500,
  fuzz: true,
  fsrsParams: "",
  leechThreshold: 8,
  leechAction: "tag",
  newOrder: "added",
  reviewOrder: "due",
  newMix: "mix",
  dayStartHour: 4,
  learnAheadMins: 20,
  showTimer: false,
  maxAnswerSecs: 60,
  showIntervals: true,
  showCounts: true,
  deckOptions: {},
  extra: { day: 0, decks: {} },
  notesScroll: "vertical",
  notesAnswers: "card",
  notesQuizzes: "auto",
  notesFinger: false,
};
