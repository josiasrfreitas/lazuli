"use client";
import { useState, type ReactElement } from "react";
import { GraduationCap } from "lucide-react";
import { Button, InlineSkeleton } from "@lazuli/ui";
import type { StudentHealthIndicator } from "@lazuli/domain";
import { CardFrame, CardLoading } from "~/features/analytics/card-frame";
import cards from "~/features/analytics/cards.module.css";
import motion from "~/features/catalog-blocks/motion.module.css";
import type { Scenario } from "./model";
import { AttendanceBody, EvolutionBody, GradesBody, StageBody } from "./pedagogy-charts";
import { ScoreCard } from "./score-card";
import { PedagogyDialogs, type PedagogyDialog } from "./pedagogy-dialogs";
import { FollowUpSection, type FollowUpActions } from "./pedagogy-follow-up";
import { pedagogyFor, type Pedagogy } from "./pedagogy-model";
import styles from "./pedagogy.module.css";

type LayoutProps = {
  data: Pedagogy;
  loading: boolean;
  open: (dialog: PedagogyDialog) => void;
  follow: FollowUpActions;
};

export function PedagogySection({
  scenario,
  ppt,
}: {
  scenario: Scenario;
  ppt: boolean;
}): ReactElement {
  const [dialog, setDialog] = useState<PedagogyDialog>(null);
  const data = pedagogyFor(scenario, ppt);
  return (
    <div className={styles.section}>
      {scenario === "carregando" ? <TopLoading /> : <EnrollmentLine data={data} />}
      <Board
        data={data}
        loading={scenario === "carregando"}
        open={setDialog}
        follow={{
          onOccurrence: () => setDialog("occurrence"),
          onIntervention: () => setDialog("intervention"),
        }}
      />
      <PedagogyDialogs dialog={dialog} data={data} onClose={() => setDialog(null)} />
    </div>
  );
}

/** Same two lines of the enrollment, so nothing moves when it arrives. */
function TopLoading(): ReactElement {
  return (
    <div className={styles.enrollment} aria-busy="true">
      <InlineSkeleton className="size-5" />
      <div className="grid h-11 content-center gap-2">
        <InlineSkeleton className="h-4 w-72" />
        <InlineSkeleton className="h-3 w-56" />
      </div>
    </div>
  );
}

/**
 * The class code only sums up stage, days and time, so it never appears beside them: the schedule
 * itself is the link to the class.
 */
function EnrollmentLine({ data }: { data: Pedagogy }): ReactElement {
  const { individual, teacher, schedule, since } = data.enrollment;
  return (
    <div className={styles.enrollment}>
      <GraduationCap aria-hidden="true" />
      <p>
        <strong>{data.stage.name}</strong> com <a href="#docente">{teacher}</a>
        <small>
          {individual ? `Aula individual (PPT) · ${schedule}` : <a href="#turma">{schedule}</a>} ·
          desde {since}
        </small>
      </p>
      <Button size="sm" variant="ghost">
        Ver plano do estágio
      </Button>
    </div>
  );
}

type CardId = "attendance" | "grades" | "evolution" | "stage";
const CARDS: Record<
  CardId,
  { title: string; description: string; link?: { dialog: PedagogyDialog; label: string } }
> = {
  attendance: {
    title: "Está vindo às aulas?",
    description: "Chamadas confirmadas do estágio",
    link: { dialog: "attendance", label: "Ver histórico de presença" },
  },
  grades: {
    title: "Como está em relação à turma?",
    description: "Média das unidades por competência",
    link: { dialog: "grades", label: "Ver avaliações" },
  },
  evolution: { title: "Está melhorando?", description: "Da Unidade 1 para a Unidade 2" },
  stage: { title: "Em que ponto do estágio está?", description: "Aulas registradas até hoje" },
};
const BODIES = {
  attendance: AttendanceBody,
  grades: GradesBody,
  evolution: EvolutionBody,
  stage: StageBody,
} as const;

function AnalyticsCard({
  id,
  data,
  loading,
  open,
}: { id: CardId } & Pick<LayoutProps, "data" | "loading" | "open">): ReactElement {
  const { title, description, link } = CARDS[id];
  const Body = BODIES[id];
  return (
    <CardFrame
      card={{ id: `student.${id}` as never, title, description }}
      period={data.stage.name}
      busy={loading}
      footer={
        link && (
          <Button size="inline" variant="text" onClick={() => open(link.dialog)}>
            {link.label}
          </Button>
        )
      }
    >
      {loading ? <CardLoading /> : <Body data={data} />}
    </CardFrame>
  );
}

/** Follow-up folded into one line, then the same analytics board as the Início. */
function Board({ data, loading, open, follow }: LayoutProps): ReactElement {
  const [following, setFollowing] = useState(false);
  const inspect = (key: StudentHealthIndicator): void => {
    const byRecord = key === "occurrences" || key === "interventions";
    if (byRecord) setFollowing(true);
    const target = document.querySelector<HTMLElement>(
      byRecord ? "#acompanhamento button" : `[data-card="${key}"] footer button`,
    );
    target?.focus({ preventScroll: true });
    target?.closest("section")?.scrollIntoView({ block: "center" });
  };
  return (
    <>
      {loading ? (
        <div className={styles.followLoading} aria-busy="true">
          <InlineSkeleton className="h-4 w-52" />
          <InlineSkeleton className="h-3 w-96 max-w-full" />
        </div>
      ) : (
        <FollowUpSection
          entries={data.followUp}
          open={following}
          onToggle={setFollowing}
          {...follow}
        />
      )}
      <div className={cards.board}>
        <div className={`${cards.grid} ${motion.stagger}`}>
          <div className={cards.slot} data-span="2">
            <ScoreCard {...{ data, loading }} onInspect={inspect} />
          </div>
          {(["attendance", "grades", "evolution", "stage"] as const).map((id) => (
            <div key={id} className={cards.slot} data-card={id}>
              <AnalyticsCard {...{ id, data, loading, open }} />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
