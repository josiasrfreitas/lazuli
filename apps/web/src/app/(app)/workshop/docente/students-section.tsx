"use client";
import type { ReactElement } from "react";
import { HeartPulse, Info, Search, Users } from "lucide-react";
import { parseAsBoolean, useQueryState } from "nuqs";
import { Button, EmptyState, Input, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { plural } from "./format";
import { needsCare, studentsOf, type Teacher } from "./model";
import { anyEvidence, matching } from "./students-model";
import { StudentNames, StudentsTable, type Group } from "./students-table";
import { nothingYet } from "./attention";
import styles from "./docente.module.css";

/** Search, the one filter that matters and, when there is more than one class, the grouping. */
export function StudentsSection({
  teacher,
  loading,
  collapsed = false,
}: {
  teacher: Teacher;
  loading: boolean;
  collapsed?: boolean;
}): ReactElement {
  const [search, setSearch] = useQueryState("busca", { defaultValue: "" });
  const [care, setCare] = useQueryState("acompanhar", parseAsBoolean.withDefault(false));
  const [flat, setFlat] = useQueryState("lista", parseAsBoolean.withDefault(false));
  const students = studentsOf(teacher);
  const caring = students.filter((student) => needsCare(student)).length;
  const groups: Group[] = teacher.classes
    .map((row) => ({ row, students: matching(row.students, { search, care }) }))
    .filter((group) => group.students.length > 0);
  const found = groups.reduce((sum, group) => sum + group.students.length, 0);
  if (students.length === 0)
    return (
      <EmptyState
        icon={<Users />}
        title="Nenhum aluno em turma atual"
        description="Os alunos aparecem aqui quando o docente tem uma turma em andamento."
      />
    );
  const evidence = loading || anyEvidence(teacher.classes);
  const narrowed = search !== "" || care;
  return (
    <div className={styles.section}>
      <div className={styles.toolbar}>
        <div className={styles.search}>
          <Input
            type="search"
            size="sm"
            leadingIcon={<Search aria-hidden="true" />}
            aria-label="Buscar aluno pelo nome"
            placeholder="Buscar aluno"
            value={search}
            onChange={(event) => void setSearch(event.target.value || null)}
          />
        </div>
        {evidence && (
          <Button
            size="sm"
            variant={care ? "primary" : "secondary"}
            aria-pressed={care}
            onClick={() => void setCare(care ? null : true)}
          >
            <HeartPulse aria-hidden="true" /> Para acompanhar {loading ? "" : caring}
          </Button>
        )}
        <span className={styles.count} aria-live="polite">
          {narrowed ? `${found} de ${students.length}` : plural(students.length, "aluno", "alunos")}
        </span>
        {evidence && teacher.classes.length > 1 && (
          <SegmentedControl
            size="sm"
            aria-label="Como listar"
            value={flat ? "lista" : "turma"}
            onValueChange={(value) => value && void setFlat(value === "lista" ? true : null)}
          >
            <SegmentedControlItem value="turma">Por turma</SegmentedControlItem>
            <SegmentedControlItem value="lista">Lista única</SegmentedControlItem>
          </SegmentedControl>
        )}
      </div>
      {evidence ? (
        <StudentsTable
          key={String(narrowed)}
          groups={groups}
          layout={flat ? "flat" : "grouped"}
          collapsed={collapsed && !narrowed}
          loading={loading}
        />
      ) : (
        <>
          <p className={styles.notice}>
            <Info aria-hidden="true" /> {nothingYet(teacher)}
          </p>
          <StudentNames groups={groups} />
        </>
      )}
    </div>
  );
}
