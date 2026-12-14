import type { Period } from "../pedagogical-analytics/model";
import type { CardSize } from "./card-catalog";

/**
 * What a card follows. `semester` is the semester chosen in Pedagógico (null: the current one,
 * which the card resolves itself); `today` is the civil date in America/Sao_Paulo; `demo` draws
 * the pedagogical demonstration data instead of the school's.
 */
export type CardPeriod = {
  semester: Period | null;
  year: number;
  today: string;
  demo: boolean;
};

export type AnalyticsCardProps = { period: CardPeriod; size: CardSize };
