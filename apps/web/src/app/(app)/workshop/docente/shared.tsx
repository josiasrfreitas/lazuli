"use client";
import { useState, type ReactElement } from "react";
import { ChevronDown, Info } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@lazuli/ui";
import motion from "~/features/catalog-blocks/motion.module.css";
import { classAlerts } from "./class-item";
import { longDate, plural, schedule } from "./format";
import { needsCare, type ClassRow, type Section, type Teacher } from "./model";
import styles from "./docente.module.css";

export type ViewProps = {
  teacher: Teacher;
  loading: boolean;
  section: Section;
  navigate: (section: Section) => void;
};

/** Classes the teacher no longer leads: closed while there are current ones, open after leaving. */
export function PastClasses({ teacher }: { teacher: Teacher }): ReactElement | null {
  const alone = teacher.classes.length === 0;
  const [open, setOpen] = useState(alone);
  if (teacher.past.length === 0) return null;
  return (
    <section className={styles.past}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronDown aria-hidden="true" className={motion.chevron} />
        {plural(teacher.past.length, "turma anterior", "turmas anteriores")}
      </button>
      <div className={motion.expand} data-open={open} inert={!open}>
        <ul>
          {teacher.past.map((row) => (
            <li key={row.id}>
              <a href={`#${row.id}`}>{row.stage}</a>
              <span>{schedule(row.slots)}</span>
              <span>{row.semester}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** What is left to see after the departure, instead of cards full of dashes. */
export function Departed({ teacher }: { teacher: Teacher }): ReactElement {
  return (
    <div className={styles.section}>
      <p className={styles.notice}>
        <Info aria-hidden="true" />
        Saiu em {longDate(teacher.departure ?? "")}. Os indicadores acompanham só turmas atuais;
        abaixo fica o histórico de turmas.
      </p>
      <PastClasses teacher={teacher} />
    </div>
  );
}

export const CLASS_ORDERS = {
  proxima: "Próxima aula",
  atencao: "Precisa de atenção",
  estagio: "Estágio",
} as const;
export type ClassOrder = keyof typeof CLASS_ORDERS;
export const CLASS_ORDER_IDS: ClassOrder[] = ["proxima", "atencao", "estagio"];

function urgency(row: ClassRow): number {
  const flags = Object.values(classAlerts(row)).filter(Boolean).length;
  const calls = row.lessons.filter((lesson) => !lesson.confirmed).length;
  return calls * 100 + flags * 10 + row.students.filter((student) => needsCare(student)).length;
}
export function orderClasses(rows: ClassRow[], order: ClassOrder): ClassRow[] {
  const next = (row: ClassRow): string => (row.next ? `${row.next.date}${row.next.start}` : "9");
  return rows.toSorted((left, right) => {
    if (order === "atencao") return urgency(right) - urgency(left);
    if (order === "estagio")
      return (left.stages[0] ?? "").localeCompare(right.stages[0] ?? "", "pt-BR");
    return next(left).localeCompare(next(right));
  });
}

export function OrderSelect({
  value,
  onChange,
}: {
  value: ClassOrder;
  onChange: (value: ClassOrder) => void;
}): ReactElement {
  return (
    <div className={styles.order}>
      <span aria-hidden="true">Ordenar por</span>
      <Select
        items={CLASS_ORDERS}
        value={value}
        onValueChange={(next) => next && onChange(next as ClassOrder)}
      >
        <SelectTrigger size="sm" aria-label="Ordenar turmas">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(CLASS_ORDERS).map(([id, label]) => (
            <SelectItem key={id} value={id}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
