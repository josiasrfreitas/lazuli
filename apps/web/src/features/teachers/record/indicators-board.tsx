"use client";
import { lazy, useRef, useState, type ReactElement, type RefObject } from "react";
import { Button } from "@lazuli/ui";
import { CardFrame } from "~/features/analytics/card-frame";
import cards from "~/features/analytics/cards.module.css";
import motion from "~/features/catalog-blocks/motion.module.css";
import copyPt from "../../../i18n/pt";
import { TeacherDialogBoundary } from "../teacher-dialog-boundary";
import { TeacherHealthInfo } from "../teacher-health-info";
import type { MetricDetail } from "../teacher-metric-details";
import type { TeacherRecord } from "./format";
import { teacherCard } from "./indicator-card";
import { cardCopy, indicatorsOf, type IndicatorId } from "./indicators";
import { AbsenceBody, GradesBody, HealthBody, type IndicatorBody } from "./student-indicators";
import { LoadBody, OccurrencesBody, RecordsBody } from "./work-indicators";
import styles from "./indicators.module.css";

const TeacherMetricDetails = lazy(async () => {
  const { TeacherMetricDetails } = await import("../teacher-metric-details");
  return { default: TeacherMetricDetails };
});
const TeacherOccurrencesDialog = lazy(async () => {
  const { TeacherOccurrencesDialog } = await import("../teacher-occurrences-dialog");
  return { default: TeacherOccurrencesDialog };
});

const DETAILS = new Map<IndicatorId, MetricDetail>([
  ["health", "health"],
  ["absence", "attendance"],
  ["grades", "learning"],
  ["occurrences", "followup"],
]);
type Open = (detail: MetricDetail, button: HTMLButtonElement) => void;

/** Cards with an answer only; what has none yet shares one card that says what unlocks it. */
export function IndicatorsBoard({
  data,
  id,
  back,
  onStudents,
}: IndicatorBody & { onStudents: () => void }): ReactElement {
  const [detail, setDetail] = useState<MetricDetail | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const { ready, waiting } = indicatorsOf(data);
  const tiles: (IndicatorId | "waiting")[] = waiting.length > 0 ? [...ready, "waiting"] : ready;
  // Health takes the whole row; a card left alone on the last row does too.
  const singles = tiles.filter((tile) => tile !== "health");
  const alone = singles.length % 2 === 1 ? singles.at(-1) : undefined;
  const open: Open = (next, button) => {
    trigger.current = button;
    setDetail(next);
  };
  return (
    <div className={cards.board}>
      <div className={`${cards.grid} ${motion.stagger}`}>
        {tiles.map((tile) => (
          <div
            key={tile}
            className={cards.slot}
            data-span={tile === "health" || tile === alone ? "2" : undefined}
          >
            {tile === "waiting" ? (
              <WaitingCard ids={waiting} />
            ) : (
              <IndicatorCard card={tile} body={{ data, id, back }} {...{ open, onStudents }} />
            )}
          </div>
        ))}
      </div>
      {detail && (
        <DetailDialog
          detail={detail}
          data={data}
          returnFocus={trigger}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}

function IndicatorCard({
  card,
  body,
  open,
  onStudents,
}: {
  card: IndicatorId;
  body: IndicatorBody;
  open: Open;
  onStudents: () => void;
}): ReactElement {
  const { data } = body;
  return (
    <CardFrame
      card={teacherCard(card, cardCopy(card))}
      period={card === "load" ? null : data.semesters.join(", ")}
      actions={<CardActions card={card} data={data} open={open} />}
      footer={
        card === "health" && (
          <>
            <span>{copyPt.scoreGuidesFollowUp}</span>
            {data.attention.students.length > 0 && (
              <Button size="inline" variant="link" onClick={onStudents}>
                {copyPt.viewStudentsToFollowUp}
              </Button>
            )}
          </>
        )
      }
    >
      <CardBody card={card} body={body} />
    </CardFrame>
  );
}

function CardBody({ card, body }: { card: IndicatorId; body: IndicatorBody }): ReactElement {
  if (card === "health") return <HealthBody {...body} />;
  if (card === "absence") return <AbsenceBody {...body} />;
  if (card === "grades") return <GradesBody {...body} />;
  if (card === "records") return <RecordsBody {...body} />;
  if (card === "load") return <LoadBody {...body} />;
  return <OccurrencesBody {...body} />;
}

function CardActions({
  card,
  data,
  open,
}: {
  card: IndicatorId;
  data: TeacherRecord;
  open: Open;
}): ReactElement | null {
  const detail = DETAILS.get(card);
  if (!detail) return null;
  return (
    <>
      {card === "health" && <TeacherHealthInfo data={data} />}
      <Button size="inline" variant="link" onClick={(event) => open(detail, event.currentTarget)}>
        {card === "occurrences" ? copyPt.viewAll : copyPt.viewDetails}
      </Button>
    </>
  );
}

function DetailDialog({
  detail,
  data,
  returnFocus,
  onClose,
}: {
  detail: MetricDetail;
  data: TeacherRecord;
  returnFocus: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}): ReactElement {
  return (
    <TeacherDialogBoundary title={copyPt.indicatorDetails} onClose={onClose}>
      {detail === "followup" ? (
        <TeacherOccurrencesDialog {...{ data, onClose, returnFocus }} />
      ) : (
        <TeacherMetricDetails {...{ data, detail, onClose, returnFocus }} />
      )}
    </TeacherDialogBoundary>
  );
}

function WaitingCard({ ids }: { ids: IndicatorId[] }): ReactElement {
  return (
    <CardFrame
      card={teacherCard("waiting", {
        title: copyPt.whatAppearsNext,
        description: copyPt.eachAnswerArrivesWithTheFirstRecord,
      })}
      period={null}
    >
      <dl className={styles.waiting}>
        {ids.map((id) => (
          <div key={id}>
            <dt>{cardCopy(id).title}</dt>
            <dd>{cardCopy(id).unlock}</dd>
          </div>
        ))}
      </dl>
    </CardFrame>
  );
}
