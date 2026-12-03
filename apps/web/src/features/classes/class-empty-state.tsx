import type { ReactElement } from "react";
import { UsersRound } from "lucide-react";
import styles from "./class-page.module.css";

export function ClassEmptyState(): ReactElement {
  return (
    <div className={styles.emptyState} role="status">
      <span className={styles.emptyIcon}>
        <UsersRound aria-hidden="true" />
      </span>
      <div>
        <h3>Nenhum aluno matriculado</h3>
        <p>Os alunos aparecerão aqui após a matrícula.</p>
      </div>
    </div>
  );
}
