"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import { ChevronDown, GraduationCap, PanelRightClose, PanelRightOpen } from "lucide-react";
import { Button, InlineSkeleton } from "@lazuli/ui";
import { CardFrame, CardLoading } from "~/features/analytics/card-frame";
import cards from "~/features/analytics/cards.module.css";
import motion from "~/features/catalog-blocks/motion.module.css";
import { gradeLabel } from "~/features/assessments/shared";
import type { PedagogyDirection, Scenario } from "./model";
import {
  AttendanceBody,
  EvolutionBody,
  GradesBody,
  LessonStrip,
  percent,
  StageBody,
} from "./pedagogy-charts";
import { PedagogyDialogs, type PedagogyDialog } from "./pedagogy-dialogs";
import {
  Entry,
  FollowUpButtons,
  FollowUpList,
  FollowUpSection,
  summaryLine,
  type FollowUpActions,
} from "./pedagogy-follow-up";
import {
  attendance,
  average,
  CUT,
  effective,
  followUpSummary,
  MIN_ATTENDANCE,
  pedagogyFor,
  type FollowUpEntry,
  type Pedagogy,
} from "./pedagogy-model";
import styles from "./pedagogy.module.css";

type LayoutProps = {
  data: Pedagogy;
  loading: boolean;
  open: (dialog: PedagogyDialog) => void;
  follow: FollowUpActions;
};
const LAYOUTS = { "1": Board, "2": SideBySide, "3": Questions } as const;

