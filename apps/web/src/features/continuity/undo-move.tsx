"use client";
import { useState, type ReactElement } from "react";
import { Undo2 } from "lucide-react";
import { Button, Popover, PopoverContent, PopoverTrigger, toastManager } from "@lazuli/ui";
import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import { trpc } from "~/lib/trpc";
import type { Study } from "./continuity-model";
import styles from "./continuity.module.css";

/** Takes the student back to the class they came from. The contract and the books stay. */
export function UndoMove({
  studentId,
  move,
  label = copyPt.undo,
}: {
  studentId: string;
  move: NonNullable<Study["move"]>;
  label?: string;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const utils = trpc.useUtils();
  const undo = trpc.continuity.undo.useMutation({
    onSuccess: async ({ className }) => {
      await utils.invalidate();
      setOpen(false);
      toastManager.add({
        title: formatMessage(copyPt.formatContinuityUndone, className),
        type: "success",
      });
    },
  });
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (undo.isPending) return;
        setOpen(next);
        undo.reset();
      }}
    >
      <PopoverTrigger render={<Button type="button" variant="ghost" size="sm" />}>
        <Undo2 aria-hidden="true" /> {label}
      </PopoverTrigger>
      <PopoverContent align="end" size="menu" showArrow={false}>
        <div className={styles.undo}>
          <p>{copyPt.continuityUndoExplained}</p>
          {undo.error && (
            <p role="alert" className={styles.error}>
              {undo.error.message}
            </p>
          )}
          <Button
            type="button"
            size="sm"
            loading={undo.isPending}
            onClick={() => undo.mutate({ studentId, entryActionId: move.entryActionId })}
          >
            {copyPt.continuityUndoConfirm}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
