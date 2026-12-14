import { ArrowUpRight } from "lucide-react";
import type { ReactElement } from "react";

import styles from "./suggestion.module.css";

/* A starting question as a card: its module above, the question below; one click asks it. */
export function SuggestionCard({
  module,
  question,
  onAsk,
}: {
  module: string;
  question: string;
  onAsk: (question: string) => void;
}): ReactElement {
  return (
    <button className={styles.card} onClick={() => onAsk(question)} type="button">
      <span className={styles.module}>{module}</span>
      <span className={styles.question}>{question}</span>
      <ArrowUpRight aria-hidden="true" className={styles.icon} />
    </button>
  );
}
