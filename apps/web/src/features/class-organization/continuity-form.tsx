"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import type { Placement, OrganizationBoard } from "~/features/class-formation/shared";
import { CaseForm } from "./case-form";
import { useOrganizationRefresh } from "~/features/class-formation/shared";

type Props = {
  row: Placement;
  board: OrganizationBoard;
  onFeedback: (message: string) => void;
  onClose: () => void;
};

export function ContinuityDialog(props: Props): ReactElement {
  const refresh = useOrganizationRefresh();
  return (
    <CaseForm
      id={props.row.id}
      semesterId={props.row.semesterId}
      version={props.row.version}
      hasBlock={Boolean(props.row.attentionNote)}
      description={`${props.row.studentName} · ${props.board.semester.name}`}
      mode="signal"
      onClose={props.onClose}
      onSaved={async () => {
        await refresh();
        props.onFeedback(formatMessage(copyPt.formatFlagRecorded, props.row.studentName));
      }}
    />
  );
}
