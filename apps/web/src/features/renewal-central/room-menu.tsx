"use client";

import { useState, type ReactElement, type ReactNode } from "react";

import { Ellipsis } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button, Popover, PopoverContent, PopoverTrigger } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { ClassPlanForm } from "~/features/class-formation/plan-form";
import { PlanStatusDialog } from "~/features/class-formation/plan-status-dialog";
import { PostponeDialog } from "~/features/class-formation/postpone-dialog";
import { useOrganizationRefresh } from "~/features/class-formation/shared";
import { SelectControl } from "~/features/classes/form-controls";
import { TaskDialog } from "~/features/shared/task-form";
import { trpc } from "~/lib/trpc";
import { say } from "./commands";
import type { Central } from "./data";
import { mayPostpone, type ClassPlan, type OrganizationBoard } from "./formation";
import { roomHref } from "./location";
import { roomSchedule, roomTitle, seatedFirst, takes, type Board, type Room } from "./model";

type Task = "edit" | "postpone" | "open" | "join" | "close";
const JOIN_FORM = "renewal-join";

/** A menu for what is done now and then, so the page keeps one main action. */
export function ActionMenu({
  children,
}: {
  children: (close: () => void) => ReactNode;
}): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        aria-label={copyPt.moreActions}
        render={<Button size="icon-sm" title={copyPt.moreActions} variant="secondary" />}
      >
        <Ellipsis aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" className="grid min-w-52" size="menu">
        {children(() => setOpen(false))}
      </PopoverContent>
    </Popover>
  );
}

export function MenuAction({
  onClick,
  destructive = false,
  children,
}: {
  onClick: () => void;
  destructive?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <Button
      className="justify-start"
      onClick={onClick}
      size="sm"
      variant={destructive ? "destructive-ghost" : "ghost"}
    >
      {children}
    </Button>
  );
}

/** Rooms which teach what this one teaches, those with a seat for everyone first. */
const takers = ({ rooms, people }: Board, room: Room): Room[] => {
  const moving = people.filter((person) => person.roomId === room.id && !person.exit);
  const others = rooms.filter(
    (other) =>
      other.id !== room.id &&
      takes(other, moving.length) &&
      (other.scheduleType === "PERSONALIZED" ||
        moving.every((person) => person.stageId === other.stageId)) &&
      (moving.length > 0 || other.stageId === room.stageId),
  );
  return seatedFirst(others, moving.length);
};

function JoinTarget({
  options,
  value,
  onChange,
}: {
  options: Room[];
  value: string;
  onChange: (id: string) => void;
}): ReactElement {
  if (options.length === 0)
    return <p className="text-control text-muted-foreground">{copyPt.renewalJoinNone}</p>;
  return (
    <>
      <p className="text-control text-muted-foreground">{copyPt.renewalJoinText}</p>
      <SelectControl
        choices={options.map((other) => ({
          value: other.id,
          label: formatMessage(
            copyPt.renewalRoomOption,
            `${roomTitle(other)}, ${roomSchedule(other)}`,
            other.taken,
            other.capacity,
          ),
        }))}
        label={copyPt.renewalJoinTo}
        name="join-target"
        onChange={onChange}
        value={value}
      />
    </>
  );
}

/** Everyone goes to the other room in one step, or nobody does. */
function JoinRoom({
  room,
  plan,
  central,
  board,
  onClose,
}: {
  room: Room;
  plan: ClassPlan;
  central: Central;
  board: Board;
  onClose: () => void;
}): ReactElement {
  const router = useRouter();
  const refresh = useOrganizationRefresh();
  const options = takers(board, room);
  const [targetId, setTargetId] = useState(options.length === 1 ? (options[0]?.id ?? "") : "");
  const target = options.find((other) => other.id === targetId);
  const merge = trpc.semesterOrganization.mergeClass.useMutation({
    onSuccess: async (_result, { targetId: joined }) => {
      router.replace(roomHref(joined, central.place));
      await refresh();
      say(copyPt.renewalRoomsJoined);
      onClose();
    },
  });
  return (
    <TaskDialog
      compactHeader
      description={`${roomTitle(room)}, ${roomSchedule(room)}`}
      error={merge.error?.message}
      firstField="join-target"
      formId={JOIN_FORM}
      onClose={onClose}
      pending={merge.isPending}
      size="compact"
      submitDisabled={!target}
      submitLabel={copyPt.renewalJoinDo}
      title={copyPt.renewalJoinRoom}
    >
      <form
        className="grid gap-3 pt-3 pb-1"
        id={JOIN_FORM}
        onSubmit={(event) => {
          event.preventDefault();
          if (target && !merge.isPending)
            merge.mutate({
              id: plan.id,
              version: plan.version,
              targetId: target.id,
              targetVersion: target.version,
            });
        }}
      >
        <JoinTarget onChange={setTargetId} options={options} value={targetId} />
      </form>
    </TaskDialog>
  );
}

type MenuProps = {
  room: Room;
  plan: ClassPlan;
  central: Central;
  board: Board;
  formation: OrganizationBoard;
  /** Nobody to publish yet: the class can still open and take enrollments. */
  empty: boolean;
};

function TaskForm({
  task,
  onClose,
  ...props
}: MenuProps & { task: Task; onClose: () => void }): ReactElement {
  const { room, plan, central, board, formation } = props;
  switch (task) {
    case "edit": {
      return (
        <ClassPlanForm
          onClose={onClose}
          onSaved={() => {
            say(copyPt.renewalRoomSaved);
            onClose();
          }}
          plan={plan}
          semesterId={central.semesterId}
        />
      );
    }
    case "postpone": {
      return (
        <PostponeDialog
          board={formation}
          onClose={onClose}
          onFeedback={() => say(copyPt.renewalPostponed)}
          plan={plan}
        />
      );
    }
    case "join": {
      return <JoinRoom board={board} central={central} onClose={onClose} plan={plan} room={room} />;
    }
    default: {
      return (
        <PlanStatusDialog
          onClose={onClose}
          onFeedback={() => say(task === "open" ? copyPt.renewalOpened : copyPt.renewalClosed)}
          open={task === "open"}
          plan={plan}
        />
      );
    }
  }
}

export function RoomMenu(props: MenuProps): ReactElement {
  const { plan, board, formation, empty } = props;
  const [task, setTask] = useState<Task | null>(null);
  return (
    <>
      <ActionMenu>
        {(close) => {
          const start = (next: Task) => (): void => {
            close();
            setTask(next);
          };
          return (
            <>
              {plan.classId ? (
                <Button
                  className="justify-start"
                  nativeButton={false}
                  render={<Link href={`/turmas/${plan.classId}`} />}
                  size="sm"
                  variant="ghost"
                >
                  {copyPt.editClass}
                </Button>
              ) : (
                <MenuAction onClick={start("edit")}>{copyPt.editClass}</MenuAction>
              )}
              {mayPostpone(plan, { formation, today: board.today }) && (
                <MenuAction onClick={start("postpone")}>{copyPt.poststart}</MenuAction>
              )}
              {!plan.classId && empty && plan.teacherId && (
                <MenuAction onClick={start("open")}>{copyPt.renewalOpenEmpty}</MenuAction>
              )}
              <MenuAction onClick={start("join")}>{copyPt.renewalJoinRoom}</MenuAction>
              <MenuAction destructive onClick={start("close")}>
                {copyPt.undoClass}
              </MenuAction>
            </>
          );
        }}
      </ActionMenu>
      {task && <TaskForm {...props} onClose={() => setTask(null)} task={task} />}
    </>
  );
}
