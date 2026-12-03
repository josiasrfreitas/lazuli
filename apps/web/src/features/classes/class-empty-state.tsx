import type { ReactElement } from "react";
import { MessageSquareText, UsersRound } from "lucide-react";
import styles from "./class-page.module.css";

export function ClassEmptyState({ kind }: { kind: "students" | "occurrences" }): ReactElement {
  const students = kind === "students";
  const Icon = students ? UsersRound : MessageSquareText;
  return (
    <div className={styles.emptyState} role="status">
      <span className={styles.emptyIcon}>
        <Icon aria-hidden="true" />
      </span>
      <div>
        <h3>{students ? "Nenhum aluno matriculado" : "Nenhuma ocorrência registrada"}</h3>
        <p>
          {students
            ? "Os alunos aparecerão aqui após a matrícula."
            : "Os relatos desta turma aparecerão aqui."}
        </p>
      </div>
    </div>
  );
}
