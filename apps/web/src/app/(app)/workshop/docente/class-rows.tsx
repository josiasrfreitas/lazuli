"use client";
import { useState, type ReactElement, type ReactNode } from "react";
import { Button } from "@lazuli/ui";
import { classTitle, schedule } from "./format";
import type { ClassRow } from "./model";
import styles from "./analytics.module.css";

const SHOWN = 5;

/** Classes in the order the question asks for, the first few open and the rest one click away. */
export function ClassRows({
  rows,
  children,
}: {
  rows: ClassRow[];
  children: (row: ClassRow) => ReactNode;
}): ReactElement {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, SHOWN);
  return (
    <div className={styles.rows}>
      <ul>
        {shown.map((row) => (
          <li key={row.id}>
            <a href={`#${row.id}`} title={schedule(row.slots)}>
              {classTitle(row)}
              <small>{schedule(row.slots)}</small>
            </a>
            {children(row)}
          </li>
        ))}
      </ul>
      {rows.length > SHOWN && (
        <Button size="inline" variant="link" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Mostrar menos" : `Ver as ${rows.length} turmas`}
        </Button>
      )}
    </div>
  );
}
