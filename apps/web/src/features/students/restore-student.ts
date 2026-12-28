import { useState } from "react";
import { toastManager } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";

/** Brings back a student removed by mistake, from the confirmation or from the activity log. */
export function useRestoreStudent(studentId: string): {
  restore: () => Promise<void>;
  pending: boolean;
} {
  const utils = trpc.useUtils();
  const [pending, setPending] = useState(false);
  const restore = async (): Promise<void> => {
    setPending(true);
    try {
      const { overCapacity } = await utils.client.students.restore.mutate({ id: studentId });
      await utils.invalidate();
      toastManager.add({
        title: copyPt.deleteStudentRestored,
        description:
          overCapacity
            .map(({ className, enrolled, capacity }) =>
              formatMessage(copyPt.formatClassOverCapacity, className, enrolled, capacity),
            )
            .join(" ") || undefined,
        type: overCapacity.length > 0 ? "warning" : "success",
      });
    } catch (error) {
      toastManager.add({
        title: copyPt.deleteStudentRestoreFailed,
        description: error instanceof Error ? error.message : undefined,
        type: "error",
      });
    } finally {
      setPending(false);
    }
  };
  return { restore, pending };
}
