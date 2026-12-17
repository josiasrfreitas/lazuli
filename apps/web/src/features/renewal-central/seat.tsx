import type { ReactElement } from "react";

import {
  AvatarFigure,
  cn,
  NoteGlimpse,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  type AvatarMark,
} from "@lazuli/ui";

import copyPt from "../../i18n/pt";
import { IntentLink } from "~/components/intent-link";
import { StudentAvatar } from "~/components/student-avatar";
import { trpc } from "~/lib/trpc";
import { useMemory } from "./memory";
import { LIFTED } from "./drag-marks";
import { mayMove, seatStory, type Seat, type SeatKind } from "./model";

const MARKS: Partial<Record<SeatKind, AvatarMark>> = {
  confirmed: "check",
  risk: "warning",
  finished: "graduation",
  unknown: "question",
};

/** The face and its state. Colour only means state here, so the initials stay neutral. */
export function SeatFace({
  seat: { person, kind },
  size = "md",
}: {
  seat: Seat;
  size?: "md" | "xl" | "2xl";
}): ReactElement {
  const fresh = person.entry !== null && !person.exit;
  return (
    <AvatarFigure
      faded={kind === "leaving"}
      label={fresh && size !== "md" ? copyPt.new : undefined}
      mark={MARKS[kind]}
      name={person.name}
      outlined={fresh}
      size={size}
    >
      <StudentAvatar colorKey={person.studentId} name={person.name} size={size} tone="neutral" />
    </AvatarFigure>
  );
}

/** What opening someone needs: their data on the way, and the way back. */
export function useOpenPerson(
  semesterId: string,
): (id: string) => { onPointerEnter: () => void; onFocus: () => void; onClick: () => void } {
  const { person } = trpc.useUtils().semesterOrganization.central;
  const { opened } = useMemory();
  return (id) => {
    const prefetch = (): void => void person.prefetch({ semesterId, id });
    return {
      onPointerEnter: prefetch,
      onFocus: prefetch,
      onClick: () => {
        opened.current = id;
      },
    };
  };
}

/** A seat seen from afar, one step from the person. */
export function SeatLink({
  seat,
  href,
  semesterId,
  dimmed = false,
  current = false,
  replace = false,
  tabIndex,
}: {
  seat: Seat;
  href: string;
  semesterId: string;
  dimmed?: boolean;
  current?: boolean;
  /** Going to a neighbour: going back still leaves the person. */
  replace?: boolean;
  tabIndex: number;
}): ReactElement {
  const { person } = seat;
  const open = useOpenPerson(semesterId);
  const story = seatStory(seat);
  return (
    <Tooltip>
      <TooltipTrigger
        aria-current={current ? "page" : undefined}
        aria-label={[person.name, story].filter(Boolean).join(", ")}
        className={cn(
          "grid size-8 place-items-center rounded-full transition-[transform,opacity] duration-fast ease-standard",
          "hover:scale-110 focus-visible:shadow-focus active:scale-95 motion-reduce:transition-none",
          dimmed && "opacity-30 hover:opacity-100 focus-visible:opacity-100",
          current ? "outline-2 outline-offset-2 outline-ring" : "outline-none",
          LIFTED,
        )}
        data-drag={mayMove(person) ? person.id : undefined}
        data-flip={person.id}
        data-focus={person.id}
        data-seat={seat.kind}
        render={<IntentLink {...open(person.id)} href={href} replace={replace} />}
        tabIndex={tabIndex}
      >
        <SeatFace seat={seat} />
      </TooltipTrigger>
      <TooltipContent>
        <strong className="block font-semibold" translate="no">
          {person.name}
        </strong>
        {story && <span className="block max-w-60">{story}</span>}
        <NoteGlimpse count={person.noteCount} />
      </TooltipContent>
    </Tooltip>
  );
}