export function PedagogySection({
  direction,
  scenario,
  ppt,
}: {
  direction: PedagogyDirection;
  scenario: Scenario;
  ppt: boolean;
}): ReactElement {
  const [dialog, setDialog] = useState<PedagogyDialog>(null);
  const data = pedagogyFor(scenario, ppt);
  const Layout = LAYOUTS[direction];
  return (
    <div className={styles.section}>
      {scenario === "carregando" ? <TopLoading /> : <EnrollmentLine data={data} />}
      <Layout
        key={direction}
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

/** What the old main card said about the enrollment, in one line. */
function EnrollmentLine({ data }: { data: Pedagogy }): ReactElement {
  const { className, teacher, schedule, since } = data.enrollment;
  return (
    <div className={styles.enrollment}>
      <GraduationCap aria-hidden="true" />
      <p>
        <strong>{data.stage.name}</strong> <a href="#turma">{className}</a> com{" "}
        <a href="#docente">{teacher}</a>
        <small>
          {schedule} · desde {since}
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

/** 1: the Início's analytics board, then follow-up folded into one line. */
function Board({ data, loading, open, follow }: LayoutProps): ReactElement {
  return (
    <>
      {loading ? (
        <div className={styles.followLoading} aria-busy="true">
          <InlineSkeleton className="h-4 w-52" />
          <InlineSkeleton className="h-3 w-96 max-w-full" />
        </div>
      ) : (
        <FollowUpSection entries={data.followUp} initialOpen={false} {...follow} />
      )}
      <div className={cards.board}>
        <div className={`${cards.grid} ${motion.stagger}`}>
          {(["attendance", "grades", "evolution", "stage"] as const).map((id) => (
            <div key={id} className={cards.slot}>
              <AnalyticsCard {...{ id, data, loading, open }} />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/** 2: numbers and the human account side by side; the account folds to give the room back. */
function SideBySide({ data, loading, open, follow }: LayoutProps): ReactElement {
  const [shown, setShown] = useState(true);
  const Icon = shown ? PanelRightClose : PanelRightOpen;
  return (
    <div className={styles.sides} data-shown={shown}>
      <div className={cards.board}>
        <div className={`${cards.grid} ${motion.stagger}`}>
          {(["attendance", "grades", "evolution", "stage"] as const).map((id) => (
            <div key={id} className={cards.slot}>
              <AnalyticsCard {...{ id, data, loading, open }} />
            </div>
          ))}
        </div>
      </div>
      <aside className={styles.feed} aria-label="Acompanhamento pedagógico">
        <header>
          <div>
            <h2>Acompanhamento</h2>
            <p>{loading ? <InlineSkeleton className="h-3 w-48" /> : summaryLine(data.followUp)}</p>
          </div>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-expanded={shown}
            aria-label={shown ? "Recolher acompanhamento" : "Mostrar acompanhamento"}
            onClick={() => setShown(!shown)}
          >
            <Icon aria-hidden="true" />
          </Button>
        </header>
        {!loading && <FollowUpButtons entries={data.followUp} {...follow} />}
        {shown && !loading && (
          <ul className={`${styles.entries} ${motion.stagger}`}>
            {data.followUp.map((entry) => (
              <Entry key={entry.id} entry={entry} />
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}

type Question = {
  id: string;
  title: string;
  answer: string;
  alert: boolean;
  startsOpen?: boolean;
  aside?: ReactNode;
  body: ReactNode;
};

/** 3: one question per row, answered while closed; rows that need attention start open. */
function Questions({ data, loading, open, follow }: LayoutProps): ReactElement {
  const rate = attendance(data.lessons);
  const mean = average(data.grades.map((grade) => effective(grade)));
  const lowRate = data.lessons.length > 0 && rate.rate < MIN_ATTENDANCE;
  const low = data.grades.filter((grade) => (effective(grade) ?? CUT) < CUT);
  const questions: Question[] = [
    {
      id: "attendance",
      title: "Está vindo às aulas?",
      answer:
        data.lessons.length > 0
          ? `${percent(rate.rate)} · ${rate.attended} de ${data.lessons.length} aulas`
          : "Nenhuma aula ainda",
      alert: lowRate,
      aside: <LessonStrip data={data} />,
      body: (
        <>
          <div className={styles.attendanceAnswer}>
            <AttendanceBody data={data} />
          </div>
          <Button size="inline" variant="text" onClick={() => open("attendance")}>
            Ver histórico de presença
          </Button>
        </>
      ),
    },
    {
      id: "grades",
      title: "Está aprendendo?",
      answer: gradesAnswer(
        mean,
        low.map((grade) => grade.label),
      ),
      alert: low.length > 0,
      body: (
        <>
          <div className={styles.twoUp}>
            <div>
              <GradesBody data={data} />
            </div>
            <div>
              <EvolutionBody data={data} />
            </div>
          </div>
          <Button size="inline" variant="text" onClick={() => open("grades")}>
            Ver avaliações
          </Button>
        </>
      ),
    },
    {
      id: "stage",
      title: "Em que ponto do estágio está?",
      answer: `${data.stage.given} de ${data.stage.given + data.stage.remaining} aulas · termina em ${data.stage.endsOn}`,
      alert: false,
      body: <StageBody data={data} />,
    },
    {
      id: "follow",
      title: "Alguém precisa agir?",
      answer: summaryLine(data.followUp),
      alert: false,
      startsOpen: followUpSummary(data.followUp).open > 0,
      body: <FollowUpAnswer entries={data.followUp} {...follow} />,
    },
  ];
  return (
    <div className={`${styles.questions} ${motion.stagger}`}>
      {questions.map((question) => (
        <QuestionRow key={question.id} question={question} loading={loading} />
      ))}
    </div>
  );
}

function gradesAnswer(mean: number | null, low: string[]): string {
  if (mean === null) return "Sem notas neste estágio";
  const rounded = gradeLabel(Math.round(mean * 10) / 10);
  return low.length > 0
    ? `Média ${rounded} · ${low.join(" e ")} abaixo de ${CUT}`
    : `Média ${rounded}`;
}

function FollowUpAnswer({
  entries,
  ...follow
}: FollowUpActions & { entries: FollowUpEntry[] }): ReactElement {
  return (
    <>
      <FollowUpButtons entries={entries} {...follow} />
      {entries.length > 0 && (
        <div className={styles.followList}>
          <FollowUpList entries={entries} />
        </div>
      )}
    </>
  );
}

function QuestionRow({
  question,
  loading,
}: {
  question: Question;
  loading: boolean;
}): ReactElement {
  const { id, title, answer, alert, startsOpen = alert, aside, body } = question;
  const [open, setOpen] = useState(startsOpen);
  return (
    <section className={styles.question}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`pergunta-${id}`}
        onClick={() => setOpen(!open)}
      >
        <strong>{title}</strong>
        <span data-alert={alert || undefined}>{loading ? "Carregando…" : answer}</span>
        <ChevronDown aria-hidden="true" className={motion.chevron} />
      </button>
      {aside && !open && !loading && <div className={styles.aside}>{aside}</div>}
      <div id={`pergunta-${id}`} className={motion.expand} data-open={open} inert={!open}>
        <div>
          <div className={styles.questionBody}>{loading ? <CardLoading /> : body}</div>
        </div>
      </div>
    </section>
  );
}
