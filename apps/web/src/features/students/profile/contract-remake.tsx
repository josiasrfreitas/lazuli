"use client";
import { useState, type ReactElement } from "react";
import { ListRestart } from "lucide-react";
import {
  Button,
  Field,
  FieldError,
  Input,
  Label,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import { remakable, remakeOpen, type ScheduleLine } from "./contract-schedule-model";
import { DateField } from "./date-field";
import { MoneyField } from "./money-field";
import styles from "./contract-schedule.module.css";

const MOST = 60;

/** Lays out again everything still open; the result is only a draft until the review is saved. */
export function RemakeInstallments({
  lines,
  today,
  onLines,
}: {
  lines: ScheduleLine[];
  today: string;
  onLines: (lines: ScheduleLine[]) => void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button type="button" size="sm" variant="ghost" />}>
        <ListRestart aria-hidden="true" /> {copyPt.scheduleRemake}
      </PopoverTrigger>
      <PopoverContent align="start" size="lg">
        {open && (
          <RemakeForm
            {...{ lines, today }}
            onLines={(next) => {
              onLines(next);
              setOpen(false);
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

function RemakeForm({
  lines,
  today,
  onLines,
}: Parameters<typeof RemakeInstallments>[0]): ReactElement {
  const current = remakable(lines);
  const [firstDue, setFirstDue] = useState(current[0]?.dueDate ?? today);
  const [count, setCount] = useState(String(current.length || 1));
  const [cents, setCents] = useState(current[0]?.cents ?? lines.at(-1)?.cents ?? null);
  const [tried, setTried] = useState(false);
  const wanted = Number(count);
  const validCount = Number.isInteger(wanted) && wanted > 0 && wanted <= MOST;
  return (
    <div className={styles.remake}>
      <PopoverTitle>{copyPt.scheduleRemakeTitle}</PopoverTitle>
      <p className={styles.remakeHint}>{copyPt.scheduleRemakeHint}</p>
      <div className={styles.remakeFields}>
        <Field name="remake-first">
          <Label htmlFor="remake-first">{copyPt.firstDueDate}</Label>
          <DateField id="remake-first" value={firstDue} today={today} onChange={setFirstDue} />
        </Field>
        <Field name="remake-count">
          <Label htmlFor="remake-count">{copyPt.installments}</Label>
          <Input
            id="remake-count"
            name="remake-count"
            size="sm"
            inputMode="numeric"
            autoComplete="off"
            value={count}
            invalid={tried && !validCount}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setCount(event.target.value.replaceAll(/\D/gu, ""))}
          />
          <FieldError match={tried && !validCount}>{copyPt.scheduleRemakeCount}</FieldError>
        </Field>
        <Field name="remake-amount">
          <Label htmlFor="remake-amount">{copyPt.amount}</Label>
          <MoneyField
            id="remake-amount"
            name="remake-amount"
            size="sm"
            value={cents}
            invalid={tried && !cents}
            onValueChange={setCents}
          />
          <FieldError match={tried && !cents}>{copyPt.enterAValue}</FieldError>
        </Field>
      </div>
      <Button
        type="button"
        size="sm"
        className="justify-self-end"
        onClick={() => {
          setTried(true);
          if (validCount && cents) onLines(remakeOpen(lines, { firstDue, count: wanted, cents }));
        }}
      >
        {copyPt.scheduleRemakeApply}
      </Button>
    </div>
  );
}
