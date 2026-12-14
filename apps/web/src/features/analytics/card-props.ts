import type { Period } from "../pedagogical-analytics/model";
import type { Scenario } from "../pedagogical-analytics/retention-demo";
import type { CardSize } from "./card-catalog";

/**
 * What a card follows. `semester` is the semester chosen in Pedagógico (null: the current one,
 * which the card resolves itself); `today` is the civil date in America/Sao_Paulo; `demo` draws
 * the pedagogical demonstration data instead of the school's, in the module's retention
 * `scenario` (the reference one when absent).
 */
export type CardPeriod = {
  semester: Period | null;
  year: number;
  today: string;
  demo: boolean;
  scenario?: Scenario | undefined;
};

export type AnalyticsCardProps = { period: CardPeriod; size: CardSize };
