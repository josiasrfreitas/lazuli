import type { ReactElement } from "react";
import { InlineSkeleton } from "@lazuli/ui";
import { CardFrame } from "~/features/analytics/card-frame";
import cards from "~/features/analytics/cards.module.css";
import copyPt from "../../../i18n/pt";
import { cardCopy, type IndicatorId } from "./indicators";
import { teacherCard } from "./indicator-card";
import styles from "./indicators.module.css";

const ROWS = ["first", "second", "third", "fourth"];
const STATS = ["first", "second"];
const DAYS = ["first", "second", "third", "fourth", "fifth", "sixth"];
const LOADING_CARDS: readonly IndicatorId[] = ["health", "absence", "grades", "records", "load"];

/** The highlight numbers over the list of classes, or over the bars of the week. */
export function StatsLoading({ bars = false }: { bars?: boolean }): ReactElement {
  return (
    <>
      <dl className={cards.stats}>
        {STATS.map((key, index) => (
          <div key={key} className={index === 0 ? `${cards.stat} ${cards.lead}` : cards.stat}>
            <dt>
              <InlineSkeleton className="w-24" />
            </dt>
            <dd>
              <InlineSkeleton className="w-16" />
            </dd>
          </div>
        ))}
      </dl>
      {bars ? (
        <ul className={styles.days}>
          {DAYS.map((key) => (
            <li key={key}>
              <span />
              <InlineSkeleton shape="block" className="mx-auto h-full w-14" />
              <small>
                <InlineSkeleton className="w-8" />
              </small>
            </li>
          ))}
        </ul>
      ) : (
        <RowsLoading />
      )}
    </>
  );
}

function RowsLoading(): ReactElement {
  return (
    <div className={styles.rows}>
      <ul>
        {ROWS.map((key) => (
          <li key={key}>
            <span className={styles.rowLines}>
              <span>
                <InlineSkeleton className="w-28" />
              </span>
              <small>
                <InlineSkeleton className="w-40" />
              </small>
            </span>
            <InlineSkeleton className="w-full" />
            <InlineSkeleton className="w-8" />
          </li>
        ))}
      </ul>
    </div>
  );
}

function HealthLoading(): ReactElement {
  return (
    <div className={styles.health}>
      <div className={styles.levels}>
        <p>
          <strong>
            <InlineSkeleton className="w-12" />
          </strong>
          <InlineSkeleton className="w-40" />
        </p>
        <InlineSkeleton className="w-full" />
        <InlineSkeleton className="w-full" />
        <InlineSkeleton className="w-full" />
      </div>
      <RowsLoading />
    </div>
  );
}

export function IndicatorsLoading(): ReactElement {
  return (
    <div className={cards.board} role="status" aria-label={copyPt.loadingIndicators}>
      <div className={cards.grid}>
        {LOADING_CARDS.map((id) => (
          <div key={id} className={cards.slot} data-span={id === "health" ? "2" : undefined}>
            <CardFrame card={teacherCard(id, cardCopy(id))} period={null} busy>
              {id === "health" ? <HealthLoading /> : <StatsLoading bars={id === "load"} />}
            </CardFrame>
          </div>
        ))}
      </div>
    </div>
  );
}
