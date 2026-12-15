"use client";

import type { ReactElement } from "react";

import styles from "./charges.module.css";
import { Value } from "./fields";
import { money, monthlyCharges, monthName, totals, type Draft, type MonthCharge } from "./model";

const short = (cents: number): string =>
  cents === 0 ? "—" : money(cents).replace("R$", "").trim();

function headline(index: number, position: number): string {
  const { month, year } = monthName(index);
  return position === 0 || month === "jan" ? `${month} ${year}` : month;
}

function ChargeRow({
  label,
  months,
  pick,
  total,
  strong = false,
}: {
  label: string;
  months: MonthCharge[];
  pick: (month: MonthCharge) => number;
  total: number;
  strong?: boolean;
}): ReactElement {
  return (
    <tr data-strong={strong || undefined}>
      <th scope="row">{label}</th>
      {months.map((month) => (
        <td data-empty={pick(month) === 0 || undefined} key={month.index}>
          <Value>{short(pick(month))}</Value>
        </td>
      ))}
      <td>
        <Value>{money(total)}</Value>
      </td>
    </tr>
  );
}

/** What the family pays in each month: tuition and books on the same calendar. */
export function Charges({ draft }: { draft: Draft }): ReactElement {
  const months = monthlyCharges(draft);
  const sum = totals(draft);
  return (
    <section aria-label="Cobranças mês a mês" className={styles.charges}>
      <header className={styles.head}>
        <h3>Cobranças mês a mês</h3>
        {sum.onTimeTotal === null ? null : (
          <p>
            Pagando até o vencimento, o total cai para{" "}
            <strong>
              <Value>{money(sum.onTimeTotal)}</Value>
            </strong>
          </p>
        )}
      </header>
      {months.length === 0 ? (
        <p className={styles.empty}>Nada a cobrar: bolsa integral e nenhum livro.</p>
      ) : (
        <>
          <table className={styles.table}>
            <thead>
              <tr>
                <td />
                {months.map((month, position) => (
                  <th key={month.index} scope="col">
                    {headline(month.index, position)}
                  </th>
                ))}
                <th scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              <ChargeRow
                label="Mensalidade"
                months={months}
                pick={(month) => month.tuition}
                total={sum.tuition}
              />
              <ChargeRow
                label="Material"
                months={months}
                pick={(month) => month.books}
                total={sum.books}
              />
              <ChargeRow
                label="No mês"
                months={months}
                pick={(month) => month.tuition + month.books}
                strong
                total={sum.total}
              />
            </tbody>
          </table>
          <ul className={styles.list}>
            {months.map((month) => (
              <li key={month.index}>
                <span>{`${monthName(month.index).month} ${monthName(month.index).year}`}</span>
                <span>{month.books > 0 ? `com material ${money(month.books)}` : ""}</span>
                <strong>{money(month.tuition + month.books)}</strong>
              </li>
            ))}
            <li>
              <span>Total</span>
              <span />
              <strong>{money(sum.total)}</strong>
            </li>
          </ul>
        </>
      )}
    </section>
  );
}
