import type { ReactElement } from "react";

import copyPt from "../../i18n/pt";
import type { PersonDetail } from "./model";
import { PersonHistory } from "./person-history";

const PERCENT = 100;
const whole = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const score = (value: number | null): string => (value === null ? "" : whole.format(value));
const percent = (value: number | null): string =>
  value === null ? "" : `${whole.format(value * PERCENT)}%`;

function Semesters({ progress }: Pick<PersonDetail, "progress">): ReactElement {
  const head = "pb-1 pl-3 text-right font-normal";
  return (
    <table className="w-full text-control">
      <thead>
        <tr className="text-caption text-muted-foreground">
          <th className="pb-1 text-left font-normal" colSpan={2} scope="col">
            {copyPt.semester}
          </th>
          <th className={head} scope="col">
            {copyPt.grade}
          </th>
          <th className={head} scope="col">
            {copyPt.attendance}
          </th>
        </tr>
      </thead>
      <tbody>
        {progress.map(({ id, stage, enrollment, academics }) => (
          <tr key={id} className="align-baseline tabular-nums">
            <th className="w-14 py-1 text-left font-normal text-muted-foreground" scope="row">
              {enrollment.class.semester.name}
            </th>
            <td className="py-1">{stage.name}</td>
            <td className="py-1 pl-3 text-right">{score(academics?.gradeAverage ?? null)}</td>
            <td className="py-1 pl-3 text-right">{percent(academics?.attendance ?? null)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What the system already knows about the way here. Nobody writes, edits or erases it. */
export function Track({ detail }: { detail: PersonDetail }): ReactElement {
  return (
    <section
      aria-label={copyPt.course2}
      className="lz-arrive grid content-start gap-3 rounded-lg bg-card p-4"
    >
      <h2 className="text-h3 font-semibold">{copyPt.course2}</h2>
      {detail.progress.length > 0 && <Semesters progress={detail.progress} />}
      <PersonHistory placementId={detail.person.id} studentId={detail.person.studentId} />
    </section>
  );
}
