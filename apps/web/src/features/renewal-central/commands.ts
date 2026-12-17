import { useCallback } from "react";

import { toastManager } from "@lazuli/ui";

import type { RouterInputs } from "@lazuli/api";
import copyPt from "../../i18n/pt";
import { trpc, type ClientError } from "~/lib/trpc";

type Decision = RouterInputs["semesterOrganization"]["central"]["decide"];
/** One of the commands of `decide`, without the semester the page already knows. */
export type Command = Decision extends infer D
  ? D extends unknown
    ? Omit<D, "semesterId">
    : never
  : never;
export type Selection = { id: string; version: number }[];

const TOAST_MS = 6000;

/** Nothing was written: say why, and bring the page up to date when someone got there first. */
export function useFailure(): (error: unknown) => void {
  const utils = trpc.useUtils();
  return useCallback(
    (error) => {
      const code = (error as ClientError | null)?.data?.code;
      if (code === "CONFLICT") {
        void utils.semesterOrganization.central.invalidate();
        toastManager.add({ title: copyPt.renewalChangedMeanwhile, type: "error" });
        return;
      }
      const message = error instanceof Error ? error.message : "";
      toastManager.add({
        title: copyPt.renewalNotSaved,
        ...(message ? { description: message } : {}),
        type: "error",
      });
    },
    [utils],
  );
}

/** Says what was done and offers the way back, with the versions the command gave. */
export function offerUndo(title: string, undo: () => void): void {
  let used = false;
  const id = toastManager.add({
    title,
    type: "job-success",
    timeout: TOAST_MS,
    actionProps: {
      children: copyPt.undo,
      onClick: () => {
        if (used) return;
        used = true;
        toastManager.close(id);
        undo();
      },
    },
  });
}

export type Decide = {
  /** Resolves with the new versions, or null when nothing was written. */
  run: (command: Command, done: string) => Promise<Selection | null>;
  busy: boolean;
};

/**
 * Every change of a proposal goes through here: one call for the whole batch, the page read again
 * after it, and the undo built from what the server answered, never from what is on screen.
 */
export function useDecide(semesterId: string): Decide {
  const utils = trpc.useUtils();
  const failure = useFailure();
  const mutation = trpc.semesterOrganization.central.decide.useMutation();
  const { mutateAsync } = mutation;
  const run = useCallback(
    async (command: Command, done: string): Promise<Selection | null> => {
      try {
        const changed = await mutateAsync({ ...command, semesterId } as Decision);
        void utils.semesterOrganization.central.invalidate();
        offerUndo(done, () => {
          mutateAsync({ semesterId, action: "undo", selection: changed })
            .then(() => {
              void utils.semesterOrganization.central.invalidate();
              toastManager.add({ title: copyPt.renewalUndone, type: "job-success" });
            })
            .catch(failure);
        });
        return changed;
      } catch (error) {
        failure(error);
        return null;
      }
    },
    [failure, mutateAsync, semesterId, utils],
  );
  return { run, busy: mutation.isPending };
}
