"use client";

import type { ReactElement } from "react";

import { Button, toastManager } from "@lazuli/ui";

import copyPt from "../../i18n/pt";
import { useStaffAccess } from "~/lib/staff-access-context";
import { trpc } from "~/lib/trpc";
import { useFailure } from "./commands";
import { counted } from "./model";

/**
 * Brings the current students into the proposals, keeping the ones already there. It cannot be
 * undone, so the button says what it does and no toast offers a way back. Same rule as the server.
 */
export function PrepareButton({
  amount,
  semesterId,
}: {
  amount: number;
  semesterId: string;
}): ReactElement | null {
  const allowed = useStaffAccess().administrative;
  const utils = trpc.useUtils();
  const failure = useFailure();
  const prepare = trpc.semesterOrganization.prepare.useMutation({
    onSuccess: ({ students }) => {
      void utils.semesterOrganization.invalidate();
      toastManager.add({
        title: counted(students, [copyPt.renewalPlacedOne, copyPt.renewalPlacedMany]),
        type: "job-success",
      });
    },
    onError: failure,
  });
  if (!allowed || amount === 0) return null;
  return (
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
  );
}
