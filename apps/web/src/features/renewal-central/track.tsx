import type { ReactElement } from "react";

import copyPt from "../../i18n/pt";
import { toDateOnlySaoPaulo } from "~/lib/format";
import { fullDate, type PersonDetail } from "./model";

const PERCENT = 100;
const whole = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const score = (value: number | null): string => (value === null ? "" : whole.format(value));
const percent = (value: number | null): string =>
  value === null ? "" : `${whole.format(value * PERCENT)}%`;

const ACTS = new Map<string, string>([
  ["CENTRAL_confirm", copyPt.confirmation],
  ["CENTRAL_unconfirm", copyPt.renewalActUnconfirmed],
  ["CENTRAL_move", copyPt.classSwapping],
  ["CENTRAL_undoMove", copyPt.renewalActUnmoved],
  ["CENTRAL_exit", copyPt.renewalActLeft],
  ["CENTRAL_undoExit", copyPt.renewalActUnleft],
  ["CENTRAL_finish", copyPt.renewalActFinished],
  ["CENTRAL_stage", copyPt.setStage],
  ["NOT_CONTINUING", copyPt.renewalActLeft],
  ["PUBLISHED", copyPt.renewalActPublished],
  ["PROPOSED", copyPt.renewalActPlaced],
  ["INHERITED", copyPt.renewalActPlaced],
  ["CARRIED_FORWARD", copyPt.renewalActPlaced],
]);

type Act = PersonDetail["history"][number];
/** A change of track has its own mark: the same act may come from more than one place. */
function actLabel({ action, changeTrack, placed }: Act): string | undefined {
  if (changeTrack) return copyPt.renewalActTrack;
  const label = ACTS.get(action);
  return label === copyPt.renewalActPlaced && !placed ? undefined : label;
}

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
export function Track({ detail }: { detail: PersonDetail }): ReactElement | null {
  const acts = detail.history.flatMap((act) => {
    const label = actLabel(act);
    return label ? [{ act, label }] : [];
  });
  if (detail.progress.length + acts.length === 0) return null;
  return (
    <section
      aria-label={copyPt.course2}
      className="lz-arrive grid content-start gap-3 rounded-lg bg-card p-4"
    >
      <h2 className="text-h3 font-semibold">{copyPt.course2}</h2>
      {detail.progress.length > 0 && <Semesters progress={detail.progress} />}
      {acts.length > 0 && (
        <ul className="grid gap-1 text-caption text-muted-foreground">
          {acts.map(({ act, label }) => {
            const day = toDateOnlySaoPaulo(new Date(act.createdAt));
            return (
              <li
                key={`${act.version}-${act.action}-${String(act.createdAt)}`}
                className="flex justify-between gap-3"
                title={act.recordedBy?.name}
              >
                <span>{label}</span>
                <time className="tabular-nums" dateTime={day}>
                  {fullDate(day)}
                </time>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
