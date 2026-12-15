"use client";

import { Button } from "@lazuli/ui/components/button";
import { CalendarClock, CalendarSearch, Check } from "lucide-react";
import type { ReactElement } from "react";

import { RecurringSchedule } from "~/features/students/new-student/intake-classes";

import styles from "./class-section.module.css";
import { ChoiceField, Pick } from "./fields";
import { CLASSES, scheduleLabel, STAGES, visibleClasses, type ClassFixture } from "./fixtures";
import form from "./form.module.css";
import type { Draft } from "./model";
import motion from "./motion.module.css";
import type { SectionProps } from "./use-draft";

const ENTRIES = [
  { id: "CURRENT", label: "Neste semestre" },
  { id: "NEXT", label: "Próximo" },
] as const;
const SCHEDULES = [
  { id: "REGULAR", label: "Regular" },
  { id: "VIP", label: "VIP" },
  { id: "PERSONALIZED", label: "PPT" },
] as const;
const FORMATS = [
  { id: "IN_PERSON", label: "Presencial" },
  { id: "ONLINE", label: "Online" },
] as const;
const ANY_TEACHER = "todos";
const TEACHERS = [
  { id: ANY_TEACHER, label: "Todos os docentes" },
  ...[...new Set(CLASSES.map((choice) => choice.teacherName))]
    .toSorted((left, right) => left.localeCompare(right, "pt-BR"))
    .map((name) => ({ id: name, label: name })),
];

function StageField({ draft, change }: SectionProps): ReactElement {
  return (
    <div className={`grid gap-1.5 ${form.stage}`}>
      <span aria-hidden="true" className="w-fit text-caption font-medium leading-4 text-foreground">
        Estágio inicial
      </span>
      <Pick
        label="Estágio inicial"
        onChange={(stageId) => change({ stageId, classId: "" })}
        options={STAGES}
        placeholder="Escolha o estágio"
        value={draft.stageId}
      />
    </div>
  );
}

function Filters(props: SectionProps): ReactElement {
  const { draft, change } = props;
  const filter = (patch: Partial<Draft>): void => change({ ...patch, classId: "" });
  return (
    <div className={form.filters}>
      <StageField {...props} />
      <ChoiceField
        label="Entrada"
        onChange={(entry) => filter({ entry })}
        options={ENTRIES}
        value={draft.entry}
      />
      <ChoiceField
        label="Modalidade"
        onChange={(scheduleType) => filter({ scheduleType })}
        options={SCHEDULES}
        value={draft.scheduleType}
      />
      <ChoiceField
        label="Formato"
        onChange={(format) => filter({ format })}
        options={FORMATS}
        value={draft.format}
      />
      <div className={`grid gap-1.5 ${form.grow}`}>
        <span
          aria-hidden="true"
          className="w-fit text-caption font-medium leading-4 text-foreground"
        >
          Docente
        </span>
        <Pick
          label="Docente"
          onChange={(teacher) => filter({ teacher: teacher === ANY_TEACHER ? null : teacher })}
          options={TEACHERS}
          value={draft.teacher ?? ANY_TEACHER}
        />
      </div>
    </div>
  );
}

function PlacementNotice({ draft, change }: SectionProps): ReactElement | null {
  if (!draft.placement) return null;
  const { date, time, teacher } = draft.placement;
  return (
    <div className={`${form.notice} ${motion.enter}`}>
      <CalendarClock aria-hidden="true" className="size-5" />
      <div>
        <strong>
          Nivelamento marcado para {date} às {time}, com {teacher}
        </strong>
        <p>
          O estágio e a turma dependem do resultado. Contrato e material já podem ser preenchidos; o
          cadastro só é concluído depois do nivelamento.
        </p>
      </div>
      <Button
        onClick={() => change({ placement: null, stageId: "int1" })}
        size="sm"
        variant="secondary"
      >
        Registrar resultado
      </Button>
    </div>
  );
}

function EmptyClasses({ draft, change }: SectionProps): ReactElement {
  const missingStage = !draft.stageId;
  return (
    <div className={`${form.notice} ${motion.enter}`}>
      <CalendarSearch aria-hidden="true" className="size-5" />
      <div>
        <strong>
          {missingStage
            ? "Escolha o estágio para ver as turmas"
            : "Nenhuma turma com esses filtros"}
        </strong>
        <p>
          {missingStage
            ? "Quem nunca estudou inglês começa no Essentials 1. Quem já estudou faz o nivelamento antes."
            : "Mude a modalidade, o formato ou o docente. A turma também pode ficar para depois."}
        </p>
      </div>
      {missingStage ? (
        <Button
          onClick={() =>
            change({
              placement: { date: "18/12/2026", time: "15:00", teacher: "Rafael Monteiro" },
            })
          }
          size="sm"
          variant="secondary"
        >
          Marcar nivelamento
        </Button>
      ) : null}
    </div>
  );
}

function enrolledLabel(choice: ClassFixture): string {
  return choice.enrolled === 1 ? "1 aluno" : `${choice.enrolled} alunos`;
}

function ClassList({
  choices,
  selectedId,
  onSelect,
}: {
  choices: ClassFixture[];
  selectedId: string;
  onSelect: (id: string) => void;
}): ReactElement {
  return (
    <div aria-label="Turmas" className={styles.list} role="group">
      {choices.map((choice) => {
        const selected = choice.id === selectedId;
        return (
          <button
            aria-pressed={selected}
            className={styles.item}
            key={choice.id}
            onClick={() => onSelect(selected ? "" : choice.id)}
            type="button"
          >
            <span className={styles.mark}>
              {selected ? <Check aria-hidden="true" className={`size-3.5 ${motion.pop}`} /> : null}
            </span>
            <strong>{scheduleLabel(choice)}</strong>
            <span>{choice.teacherName}</span>
            <span>{choice.code}</span>
            <span>{enrolledLabel(choice)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Stage, filters and classes. The same data reads as a weekly grid or as a list. */
export function ClassSection(props: SectionProps & { view: "grid" | "list" }): ReactElement {
  const { draft, change, view } = props;
  if (draft.placement) return <PlacementNotice {...props} />;
  const choices = visibleClasses(draft);
  const selection = {
    selectedId: draft.classId,
    onSelect: (classId: string): void => change({ classId }),
  };
  return (
    <div className="grid gap-4">
      <Filters {...props} />
      {choices.length === 0 ? <EmptyClasses {...props} /> : null}
      {choices.length > 0 && view === "list" ? (
        <ClassList choices={choices} {...selection} />
      ) : null}
      {choices.length > 0 && view === "grid" ? (
        <div className={`${styles.week} ${motion.enter}`}>
          <RecurringSchedule choices={choices} {...selection} />
        </div>
      ) : null}
    </div>
  );
}
