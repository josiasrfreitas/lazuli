"use client";
import { useState, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import { Undo2 } from "lucide-react";
import { Button, Popover, PopoverContent, PopoverTrigger } from "@lazuli/ui";
import copyPt from "../../i18n/pt";
import { formatMessage } from "../../i18n/format-message";
import { trpc } from "~/lib/trpc";
import { chooseClassHref } from "./class-links";
import styles from "./continuity.module.css";

/** Calls off a first class that has not started, and goes on to where another one is chosen. */
export function CancelEntry({
  studentId,
  actionId,
  className,
}: {
  studentId: string;
  actionId: string;
  className: string;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const utils = trpc.useUtils();
  const cancel = trpc.enrollment.cancelScheduled.useMutation({
    onSuccess: async () => {
      // The page it goes to has to know that this class is gone.
      await utils.invalidate();
      router.push(chooseClassHref(studentId));
    },
  });
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (cancel.isPending) return;
        setOpen(next);
        cancel.reset();
      }}
    >
      <PopoverTrigger
        render={<Button type="button" variant="ghost" size="sm" className="justify-self-start" />}
      >
        <Undo2 aria-hidden="true" /> {copyPt.continuityChooseAnother}
      </PopoverTrigger>
      <PopoverContent align="start" size="menu" showArrow={false}>
        <div className={styles.undo}>
          <p>{formatMessage(copyPt.formatContinuityCancelEntry, className)}</p>
          {cancel.error && (
            <p role="alert" className={styles.error}>
              {cancel.error.message}
            </p>
          )}
          <Button
            type="button"
            size="sm"
            loading={cancel.isPending}
            onClick={() => cancel.mutate({ actionId })}
          >
            {copyPt.continuityCancelEntry}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
