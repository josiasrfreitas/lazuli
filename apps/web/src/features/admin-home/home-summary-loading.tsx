import copyPt from "../../i18n/pt";
import type { ReactElement, ReactNode } from "react";
import { InlineSkeleton } from "@lazuli/ui";
import layout from "./home-summary.module.css";
import styles from "./home-summary-loading.module.css";

function Card({
  title,
  className,
  children,
}: {
  title: string;
  className: string;
  children: ReactNode;
}): ReactElement {
  return (
    <article className={className}>
      <div className={layout.storyHeading}>
        <h2>{title}</h2>
        <InlineSkeleton className="m-1.5 size-3" />
      </div>
      {children}
    </article>
  );
}

export function HomeSummaryLoading({ audience = false }: { audience?: boolean }): ReactElement {
  return (
    <section aria-label={copyPt.schoolIndicators} aria-busy="true">
      <span className="sr-only" role="status">
        {copyPt.loadingSchoolIndicators}
      </span>
      <div className={layout.composition} aria-hidden="true">
        {audience ? <AudienceLoading /> : <ReceiptsLoading />}
      </div>
    </section>
  );
}

function ReceiptsLoading(): ReactElement {
  return (
    <Card
      title={copyPt.receiptsAndForecasting}
      className={`${layout.receipts} ${layout.financialPanel}`}
    >
      <div className={styles.cash}>
        <div>
          <InlineSkeleton className="h-7 w-30" />
          <InlineSkeleton className="h-2.5 w-20" />
        </div>
        <div>
          <InlineSkeleton className="h-7 w-24" />
          <InlineSkeleton className="h-2.5 w-20" />
        </div>
      </div>
      <div className={styles.legend}>
        <InlineSkeleton className="h-2.5 w-20" />
        <InlineSkeleton className="h-2.5 w-20" />
      </div>
      <div className={styles.plot}>
        <span />
        <span />
        <span />
        <div className={styles.months}>
          {Array.from({ length: 6 }, (_value, index) => (
            <InlineSkeleton key={index} className="h-2 w-5" />
          ))}
        </div>
      </div>
    </Card>
  );
}

function AudienceLoading(): ReactElement {
  return (
    <>
      <Card title={copyPt.studentsByAgeGroup} className={layout.students ?? ""}>
        <div className={styles.audience}>
          <div className={styles.ring}>
            <InlineSkeleton className="h-5 w-10" />
          </div>
          <div className={styles.rows}>
            {[0, 1, 2].map((index) => (
              <div key={index}>
                <InlineSkeleton className="size-2 shrink-0" />
                <InlineSkeleton className="h-2.5 w-24 min-w-0 shrink" />
                <InlineSkeleton className="ml-auto h-2.5 w-5 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </Card>
      <Card title={copyPt.conversion} className={layout.conversion ?? ""}>
        <div className={styles.figures}>
          <InlineSkeleton className="h-7 w-14" />
          <InlineSkeleton className="h-2.5 w-20" />
        </div>
        <InlineSkeleton className="my-3.5 h-2 w-full" />
        <div className={styles.flow}>
          <InlineSkeleton className="h-2.5 w-20" />
          <InlineSkeleton className="h-2.5 w-32 max-w-1/2" />
        </div>
      </Card>
    </>
  );
}
