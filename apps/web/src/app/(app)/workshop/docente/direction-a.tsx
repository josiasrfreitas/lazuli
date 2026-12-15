"use client";
import type { ReactElement } from "react";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { AgendaCalendar, NextLessons } from "./agenda";
import { AnalyticsBoard } from "./analytics-board";
import { attentionOf, nothingYet, type Target } from "./attention";
import { AttentionList } from "./attention-list";
import { ClassList } from "./class-item";
import { plural } from "./format";
import { hasNumbers } from "./model";
import {
  CLASS_ORDER_IDS,
  Departed,
  OrderSelect,
  orderClasses,
  PastClasses,
  type ViewProps,
} from "./shared";
import { StudentsSection } from "./students-section";
import styles from "./docente.module.css";

const viewQuery = parseAsStringLiteral(["lista", "semana"]).withDefault("lista");
const orderQuery = parseAsStringLiteral(CLASS_ORDER_IDS).withDefault("proxima");

/** A: the overview answers questions, each section goes one step deeper. */
export function DirectionA(props: ViewProps): ReactElement {
  const { teacher, loading, section } = props;
  if (section === "alunos") return <StudentsSection teacher={teacher} loading={loading} />;
  if (teacher.departure) return <Departed teacher={teacher} />;
  if (section === "turmas") return <ClassesSection {...props} />;
  return <Overview {...props} />;
}

function Overview({ teacher, loading, navigate }: ViewProps): ReactElement {
  const [, setView] = useQueryState("ver", viewQuery);
  const [, setCare] = useQueryState("acompanhar");
  const [, setOrder] = useQueryState("ordem", orderQuery);
  const go = (target: Target): void => {
    if (target.kind === "care") {
      void setCare("true");
      navigate("alunos");
    } else if (target.kind === "occurrences")
      document
        .querySelector("#cartao-teacher-occurrences")
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    else {
      void setOrder("atencao");
      navigate("turmas");
    }
  };
  return (
    <div className={styles.section}>
      <div className={styles.top}>
        <AttentionList
          items={attentionOf(teacher)}
          loading={loading}
          quiet="Chamadas em dia, sem aluno prioritário e sem ocorrência esperando."
          onGo={go}
        />
        <NextLessons
          teacher={teacher}
          loading={loading}
          onAgenda={() => {
            void setView("semana");
            navigate("turmas");
          }}
        />
      </div>
      <AnalyticsBoard teacher={teacher} loading={loading} onGo={go} />
    </div>
  );
}

function ClassesSection({ teacher, loading }: ViewProps): ReactElement {
  const [view, setView] = useQueryState("ver", viewQuery);
  const [order, setOrder] = useQueryState("ordem", orderQuery);
  const numbers = teacher.classes.some((row) => hasNumbers(row));
  return (
    <div className={view === "semana" ? styles.fill : styles.section}>
      <div className={styles.toolbar}>
        <SegmentedControl
          size="sm"
          aria-label="Ver turmas como"
          value={view}
          onValueChange={(value) => value && void setView(value as "lista" | "semana")}
        >
          <SegmentedControlItem value="lista">Lista</SegmentedControlItem>
          <SegmentedControlItem value="semana">Semana</SegmentedControlItem>
        </SegmentedControl>
        <span className={styles.count}>
          {loading ? "" : plural(teacher.classes.length, "turma", "turmas")}
        </span>
        {view === "lista" && teacher.classes.length > 2 && (
          <OrderSelect value={order} onChange={(next) => void setOrder(next)} />
        )}
      </div>
      {view === "semana" ? (
        <AgendaCalendar teacher={teacher} loading={loading} />
      ) : (
        <>
          <ClassList
            rows={orderClasses(teacher.classes, order)}
            loading={loading}
            footer={numbers || loading ? undefined : nothingYet(teacher)}
          />
          {!loading && <PastClasses teacher={teacher} />}
        </>
      )}
    </div>
  );
}
