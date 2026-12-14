import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { InlineSkeleton } from "@lazuli/ui";

import type { BusinessData } from "./home-metrics";
import type { HomeData } from "./home-parts";
import { EnrollmentChart, ReceiptsChart } from "./home-summary-charts";
import { LeadConversion, StudentAgeChart } from "./home-audience";
import styles from "./home-summary.module.css";

const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});
const number = (value: number): string => value.toLocaleString("pt-BR");
const date = (value: string): Date => new Date(`${value}T12:00:00Z`);
const CENTS_PER_REAL = 100;

export function HomeSummary({
  data,
  business,
  businessError,
}: {
  data: HomeData;
  business: BusinessData | undefined;
  businessError: boolean;
}): ReactElement {
  const school = data.school;

  const through = new Intl.DateTimeFormat("pt-BR", {
    day: "numeric",
    month: "numeric",
    timeZone: "UTC",
  }).format(date(school.through));

  return (
    <section aria-label={copyPt.schoolIndicators}>
      <div className={`${styles.composition} ${styles.ready}`}>
        {data.canViewFinance ? (
          <ReceiptsStory data={business} error={businessError} through={through} />
        ) : (
          <SchoolStory school={school} />
        )}
      </div>
    </section>
  );
}

export function HomeAudience({ data }: { data: HomeData }): ReactElement {
  return (
    <section
      aria-label={copyPt.studentsAndConversion}
      className={`${styles.composition} ${styles.ready}`}
    >
      <article className={styles.students}>
        <StoryHeading title={copyPt.studentsByAgeGroup} href="/alunos?status=ativos" />
        {data.studentAges ? (
          <StudentAgeChart groups={data.studentAges} total={data.activeStudents} />
        ) : (
          <InlineSkeleton className="mt-2 h-24 w-full" />
        )}
      </article>
      <article className={styles.conversion}>
        <StoryHeading title={copyPt.conversion} href="/analytics?modulo=comercial" />
        {data.leadConversion ? (
          <LeadConversion data={data.leadConversion} />
        ) : (
          <InlineSkeleton className="mt-2 h-24 w-full" />
        )}
      </article>
    </section>
  );
}

export { HomeSummaryLoading } from "./home-summary-loading";

function StoryHeading({ title, href }: { title: string; href: string }): ReactElement {
  return (
    <div className={styles.storyHeading}>
      <h2>{title}</h2>
      <Link
        href={href}
        aria-label={formatMessage(copyPt.formatOpen, title.toLocaleLowerCase("pt-BR"))}
      >
        <ArrowUpRight aria-hidden="true" />
      </Link>
    </div>
  );
}

function ReceiptsStory({
  data,
  error,
  through,
}: {
  data: BusinessData | undefined;
  error: boolean;
  through: string;
}): ReactElement {
  return (
    <article className={`${styles.receipts} ${styles.financialPanel}`}>
      <StoryHeading title={copyPt.receiptsAndForecasting} href="/analytics?modulo=financeiro" />
      {data ? (
        <>
          <dl className={styles.cashFigures}>
            <div>
              <dt>
                {copyPt.receivedUntil} {through}
              </dt>
              <dd>{money.format(data.receivedCents / CENTS_PER_REAL)}</dd>
            </div>
            <div>
              <dt>{copyPt.forecastForTheMonth}</dt>
              <dd>{money.format(data.expectedCents / CENTS_PER_REAL)}</dd>
            </div>
          </dl>
          <ReceiptsChart months={data.months} />
        </>
      ) : (
        <ReceiptsFeedback error={error} />
      )}
    </article>
  );
}

function ReceiptsFeedback({ error }: { error: boolean }): ReactElement {
  if (error) {
    return (
      <p className={styles.unavailable}>
        {copyPt.couldNotLoadRecipe}{" "}
        <Link href="/analytics?modulo=financeiro">{copyPt.openFinance}</Link>
      </p>
    );
  }
  return (
    <div className={styles.loading} role="status" aria-label={copyPt.loadingRecipe}>
      <InlineSkeleton className="h-10 w-48" />
      <InlineSkeleton className="h-28 w-full" />
    </div>
  );
}

function SchoolStory({ school }: { school: HomeData["school"] }): ReactElement {
  return (
    <article className={styles.receipts}>
      <StoryHeading title={copyPt.newStudents} href="/alunos" />
      <div className={styles.enrollmentValue}>
        <strong>{number(school.students.value)}</strong>
        <span>{copyPt.registrationsInTheMonth}</span>
      </div>
      <EnrollmentChart series={school.students.series} />
    </article>
  );
}
