export const axes = ["K", "T", "R", "E", "D"] as const;
export type Axis = (typeof axes)[number];
export type Kind = "initial_assessment" | "monthly" | "supplement";
export type TextPair = { en: string; fa: string };
export type Candle = {
  o: number;
  h: number;
  l: number;
  c: number;
  label?: string;
  mark?: "H" | "L";
};
export type Chart = {
  bars: Candle[];
  lines: { label: string; value: number }[];
};
export type Question = {
  id: string;
  slot: string;
  prompt: TextPair;
  options: { id: string; text: TextPair }[];
  chart?: Chart;
};
export type Scores = Record<
  Axis,
  { value: number | null; count: number; size: number }
>;
export type FormView = {
  id: string;
  kind: Kind;
  sequence: number;
  cursor: number;
  questions: Question[];
  answers: Record<string, string>;
  conflict: boolean;
};
