"use client";
import type { ReactElement } from "react";
import { Button } from "@lazuli/ui";
import { CardFrame, CardLoading } from "~/features/analytics/card-frame";
import cards from "~/features/analytics/cards.module.css";
import motion from "~/features/catalog-blocks/motion.module.css";
import { cardsFor, type CardId } from "./analytics";
import { AbsenceBody, GradesBody, HealthBody } from "./student-cards";
import { LoadBody, OccurrencesBody, RecordsBody } from "./work-cards";
import type { Target } from "./attention";
import type { Teacher } from "./model";
import styles from "./analytics.module.css";

const CARDS: Record<CardId, { title: string; description: string; unlock: string }> = {
  health: {
    title: "Quais turmas precisam de apoio?",
    description: "Score de acompanhamento dos alunos, por turma",
    unlock: "Na primeira chamada confirmada ou na primeira nota",
  },
  absence: {
    title: "Quem está faltando?",
    description: "Faltas nas chamadas confirmadas, sem abater reposições",
    unlock: "Na primeira chamada confirmada",
  },
  grades: {
    title: "Como estão as notas?",
    description: "Média das notas lançadas, de 0 a 100",
    unlock: "Quando a primeira nota for lançada",
  },
  records: {
    title: "As chamadas estão em dia?",
    description: "Aulas que já passaram, da mais antiga à última",
    unlock: "Depois da primeira aula",
  },
  load: {
    title: "Como é a semana de trabalho?",
    description: "Horas de aula por dia, pela grade das turmas",
    unlock: "Quando houver uma turma",
  },
  occurrences: {
    title: "O que foi registrado sobre os alunos?",
    description: "Ocorrências do período, das mais recentes",
    unlock: "Quando houver uma ocorrência",
  },
};
const BODIES = {
  health: HealthBody,
  absence: AbsenceBody,
  grades: GradesBody,
  records: RecordsBody,
  load: LoadBody,
  occurrences: OccurrencesBody,
};
const PERIOD: Record<CardId, string | null> = {
  health: "Semestre atual",
  absence: "2026.2",
  grades: "2026.2",
  records: "2026.2",
  load: null,
  occurrences: "2026.2",
};
/** Having none of these is not a gap to explain. */
const SILENT: ReadonlySet<CardId> = new Set(["occurrences", "records"]);
const WIDE: ReadonlySet<CardId> = new Set(["health"]);

/** Cards with an answer only; what has none yet shares a single card that says what unlocks it. */
export function AnalyticsBoard({
  teacher,
  loading,
  onGo,
  omit = [],
}: {
  teacher: Teacher;
  loading: boolean;
  onGo: (target: Target) => void;
  omit?: CardId[];
}): ReactElement {
  const { ready, waiting } = cardsFor(teacher);
  const shown = ready.filter((id) => !omit.includes(id));
  const missing = waiting.filter((id) => !omit.includes(id) && !SILENT.has(id));
  const singles = shown.filter((id) => !WIDE.has(id)).length + (missing.length > 0 ? 1 : 0);
  const last = missing.length > 0 ? "waiting" : shown.at(-1);
  const span = (id: CardId | "waiting"): string | undefined =>
    (id !== "waiting" && WIDE.has(id)) || (id === last && singles % 2 === 1) ? "2" : undefined;
  return (
    <div className={cards.board}>
      <div className={`${cards.grid} ${motion.stagger}`}>
        {shown.map((id) => (
          <div key={id} className={cards.slot} data-span={span(id)}>
            <AnalyticsCard {...{ id, teacher, loading, onGo }} />
          </div>
        ))}
        {missing.length > 0 && (
          <div className={cards.slot} data-span={span("waiting")}>
            <WaitingCard ids={missing} />
          </div>
        )}
      </div>
    </div>
  );
}

function AnalyticsCard({
  id,
  teacher,
  loading,
  onGo,
}: {
  id: CardId;
  teacher: Teacher;
  loading: boolean;
  onGo: (target: Target) => void;
}): ReactElement {
  const { title, description } = CARDS[id];
  const Body = BODIES[id];
  return (
    <CardFrame
      card={{ id: `teacher.${id}` as never, title, description }}
      period={PERIOD[id]}
      busy={loading}
      footer={
        id === "health" ? (
          <>
            <span>O score orienta o acompanhamento dos alunos. Não avalia o docente.</span>
            <Button size="inline" variant="link" onClick={() => onGo({ kind: "care" })}>
              Ver alunos para acompanhar
            </Button>
          </>
        ) : undefined
      }
    >
      {loading ? <CardLoading /> : <Body teacher={teacher} />}
    </CardFrame>
  );
}

function WaitingCard({ ids }: { ids: CardId[] }): ReactElement {
  return (
    <CardFrame
      card={{
        id: "teacher.waiting" as never,
        title: "O que aparece a seguir",
        description: "Cada resposta entra aqui com o primeiro registro",
      }}
      period={null}
    >
      <dl className={styles.waiting}>
        {ids.map((id) => (
          <div key={id}>
            <dt>{CARDS[id].title}</dt>
            <dd>{CARDS[id].unlock}</dd>
          </div>
        ))}
      </dl>
    </CardFrame>
  );
}
