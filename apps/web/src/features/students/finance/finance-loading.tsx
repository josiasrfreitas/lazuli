import type { ReactElement } from "react";
import {
  Button,
  InlineSkeleton,
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import { WaitingRows } from "./statement-rows";
import statement from "./statement.module.css";
import styles from "./student-finance.module.css";

const FIELDS = 5;

/** The page before its own code arrives: the same frame, so nothing moves when it does. */
export function FinanceLoading(): ReactElement {
  return (
    <div aria-busy className={styles.page}>
      <header className={styles.header}>
        <dl>
          {[copyPt.overdue3, copyPt.next, copyPt.received].map((label) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <InlineSkeleton className="w-16" shape="block" />
              </dd>
            </div>
          ))}
        </dl>
        <div className={styles.actions}>
          <Button disabled size="sm" variant="secondary">
            {copyPt.ledgerNewEnrollment}
          </Button>
        </div>
      </header>
      <div className={styles.halves}>
        <section className={statement.card}>
          <div className={statement.toolbar}>
            <InlineSkeleton className="h-8 w-96" shape="block" />
            <Button disabled size="sm" variant="secondary">
              {copyPt.ledgerAddCharge}
            </Button>
          </div>
          <div className={statement.scroll}>
            <Table aria-label={copyPt.charges} className={statement.table} density="dense">
              <TableHeader sticky>
                <TableRow interactive={false}>
                  <TableHead className="w-10" />
                  <TableHead>{copyPt.charge}</TableHead>
                  <TableHead className="w-28">{copyPt.dueDate}</TableHead>
                  <TableHead className="w-28 text-right">{copyPt.amount}</TableHead>
                  <TableHead className="w-48 pl-6">{copyPt.received}</TableHead>
                  <TableHead className="w-60">{copyPt.status}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <WaitingRows />
              </TableBody>
            </Table>
          </div>
          <div className={statement.foot} />
        </section>
        <aside className={styles.side}>
          <div className={styles.waiting}>
            <InlineSkeleton className="h-5 w-40" shape="block" />
            {Array.from({ length: FIELDS }, (_, index) => (
              <InlineSkeleton className="h-8 w-full" key={index} shape="block" />
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
