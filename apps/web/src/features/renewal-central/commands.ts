import { useCallback } from "react";

import { toastManager } from "@lazuli/ui";

import type { RouterInputs } from "@lazuli/api";
import copyPt from "../../i18n/pt";
import { trpc } from "~/lib/trpc";

type Decision = RouterInputs["semesterOrganization"]["central"]["decide"];
/** One of the commands of `decide`, without the semester the page already knows. */
export type Command = Decision extends infer D
  ? D extends Decision
    ? Omit<D, "semesterId">
    : never
  : never;
/** What a failed call tells: a message, and the server's code when there is one. */
export type Failure = {
  message: string;
  /** Takes the place of "nothing was saved" when only a part was refused. */
  title?: string;
  data?: { code?: string } | null | undefined;
};
export const failureOf = (error: Error | null): Failure => error ?? { message: "" };
export type Selection = { id: string; version: number }[];

const TOAST_MS = 6000;

/** Nothing was written: say why, and bring the page up to date when someone got there first. */
export function useFailure(
  conflict: string = copyPt.renewalChangedMeanwhile,
): (error: Failure) => void {
  const utils = trpc.useUtils();
  return useCallback(
    (error) => {
      const code = error.data?.code;
      if (code === "CONFLICT") {
        void utils.semesterOrganization.invalidate();
        toastManager.add({ title: conflict, type: "error" });
        return;
      }
      const { message, title = copyPt.renewalNotSaved } = error;
      toastManager.add({
        title,
        ...(message ? { description: message } : {}),
        type: "error",
      });
    },
    [conflict, utils],
  );
}

const DONE = "job-success";

/** Says that it worked. */
export const say = (title: string): void => {
  toastManager.add({ title, type: DONE });
};

/** Says what was done and offers the way back, with the versions the command gave. */
export function offerUndo(title: string, undo: () => void): void {
  let used = false;
  const id = toastManager.add({
    title,
    type: DONE,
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
        const changed = await mutateAsync({ ...command, semesterId });
        const refresh = (): void => {
          void utils.semesterOrganization.invalidate();
          void utils.continuity.invalidate();
        };
        refresh();
        offerUndo(done, () => {
          mutateAsync({ semesterId, action: "undo", selection: changed })
            .then(() => {
              refresh();
              toastManager.add({ title: copyPt.renewalUndone, type: DONE });
            })
            .catch((error: Error) => failure(error));
        });
        return changed;
      } catch (error) {
        failure(failureOf(error instanceof Error ? error : null));
        return null;
      }
    },
    [failure, mutateAsync, semesterId, utils],
  );
  return { run, busy: mutation.isPending };
}
