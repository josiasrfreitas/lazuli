import type { ReactElement, ReactNode } from "react";
import { BookOpen } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { saoPauloDateOnly } from "@lazuli/domain";
import { classNow } from "@lazuli/domain/student-ledger";
import { Badge, buttonVariants, type BadgeVariant } from "@lazuli/ui";
import { StudentAvatar } from "~/components/student-avatar";
import { financeLink } from "~/features/students/finance-link";
import { pendingParts, semestersTitle } from "~/features/students/finance/texts";
import { formatBRLFromCents, formatDateOnlyBR as date } from "~/lib/format";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { paymentPlanLabel } from "./contract-form-model";
import { materialLines, undecidedLine, type MaterialLine } from "./contract-material-status";
import type { ContractRow } from "./contracts-table";
import styles from "./contracts-table.module.css";

const MILLISECONDS_PER_DAY = 86_400_000;
const FULL_SCHOLARSHIP_PERCENT = 100;

export const STATUS_LABELS: Record<ContractRow["status"], string> = {
  INADIMPLENTE: copyPt.pastDue,
  EM_DIA: copyPt.upToDate,
  QUITADO: copyPt.paidInFull,
  SEM_SALDO: copyPt.noBalanceToBeCharged,
  CANCELADO: copyPt.closed,
};
const STATUS_VARIANTS: Record<ContractRow["status"], BadgeVariant> = {
  INADIMPLENTE: "destructive",
  EM_DIA: "success",
  QUITADO: "neutral",
  SEM_SALDO: "neutral",
  CANCELADO: "neutral",
};

/** What is overdue says its amount in the badge; a closed enrollment keeps its word beside it. */
function FinancialStatus({ row }: { row: ContractRow }): ReactElement {
  const { overdueTodayCents, status } = row;
  const owes = overdueTodayCents > 0;
  return (
    <>
      {(!owes || status !== "INADIMPLENTE") && (
        <Badge variant={STATUS_VARIANTS[status]}>{STATUS_LABELS[status]}</Badge>
      )}
      {owes && (
        <Badge variant="destructive">
          {formatMessage(copyPt.formatOverdueToday, formatBRLFromCents(overdueTodayCents))}
        </Badge>
      )}
    </>
  );
}

function termHint(end: string): string {
  const days = (Date.parse(end) - Date.parse(saoPauloDateOnly(new Date()))) / MILLISECONDS_PER_DAY;
  if (days === 0) return copyPt.theTermEndsToday;
  const duration =
    Math.abs(days) === 1 ? copyPt.value1Day : formatMessage(copyPt.formatDays, Math.abs(days));
  return days > 0
    ? formatMessage(copyPt.formatEndsIn, duration)
    : formatMessage(copyPt.formatEndedAgo, duration);
}

/** The student page's enrollment; what it does not list yet keeps the dates of its contract. */
function enrollmentOf(row: ContractRow): NonNullable<ContractRow["enrollment"]> {
  return (
    row.enrollment ?? {
      id: row.id,
      start: row.startsOn,
      end: row.endsOn,
      endedOn: null,
      agreed: true,
      classes: [],
      semesters: [],
    }
  );
}

function Classes({ row, choose }: { row: ContractRow; choose: string }): ReactElement {
  const today = saoPauloDateOnly(new Date());
  const { classes, endedOn } = enrollmentOf(row);
  const now = classNow({ classes }, today);
  const next = classes.find(({ id, from }) => from > today && id !== now?.id);
  return (
    <div className={styles.class}>
      <span className={styles.caption}>{copyPt.class}</span>
      {classes.length === 0 && !endedOn ? (
        <Link className={buttonVariants({ variant: "link", size: "inline" })} href={choose}>
          {copyPt.chooseClass}
        </Link>
      ) : (
        <div>{now?.name ?? "–"}</div>
      )}
      {next ? <small>{formatMessage(copyPt.ledgerThen, next.name)}</small> : null}
    </div>
  );
}

/** Without tuition installments, only a closed enrollment or a late fee or book has a status. */
function Plan({ row }: { row: ContractRow }): ReactElement {
  const { installmentCount, scholarshipPct, status } = row;
  const told = installmentCount > 0 || status === "CANCELADO" || status === "INADIMPLENTE";
  return (
    <div className={styles.plan}>
      <span className={styles.caption}>{copyPt.tuitionPayments}</span>
      {installmentCount > 0 ? (
        <div>{paymentPlanLabel(installmentCount, row.uniformInstallmentAmountCents)}</div>
      ) : (
        <div className="text-muted-foreground">
          {scholarshipPct === FULL_SCHOLARSHIP_PERCENT
            ? copyPt.fullScholarship
            : copyPt.noMonthlyPayments}
        </div>
      )}
      {told ? <FinancialStatus row={row} /> : null}
    </div>
  );
}

type Links = {
  renew: string;
  sell: (stageId?: string | null) => string;
  enrollment: string;
  choose: string;
};
function Book({ line, sell }: { line: MaterialLine; sell: Links["sell"] }): ReactElement {
  const label = (
    <>
      {line.label}
      {line.code ? (
        <abbr className={styles.materialCode} title={line.name ?? undefined}>
          {line.code}
        </abbr>
      ) : null}
    </>
  );
  return (
    <>
      <Badge variant={line.variant}>{label}</Badge>
      {line.toBuy ? (
        <Link
          className={buttonVariants({ variant: "link", size: "inline" })}
          href={sell(line.stageId)}
        >
          {copyPt.sellBook}
        </Link>
      ) : null}
    </>
  );
}

