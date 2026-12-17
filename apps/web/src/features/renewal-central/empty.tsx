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
import { formationUrl } from "~/features/class-organization/links";
import type { Central } from "./data";
import { counted, countsPeople, type Board, type Filter } from "./model";

export function FormationButton({
  semesterId,
  children,
  primary = false,
}: {
  semesterId: string;
  children: ReactNode;
  primary?: boolean;
}): ReactElement {
  return (
    <Button
      nativeButton={false}
      render={<Link href={formationUrl(semesterId ? { semestre: semesterId } : {})} />}
      size="sm"
      variant={primary ? "primary" : "secondary"}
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

/** Says which step before this one is missing, and leads to it. */
export function MissingStep({ central }: { central: Central }): ReactElement {
  const { board, semesterId } = central;
  const waiting = board && waitingText(board);
  return (
    <Blank>
      <EmptyState
        action={
          <FormationButton primary semesterId={semesterId}>
            {copyPt.prepareClasses}
          </FormationButton>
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

export function FilterCount({
  amount,
  filter,
  hasAcademicData,
}: {
  amount: number | undefined;
  filter: Filter;
  hasAcademicData: boolean | undefined;
}): ReactElement {
  if (filter === "atencao" && hasAcademicData === false)
    return <span className="ml-1.5">{copyPt.renewalNotRated}</span>;
  return (
    <>
      <span className="ml-1.5 min-w-4 text-left tabular-nums">
        {amount !== undefined && (
          <span key={amount} className="lz-arrive inline-block">
            {amount}
          </span>
        )}
      </span>
      <span className="sr-only">
        {countsPeople(filter) ? copyPt.renewalPeopleUnit : copyPt.classes2}
      </span>
    </>
  );
}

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
