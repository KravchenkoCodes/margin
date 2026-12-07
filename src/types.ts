import type { Card as FsrsCard } from "ts-fsrs";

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
}

export interface CardData {
  id: string;
  deck: string;
  topic: string;
  title: string;
  template: Template;
  srs: FsrsCard;
  created: number;
  suspended?: boolean;
  source?: string;
}

export interface ReviewLog {
  cardId: string;
  rating: number;
  at: number;
  wasNew: boolean;
}

export type Model = "claude-opus-5-5" | "claude-sonnet-5-5" | "claude-haiku-5-5";

export const THEMES = ["red", "orange", "yellow", "green", "blue", "indigo", "violet"] as const;

export interface Settings {
  apiKey: string;
  model: Model;
  retention: number;
  newPerDay: number;
  autoGenerate: boolean;
  theme: (typeof THEMES)[number];
  mode: "dark" | "light" | "system";
  textSize: "s" | "m" | "l";
  serif: boolean;
  animations: boolean;
  hints: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  apiKey: "",
  model: "claude-opus-5-5",
  retention: 0.9,
  newPerDay: 20,
  autoGenerate: false,
  theme: "blue",
  mode: "dark",
  textSize: "m",
  serif: false,
  animations: true,
  hints: true,
};