/** Only what is still missing, each with its way out beside it. */
function Missing({
  row,
  books,
  links,
}: {
  row: ContractRow;
  books: MaterialLine[];
  links: Links;
}): ReactElement | null {
  const items: { id: string; node: ReactNode }[] = [
    // Without a class, its own column asks for one.
    ...pendingParts(enrollmentOf(row))
      .filter((text) => text !== copyPt.noClass)
      .map((text) => ({ id: text, node: <Badge variant="warning">{text}</Badge> })),
    ...(row.renewalPending
      ? [
          {
            id: "renewal",
            node: (
              <>
                <Badge variant="warning">{termHint(row.endsOn)}</Badge>
                <Link
                  className={buttonVariants({ variant: "link", size: "inline" })}
                  href={links.renew}
                >
                  {copyPt.ledgerRenewEnrollment}
                </Link>
              </>
            ),
          },
        ]
      : []),
    ...books.map((line) => ({ id: line.id, node: <Book line={line} sell={links.sell} /> })),
  ];
  return (
    <div className={styles.missing}>
      {items.length > 0 ? <span className={styles.caption}>{copyPt.contractsMissing}</span> : null}
      {items.map(({ id, node }) => (
        <div className={styles.missingLine} key={id}>
          {node}
        </div>
      ))}
    </div>
  );
}

function EnrollmentRecord({
  row,
  books,
  back,
}: {
  row: ContractRow;
  books: MaterialLine[];
  back: string;
}): ReactElement {
  const enrollment = enrollmentOf(row);
  const link = (place: Parameters<typeof financeLink>[1]): string =>
    financeLink(row.student.id, { ...place, voltar: back });
  const links: Links = {
    enrollment: link({ matricula: enrollment.id }),
    choose: link({ matricula: enrollment.id, escolherTurma: "1" }),
    renew: link({ renovarContrato: row.id }),
    sell: (livro) =>
      link({ matricula: enrollment.id, material: "vender", ...(livro && { livro }) }),
  };
  return (
    <div className={styles.record}>
      <div className={styles.term}>
        <Link className={styles.open} href={links.enrollment}>
          {semestersTitle(enrollment)}
        </Link>
        <small title={termHint(enrollment.end)}>
          {formatMessage(copyPt.inicioAnswerMonths, date(enrollment.start), date(enrollment.end))}
        </small>
      </div>
      <Classes choose={links.choose} row={row} />
      <Plan row={row} />
      <Missing books={books} links={links} row={row} />
      <div className={styles.actions}>
        {books.some(({ toBuy }) => toBuy) ? null : (
          <Link
            aria-label={copyPt.sellBook}
            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
            href={links.sell()}
            title={copyPt.sellBook}
          >
            <BookOpen aria-hidden />
          </Link>
        )}
      </div>
    </div>
  );
}

const isPending = ({ variant }: MaterialLine): boolean => variant === "warning";

/** Beside the enrollment to renew, or the first one: the student's next book is told once. */
function bookOwner(rows: ContractRow[], followUp: boolean): ContractRow {
  return (followUp ? rows.find(({ renewalPending }) => renewalPending) : null) ?? rows[0]!;
}

/** What to say of the books beside each enrollment; the follow-up also tells what is settled. */
function booksOf(
  row: ContractRow,
  { rows, followUp }: { rows: ContractRow[]; followUp: boolean },
): MaterialLine[] {
  const owner = bookOwner(rows, followUp);
  const outlook = owner.materialOutlook ?? [];
  const toSet = undecidedLine(row);
  if (row !== owner && outlook.length > 0) return toSet;
  const purchases = followUp ? rows.flatMap(({ materials }) => materials) : row.materials;
  const lines = materialLines({ row, purchases, outlook });
  const told = followUp && row.renewalPending ? lines : lines.filter((line) => isPending(line));
  return [...told, ...toSet];
}
/** The follow-up keeps only the enrollments with something to renew or to buy. */
const toFollow = (row: ContractRow, books: MaterialLine[]): boolean =>
  Boolean(row.renewalPending) || books.some(({ toBuy }) => toBuy);

export function ContractGroup({
  rows,
  followUp,
}: {
  rows: ContractRow[];
  followUp: boolean;
}): ReactElement {
  const search = useSearchParams().toString();
  const back = search ? `/contratos?${search}` : "/contratos";
  const { student } = rows[0]!;
  return (
    <section aria-labelledby={`contract-group-${student.id}`} className={styles.group}>
      <header className={styles.student}>
        <StudentAvatar colorKey={student.id} name={student.fullName} size="sm" />
        <div className="min-w-0">
          <h2 id={`contract-group-${student.id}`} className="font-semibold">
            {student.fullName}
          </h2>
          {student.placements.map((placement) => (
            <p
              key={`${placement.classCode}-${placement.stageCode}`}
              className="text-xs text-muted-foreground"
            >
              {[placement.modality, placement.description ?? placement.stageCode]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ))}
        </div>
      </header>
      <div className={styles.records}>
        {rows.map((row) => {
          const books = booksOf(row, { rows, followUp });
          return !followUp || toFollow(row, books) ? (
            <EnrollmentRecord back={back} books={books} key={row.id} row={row} />
          ) : null;
        })}
      </div>
    </section>
  );
}
