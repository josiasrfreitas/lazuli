"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@lazuli/ui";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { classHref, className, scheduleText, type RecordClass } from "./format";
import styles from "./indicators.module.css";

const SHOWN = 5;

/** Classes in the order the question asks for: the first few, and the rest one click away. */
export function ClassRows({
  rows,
  back,
  children,
}: {
  rows: RecordClass[];
  back: string;
  children: (row: RecordClass) => ReactNode;
}): ReactElement {
  const [all, setAll] = useState(false);
  return (
    <div className={styles.rows}>
      <ul>
        {(all ? rows : rows.slice(0, SHOWN)).map((row) => {
          const schedule = scheduleText(row.schedule) || copyPt.timetableNotSet;
          return (
            <li key={row.id}>
              <Link href={classHref(row.id, { voltar: back })} title={schedule}>
                {className(row)}
                <small>{schedule}</small>
              </Link>
              {children(row)}
            </li>
          );
        })}
      </ul>
      {rows.length > SHOWN && (
        <Button size="inline" variant="link" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? copyPt.showFewerRecords : formatMessage(copyPt.formatViewAllClasses, rows.length)}
        </Button>
      )}
    </div>
  );
}
