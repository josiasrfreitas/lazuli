import type { Cell } from "../../src/assistant/result.js";
import type { DrawnChart } from "./layers-drawn.js";
import type { Kind } from "./layers-units.js";

/* A checked view: every binding is a value with how it reads, every name is already the person's. */

export type Shown = { value: Cell; kind: Kind | "date" | "text" | "yesno" };
/** Words and values in the order they are read. */
export type Phrase = (string | Shown)[];
type Tone = "neutral" | "good" | "attention" | "bad";

export type DrawnPiece =
  | { piece: "stack" | "row"; children: DrawnPiece[]; notice?: { shown: number; total: number } }
  | { piece: "card"; title: Phrase | null; children: DrawnPiece[] }
  | { piece: "text"; role: "title" | "body" | "note"; text: Phrase }
  | { piece: "number"; label: Phrase; value: Shown; compare: Shown | null }
  | { piece: "tag"; text: Phrase; tone: Tone }
  /** `share` goes from 0 to 1; a negative value has no length of its own. */
  | { piece: "bar"; label: Phrase; value: Shown; share: number }
  | { piece: "spark"; label: string; values: (number | null)[]; last: Shown }
  | {
      piece: "timeline";
      items: { date: string; title: Phrase; note: Phrase | null }[];
      total: number;
    }
  | { piece: "table"; heads: { label: string; number: boolean }[]; rows: Shown[][]; total: number }
  | { piece: "chart"; chart: DrawnChart };

export type DrawnView = { title: string; root: DrawnPiece; dropped: number };
