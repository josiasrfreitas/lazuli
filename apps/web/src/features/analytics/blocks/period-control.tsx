"use client";

import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import type { ReactElement } from "react";

import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { PERIODS, periodFrom, type PeriodMonths } from "./money-model";
import styles from "./blocks.module.css";

/** The one period of the page: every chart over time under it covers these months, up to today. */
export function PeriodControl({
  value,
  onChange,
}: {
  value: PeriodMonths;
  onChange: (period: PeriodMonths) => void;
}): ReactElement {
  return (
    <div className={styles.period}>
      <SegmentedControl
        aria-label={copyPt.blocksPeriod}
        onValueChange={(next) => {
          if (next) onChange(periodFrom(next));
        }}
        size="sm"
        value={String(value)}
      >
        {PERIODS.map((months) => (
          <SegmentedControlItem key={months} value={String(months)}>
            {formatMessage(copyPt.blocksMonths, months)}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}
