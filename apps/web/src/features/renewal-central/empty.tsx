import type { ReactElement, ReactNode } from "react";

import {
  CalendarPlus,
  CloudOff,
  GraduationCap,
  SearchCheck,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";
import Link from "next/link";

import { Button, EmptyState } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { academicPeriodsUrl } from "~/features/class-formation/links";
import { formationUrl } from "~/features/class-organization/links";
import type { Central } from "./data";
import { FormClass, NewClass } from "./form-class";
import { queueOf, type OrganizationBoard } from "./formation";
import { counted, type Board, type Filter } from "./model";
import { PrepareButton } from "./prepare-button";

export function FormationButton({
  semesterId,
  children,
}: {
  semesterId: string;
  children: ReactNode;
}): ReactElement {
  return (
    <Button
      nativeButton={false}
      render={<Link href={formationUrl(semesterId ? { semestre: semesterId } : {})} />}
      size="sm"
      variant="secondary"
    >
      {children}
    </Button>
  );
}

/** Fills the page when there is nothing to list. */
export function Blank({ children }: { children: ReactNode }): ReactElement {
  return (
    <div className="lz-arrive mb-6 grid min-h-0 flex-1 place-items-center rounded-lg bg-card">
      {children}
    </div>
  );
}

/** Trying again helps when it failed; when it is gone, the way out is back to the school. */
export function LoadFailure({
  retry,
  title = copyPt.renewalNotLoaded,
  home,
}: {
  retry: () => void;
  title?: string;
  home?: string;
}): ReactElement {
  return (
    <Blank>
      <EmptyState
        action={
          home ? (
            <Button nativeButton={false} render={<Link href={home} />} size="sm">
              {copyPt.viewAllClasses}
            </Button>
          ) : (
            <Button onClick={retry} size="sm">
              {copyPt.tryAgain}
            </Button>
          )
        }
        icon={<CloudOff />}
        role="alert"
        title={title}
      />
    </Blank>
  );
}

const waitingText = ({ people, unprepared }: Board): string | undefined => {
  const amount = people.length + unprepared.length;
  return amount === 0
    ? undefined
    : counted(amount, [copyPt.renewalOneWaitsRoom, copyPt.renewalManyWaitRoom]);
};

/** The first class of a semester: from the classes of today, from the queue, or from nothing. */
function FirstRoom({
  board,
  central: { place, semesterId },
  formation,
}: {
  board: Board;
  central: Central;
  formation: OrganizationBoard | undefined;
}): ReactElement {
  const queue = formation !== undefined && queueOf(formation).length > 0;
  const prepare = board.unprepared.length;
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <PrepareButton amount={prepare} semesterId={semesterId} />
      {queue && (
        <FormClass
          formation={formation}
          place={place}
          variant={prepare > 0 ? "secondary" : "primary"}
        />
      )}
      <NewClass
        place={place}
        semesterId={semesterId}
        variant={prepare > 0 || queue ? "secondary" : "primary"}
      />
    </div>
  );
}

/** Says which step before this one is missing, and does it. */
export function MissingStep({
  central,
  formation,
}: {
  central: Central;
  formation: OrganizationBoard | undefined;
}): ReactElement {
  const { board } = central;
  const waiting = board && waitingText(board);
  return (
    <Blank>
      <EmptyState
        action={
          board ? (
            <FirstRoom board={board} central={central} formation={formation} />
          ) : (
            <Button nativeButton={false} render={<Link href={academicPeriodsUrl} />} size="sm">
              {copyPt.renewalConfigureSemesters}
            </Button>
          )
        }
        icon={board ? <Users /> : <CalendarPlus />}
        title={
          board
            ? formatMessage(copyPt.renewalNoRoomsIn, board.semester.name)
            : copyPt.renewalNoSemester
        }
        {...(waiting ? { description: waiting } : {})}
      />
    </Blank>
  );
}

const ICONS: Partial<Record<Filter, ReactElement>> = {
  atencao: <SearchCheck />,
  saem: <UserMinus />,
  novos: <UserPlus />,
  concluem: <GraduationCap />,
};
const TITLES: Record<Filter, string> = {
  todas: copyPt.renewalNoneReady,
  atencao: copyPt.renewalNobodyAtRisk,
  saem: copyPt.renewalNoExits,
  novos: copyPt.renewalNoNewcomers,
  concluem: copyPt.renewalNobodyFinishes,
  prontas: copyPt.renewalNoneReady,
  faltando: copyPt.renewalNothingMissing,
};

/** With no grades yet, nobody at risk would be an answer the school does not have. */
export function FilterEmpty({
  filter,
  evaluated,
  showAll,
}: {
  filter: Filter;
  evaluated: number;
  showAll: () => void;
}): ReactElement {
  const unrated = filter === "atencao" && evaluated === 0;
  return (
    <Blank>
      <EmptyState
        action={
          <Button onClick={showAll} size="sm" variant="secondary">
            {copyPt.viewAllClasses}
          </Button>
        }
        icon={ICONS[filter] ?? <Users />}
        title={unrated ? copyPt.renewalNotRated : TITLES[filter]}
      />
    </Blank>
  );
}
