import type { ReactElement } from "react";
import Link from "next/link";
import { EmptyState } from "@lazuli/ui";
import { cn } from "@lazuli/ui/lib/utils";
import { StudentAvatar } from "~/components/student-avatar";
import motion from "~/features/catalog-blocks/motion.module.css";
import copyPt from "../../../i18n/pt";
import { classHref, classTitle, studentCount, type TeacherRecord } from "./format";
import { ClassIdentity } from "./reading";
import { sortedStudents, type StudentGroup } from "./student-model";
import styles from "./student-names.module.css";

/** Before any record the columns would be empty in every line: names by class instead. */
export function StudentNames({
  data,
  groups,
  back,
}: {
  data: TeacherRecord;
  groups: StudentGroup[];
  back: string;
}): ReactElement {
  if (groups.length === 0)
    return <EmptyState title={copyPt.noStudentFound} description={copyPt.tryAnotherName} />;
  return (
    <div className={cn(styles.names, motion.stagger)}>
      {groups.map(({ row, students }) => (
        <section key={row.id} aria-label={classTitle(row)}>
          <header>
            {data.classes.length > 1 && (
              <Link href={classHref(row.id, { voltar: back })}>
                <ClassIdentity row={row} />
              </Link>
            )}
            <span>{studentCount(row.studentCount)}</span>
          </header>
          <ul>
            {sortedStudents(students, { order: "name", descending: false }).map(({ id, name }) => (
              <li key={id}>
                <StudentAvatar name={name} size="sm" colorKey={id} />
                <Link href={`/alunos/${id}?secao=pedagogico`}>{name}</Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
