"use client";

import type { ReactElement } from "react";

import { Button, toastManager } from "@lazuli/ui";

import copyPt from "../../i18n/pt";
import { useStaffAccess } from "~/lib/staff-access-context";
import { trpc } from "~/lib/trpc";
import { useFailure } from "./commands";
import { leftOutTitle, useLeftOut } from "./left-out";
import { counted, isOver, type Board } from "./model";

/** How many preparing would bring. */
export const preparable = ({ unprepared }: Pick<Board, "unprepared">): number =>
  unprepared.filter((person) => person.preparable).length;

/** The semester they can be brought from, while there is someone to bring. */
export const bringsFrom = (board: Board | undefined): string | undefined =>
  board && preparable(board) > 0 ? board.source?.name : undefined;

/**
 * Brings the current students into the proposals, keeping the ones already there. It cannot be
 * undone, so the button says what it does and no toast offers a way back. Same rule as the server.
 * Then it lists who stayed out, and the list stays at hand.
 */
export function PrepareButton({
  board,
  semesterId,
}: {
  board: Board;
  semesterId: string;
}): ReactElement | null {
  const allowed = useStaffAccess().administrative;
  const utils = trpc.useUtils();
  const failure = useFailure();
  const { people, show } = useLeftOut();
  const prepare = trpc.semesterOrganization.prepare.useMutation({
    onSuccess: ({ students }) => {
      // The list opens with who is still out, not with the one from before.
      void utils.semesterOrganization.invalidate().then(show);
      toastManager.add({
        title: counted(students, [copyPt.renewalPlacedOne, copyPt.renewalPlacedMany]),
        type: "job-success",
      });
    },
    onError: failure,
  });
  if (!allowed || isOver(board)) return null;
  const amount = preparable(board);
  return (
    <>
      {amount > 0 && (
        <Button
          className="lz-arrive"
          disabled={prepare.isPending}
          onClick={() => prepare.mutate({ semesterId })}
          size="sm"
        >
          {prepare.isPending
            ? copyPt.sending
            : counted(amount, [copyPt.renewalPlaceOne, copyPt.renewalPlaceMany])}
        </Button>
      )}
      {amount === 0 && people.length > 0 && (
        <Button className="lz-arrive" onClick={show} size="inline" variant="link">
          {leftOutTitle(people.length)}
        </Button>
      )}
    </>
  );
}
