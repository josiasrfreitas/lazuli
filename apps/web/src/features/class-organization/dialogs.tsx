"use client";
import { type JSX as ReactJSX } from "react";
import { ResetFormationDialog } from "./reset-formation-dialog";
import { RiskLimitDialog } from "./formation-settings";
import { PostponeDialog } from "~/features/class-formation/postpone-dialog";
import { ClassCreateDialog } from "~/features/classes/create-dialog";
import { ClassPlanForm } from "~/features/class-formation/plan-form";
import { PlacementForm } from "~/features/class-organization/placement-form";
import { PlacementDateDialog } from "~/features/class-formation/placement-date-dialog";
import { ReasonDialog } from "~/features/class-formation/reason-dialog";
import { PlacementHistory } from "./action-dialogs";
import type { OrganizationBoard } from "~/features/class-formation/shared";
import type { OrganizationAction } from "./model";
import { PlanStatusDialog } from "~/features/class-formation/plan-status-dialog";
import { ContinuityDialog } from "./continuity-form";
import { FindStudent } from "./find-student-dialog";
import { MovementForm } from "~/features/class-formation/movement-dialog";

export type OrganizationDialogProps = {
  action: OrganizationAction;
  board: OrganizationBoard;
  onAction: (action: OrganizationAction) => void;
  onClose: () => void;
  onPlan: (id: string) => void;
  onFeedback: (message: string) => void;
};
type Props = OrganizationDialogProps;

export function OrganizationDialogs(props: Props): ReactJSX.Element {
  return (
    renderStudentDialogs(props) ??
    renderPlanDialogs(props) ??
    renderPlacementDialogs(props) ?? <></>
  );
}

function renderStudentDialogs(props: Props): ReactJSX.Element | null {
  const { action, board, onClose, onAction } = props;
  switch (action.kind) {
    case "continuity": {
      return (
        <ContinuityDialog
          row={action.row}
          board={board}
          onClose={onClose}
          onFeedback={props.onFeedback}
        />
      );
    }
    case "findStudent": {
      return <FindStudent board={board} onClose={onClose} onAction={onAction} />;
    }
    default: {
      return null;
    }
  }
}

function renderPlanDialogs(props: Props): ReactJSX.Element | null {
  const { action, board, onClose } = props;
  switch (action.kind) {
    case "resetFormation": {
      return <ResetFormationDialog board={board} onClose={onClose} onFeedback={props.onFeedback} />;
    }
    case "riskLimit": {
      return <RiskLimitDialog {...props} />;
    }
    case "postpone": {
      return <PostponeDialog {...props} plan={action.plan} />;
    }
    case "planStatus": {
      return (
        <PlanStatusDialog
          plan={action.plan}
          open={action.open}
          onClose={onClose}
          onFeedback={props.onFeedback}
        />
      );
    }
    case "plan": {
      if (!action.plan && !action.group)
        return (
          <ClassCreateDialog
            open
            initialSemesterId={board.semester.id}
            onOpenChange={(open) => {
              if (!open) onClose();
            }}
          />
        );
      return (
        <ClassPlanForm
          semesterId={board.semester.id}
          {...(action.plan ? { plan: action.plan } : {})}
          {...(action.group ? { group: action.group } : {})}
          onClose={onClose}
          onSaved={(id) => {
            props.onPlan(id);
            onClose();
          }}
        />
      );
    }
    default: {
      return null;
    }
  }
}

function renderPlacementDialogs(props: Props): ReactJSX.Element | null {
  const { action, board, onClose } = props;
  switch (action.kind) {
    case "placementDate": {
      return (
        <PlacementDateDialog
          row={action.row}
          board={board}
          onClose={onClose}
          onFeedback={props.onFeedback}
        />
      );
    }
    case "placement": {
      return (
        <PlacementForm
          studentId={action.studentId}
          board={board}
          {...(action.row ? { row: action.row } : {})}
          {...(action.planId ? { initialPlanId: action.planId } : {})}
          onClose={onClose}
          onFeedback={props.onFeedback}
        />
      );
    }
    case "withdraw": {
      return <ReasonDialog action="withdraw" row={action.row} board={board} onClose={onClose} />;
    }
    case "history": {
      return <PlacementHistory row={action.row} onClose={onClose} />;
    }
    case "move":
    case "decline": {
      return (
        <MovementForm
          board={board}
          decline={action.kind === "decline"}
          onClose={onClose}
          planId={action.planId}
          rows={action.rows}
        />
      );
    }
    default: {
      return null;
    }
  }
}
