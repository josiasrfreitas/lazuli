import { parseAsString, parseAsInteger, useQueryStates } from "nuqs";
import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, Inbox } from "lucide-react";
import { Button } from "@lazuli/ui";
import { PendingDisclosure } from "~/features/admin-home/home-pending-disclosure";
import {
  PendingPagination,
  PENDING_PAGE_SIZE,
} from "~/features/admin-home/home-pending-pagination";
import styles from "~/features/admin-home/home-pending.module.css";
import layout from "./home.module.css";
import { formatDateOnlyBR } from "~/lib/format";
import type { HomeData, PendingLesson } from "./home-parts";
import type { HomeState } from "./home-state";

const PLANNING_ACTION = "Consultar planejamento";

type Item = { name: string; context: string; action: string; href: string; overdue?: boolean };
type Group = { id: string; title: string; items: Item[] };

function appointment(row: HomeData["appointments"][number]): Item {
  return {
    name: row.studentName,
    context: [
      row.overdue ? "Registro pendente" : "Agendado",
      formatDateOnlyBR(row.date),
      row.startTime,
    ].join(" · "),
    action: row.overdue ? "Registrar atendimento" : "Consultar encontro",
    href: `/professor/atendimentos?encontro=${row.id}`,
    overdue: row.overdue,
  };
}
function visitItem(row: HomeData["visits"][number]): Item {
  const action = row.canRecord ? "Registrar encontro" : "Consultar encontro";
  return {
    name: row.studentName,
    context: [
      row.kind === "PLACEMENT" ? "Nivelamento" : "Experimental",
      formatDateOnlyBR(row.date),
      row.startTime,
    ].join(" · "),
    action: row.correctionPending ? "Corrigir nivelamento" : action,
    href: `/professor/experimentais?encontro=${row.id}`,
  };
}
function planningItems(data: HomeData): Item[] {
  const pacing = data.pacing.map((row) => ({
    name: row.studentName ?? row.className,
    context: [
      row.studentName && row.className,
      row.reference,
      row.basis === "STEP" ? "Etapa" : "Página",
      `${row.actual} de ${row.expected} previstas`,
    ]
      .filter(Boolean)
      .join(" · "),
    action: PLANNING_ACTION,
    href: row.href,
  }));
  return [
    ...pacing,
    ...data.missingPlans.map((row) => ({
      name: row.studentName ?? row.className,
      context: [row.studentName && row.className, "Planejamento por definir"]
        .filter(Boolean)
        .join(" · "),
      action: PLANNING_ACTION,
      href: row.href,
    })),
  ];
}
function groups(data: HomeData, lessons: PendingLesson[]): Group[] {
  return [
    {
      id: "aulas",
      title: "Aulas sem registro",
      items: lessons.map((row) => ({
        name: row.className,
        context: `${formatDateOnlyBR(row.date)} · ${row.startTime}–${row.endTime}`,
        action: "Registrar aula",
        href: `/professor/turmas/${row.classId}?secao=aulas&sessao=${row.id}`,
      })),
    },
    {
      id: "avaliacoes",
      title: "Avaliações por fazer",
      items: [
        ...data.assessmentAppointments.map((row) => appointment(row)),
        ...data.assessments.map((row) => ({
          name: row.studentName,
          context: `${row.className} · ${row.stageName} · ${row.missingGrades} ${row.missingGrades === 1 ? "nota pendente" : "notas pendentes"}`,
          action: "Lançar notas",
          href: `/professor/alunos/${row.studentId}?secao=notas&progresso=${row.progressId}`,
        })),
      ],
    },
    {
      id: "atendimentos",
      title: "Atendimentos",
      items: [...data.pendingAppointments, ...data.appointments].map((row) => appointment(row)),
    },
    {
      id: "experimentais",
      title: "Experimentais e nivelamentos",
      items: data.visits.map((row) => visitItem(row)),
    },
    {
      id: "provas",
      title: "Provas próximas",
      items: data.exams.map((row) => ({
        name: row.title,
        context: [row.className, row.studentName, formatDateOnlyBR(row.date)]
          .filter(Boolean)
          .join(" · "),
        action: PLANNING_ACTION,
        href: row.href,
      })),
    },
    {
      id: "planejamento",
      title: "Planejamentos a rever",
      items: planningItems(data),
    },
  ];
}
export function TeacherHomePending({
  home,
  pending,
}: Pick<HomeState, "home" | "pending">): ReactElement {
  return (
    <section className={styles.pending} data-sticky="false" aria-labelledby="teacher-pending-title">
      <header className={styles.heading}>
        <h2 id="teacher-pending-title">Pendências</h2>
      </header>
      <div className={styles.scrollport}>
        <PendingContents home={home} pending={pending} />
      </div>
    </section>
  );
}
function PendingGroup({ id, title, items }: Group): ReactElement {
  const [selection, setSelection] = useQueryStates({
    grupo: parseAsString,
    pagina: parseAsInteger.withDefault(1),
  });
  const open = selection.grupo === id;
  const requested = open ? Math.max(1, selection.pagina) : 1;
  const page = Math.min(requested, Math.ceil(items.length / PENDING_PAGE_SIZE));
  return (
    <PendingDisclosure
      open={open}
      onOpenChange={(next) => void setSelection({ grupo: next ? id : null, pagina: null })}
      summary={
        <>
          <span className={styles.identity}>
            <strong>{title}</strong>
            <span>
              {items.length} {items.length === 1 ? "item" : "itens"}
            </span>
          </span>
          <span className={styles.action}>
            <ChevronDown aria-hidden="true" />
          </span>
        </>
      }
    >
      <ul className={styles.lessonList}>
        {items.slice((page - 1) * PENDING_PAGE_SIZE, page * PENDING_PAGE_SIZE).map((item) => (
          <li key={item.href}>
            <Link href={item.href} className={`${styles.placementCase} ${layout.pendingLink}`}>
              <strong className={styles.caseName}>{item.name}</strong>
              <span className={item.overdue ? styles.highPriority : styles.preview}>
                {item.context}
              </span>
              <span className={styles.action}>
                {item.action}
                <ArrowRight aria-hidden="true" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <PendingPagination
        total={items.length}
        page={page}
        onPageChange={(pagina) => void setSelection({ grupo: id, pagina })}
        label={`Paginação de ${title}`}
      />
    </PendingDisclosure>
  );
}

function PendingContents({ home, pending }: Pick<HomeState, "home" | "pending">): ReactElement {
  if (home.isError || pending.isError)
    return (
      <div role="alert" className={styles.feedback}>
        <p>Não foi possível carregar as pendências.</p>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            if (home.isError) void home.refetch();
            if (pending.isError) void pending.refetch();
          }}
        >
          Tentar novamente
        </Button>
      </div>
    );
  if (home.isPending || pending.isPending)
    return (
      <p role="status" className={styles.feedback}>
        Carregando pendências…
      </p>
    );
  const populated = groups(home.data, pending.data).filter((group) => group.items.length > 0);
  if (populated.length > 0)
    return (
      <>
        {populated.map((group) => (
          <PendingGroup key={group.id} {...group} />
        ))}
      </>
    );
  return (
    <div className={styles.empty}>
      <Inbox aria-hidden="true" />
      <p>Nenhuma pendência neste período.</p>
    </div>
  );
}
