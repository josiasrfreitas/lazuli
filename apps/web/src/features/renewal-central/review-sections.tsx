import { useState, type ReactElement, type ReactNode } from "react";

import { ChevronDown } from "lucide-react";

import {
  Badge,
  Button,
  Checkbox,
  cn,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import {
  dayMonth,
  entryNote,
  exitReason,
  fullDate,
  gapsNote,
  groupOf,
  mayConfirm,
  roomSchedule,
  roomTitle,
  seatKind,
  type Person,
  type Room,
  type Seat,
} from "./model";
import { SeatFace } from "./seat";

const CHUNK = 40;
const plain = (text: string): string =>
  text
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Who a review is about, sorted by what the server says of each person. */
export type Sections = {
  ready: Seat[];
  already: Seat[];
  fresh: Seat[];
  leaving: Seat[];
  finishing: Seat[];
  out: Seat[];
};

export function sectionsOf(people: readonly Person[]): Sections {
  const seats = people.map((person) => ({ person, kind: seatKind(person) }));
  const stay = seats.filter((seat) => groupOf(seat) === "stay");
  const placed = (seat: Seat): boolean => seat.person.roomId !== null;
  return {
    ready: stay.filter(
      (seat) => (seat.kind === "stays" || seat.kind === "unknown") && placed(seat),
    ),
    already: stay.filter((seat) => seat.kind === "confirmed"),
    fresh: seats.filter((seat) => groupOf(seat) === "new"),
    leaving: seats.filter((seat) => groupOf(seat) === "leave"),
    finishing: seats.filter((seat) => groupOf(seat) === "finish"),
    out: stay.filter(
      (seat) => seat.kind === "risk" || (seat.kind !== "confirmed" && !placed(seat)),
    ),
  };
}

type Line = { seat: Seat; detail: string; end?: ReactNode };

/** People by parts, so seven hundred open as fast as ten. */
function People({ lines }: { lines: Line[] }): ReactElement {
  const [shown, setShown] = useState(CHUNK);
  return (
    <>
      <ul className="grid sm:grid-cols-2 sm:gap-x-8">
        {lines.slice(0, shown).map(({ seat, detail, end }) => (
          <li key={seat.person.id} className="lz-arrive flex h-12 items-center gap-3">
            <SeatFace seat={seat} />
            <span className="grid min-w-0 flex-1">
              <span className="truncate text-control">{seat.person.name}</span>
              {detail && (
                <span className="truncate text-caption text-muted-foreground">{detail}</span>
              )}
            </span>
            {end}
          </li>
        ))}
      </ul>
      {lines.length > shown && (
        <Button
          className="my-2"
          onClick={() => setShown(shown + CHUNK)}
          size="sm"
          variant="secondary"
        >
          {formatMessage(copyPt.renewalMore, Math.min(CHUNK, lines.length - shown))}
        </Button>
      )}
    </>
  );
}

function Fold({
  title,
  amount,
  aside,
  open,
  inner = false,
  start,
  children,
}: {
  title: ReactNode;
  amount: number;
  aside?: ReactNode;
  open: boolean;
  inner?: boolean;
  start?: ReactNode;
  children: ReactNode;
}): ReactElement | null {
  const [starts] = useState(open);
  if (amount === 0) return null;
  return (
    <Collapsible
      className={cn(!inner && "border-b border-border-subtle last:border-0")}
      defaultOpen={starts}
    >
      <div className="flex items-center gap-3">
        {start}
        <CollapsibleTrigger
          className={cn(
            "group/fold flex min-w-0 flex-1 items-center gap-3 rounded-sm text-left outline-none focus-visible:shadow-focus",
            inner ? "h-11 text-control" : "h-14 text-h3 font-semibold",
          )}
        >
          <span className="truncate">{title}</span>
          <span
            key={amount}
            className="lz-arrive text-control font-normal tabular-nums text-muted-foreground"
          >
            {amount}
          </span>
          {aside}
          <ChevronDown
            aria-hidden="true"
            className="ml-auto size-4 text-icon transition-transform duration-base group-data-panel-open/fold:rotate-180 motion-reduce:transition-none"
          />
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent className="pb-3" motion="fade">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

const toggled = (set: ReadonlySet<string>, ids: string[], on: boolean): Set<string> => {
  const next = new Set(set);
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return next;
};

export type Choice = {
  /** Who the team took out of a confirmation, and who it put in from the ones left out. */
  removed: ReadonlySet<string>;
  setRemoved: (ids: ReadonlySet<string>) => void;
  added: ReadonlySet<string>;
  setAdded: (ids: ReadonlySet<string>) => void;
};

type Props = Choice & {
  sections: Sections;
  rooms: readonly Room[];
  query: string;
  editable: boolean;
};

function ReadyRooms({ sections, rooms, query, editable, removed, setRemoved }: Props) {
  const alone = new Set(sections.ready.map((seat) => seat.person.roomId)).size === 1;
  return (
    <>
      {rooms.map((room) => {
        const seats = sections.ready.filter((seat) => seat.person.roomId === room.id);
        const ids = seats.map((seat) => seat.person.id);
        const kept = ids.filter((id) => !removed.has(id)).length;
        const name = `${roomTitle(room)}, ${roomSchedule(room)}`;
        return (
          <Fold
            key={`${room.id}-${query}`}
            amount={editable ? kept : seats.length}
            inner
            open={query !== "" || alone}
            start={
              editable && seats.length > 0 ? (
                <Checkbox
                  aria-label={formatMessage(copyPt.renewalConfirmPerson, name)}
                  checked={kept === ids.length}
                  indeterminate={kept > 0 && kept < ids.length}
                  onCheckedChange={(on) => setRemoved(toggled(removed, ids, !on))}
                />
              ) : undefined
            }
            title={
              <>
                {roomTitle(room)}{" "}
                <span className="text-caption text-muted-foreground">{roomSchedule(room)}</span>
              </>
            }
          >
            <People
              lines={seats.map((seat) => ({
                seat,
                detail: gapsNote(seat.person),
                end: editable ? (
                  <Checkbox
                    aria-label={formatMessage(copyPt.renewalConfirmPerson, seat.person.name)}
                    checked={!removed.has(seat.person.id)}
                    onCheckedChange={(on) => setRemoved(toggled(removed, [seat.person.id], !on))}
                  />
                ) : undefined,
              }))}
            />
          </Fold>
        );
      })}
    </>
  );
}

const outDetail = ({ person }: Seat): string => {
  if (person.roomId === null) return person.stageId ? copyPt.noClass : copyPt.stageTbd;
  return person.hold.join(", ");
};

/** Each part folded, opened when there is one room or a search. */
export function ReviewSections(props: Props): ReactElement {
  const { query, editable, removed, added, setAdded } = props;
  const wanted = plain(query.trim());
  const found = (seats: Seat[]): Seat[] =>
    wanted ? seats.filter((seat) => plain(seat.person.name).includes(wanted)) : seats;
  const ready = found(props.sections.ready);
  const already = found(props.sections.already);
  const fresh = found(props.sections.fresh);
  const leaving = found(props.sections.leaving);
  const finishing = found(props.sections.finishing);
  const out = found(props.sections.out);
  const lacking = fresh.filter((seat) => seat.person.entry?.state !== "ready");
  const unsigned = leaving.filter((seat) => !seat.person.exit?.signed).length;
  const undecided = finishing.filter((seat) => seat.kind === "finishing").length;
  const searching = wanted !== "";
  const known = ready.filter((seat) => seat.person.gaps.length === 0);
  const assumed = ready.filter((seat) => seat.person.gaps.length > 0);
  const kept = (seats: Seat[]): number =>
    editable ? seats.filter((seat) => !removed.has(seat.person.id)).length : seats.length;
  const alone = new Set(ready.map((seat) => seat.person.roomId)).size === 1;
  const total = [ready, already, fresh, leaving, finishing, out].flat().length;
  if (searching && total === 0)
    return (
      <p className="py-8 text-center text-control text-muted-foreground" role="status">
        {copyPt.renewalNobodyFound}
      </p>
    );
  const line = (seat: Seat, detail: string): Line => ({ seat, detail });
  return (
    <div key={String(searching)}>
      <Fold
        amount={kept(known)}
        open={searching || alone}
        title={editable ? copyPt.renewalConfirmNow : copyPt.toConfirm}
      >
        <ReadyRooms {...props} sections={{ ...props.sections, ready: known }} />
      </Fold>
      <Fold
        amount={kept(assumed)}
        open={searching || alone}
        title={editable ? copyPt.renewalConfirmLacking : copyPt.renewalToConfirmLacking}
      >
        <ReadyRooms {...props} sections={{ ...props.sections, ready: assumed }} />
      </Fold>
      <Fold amount={already.length} open={searching} title={copyPt.renewalAlreadyConfirmed}>
        <People
          lines={already.map((seat) => {
            const { confirmation } = seat.person;
            const at = confirmation ? new Date(confirmation.at).toISOString().slice(0, 10) : "";
            return line(seat, confirmation ? `${confirmation.by}, ${dayMonth(at)}` : "");
          })}
        />
      </Fold>
      <Fold
        amount={fresh.length}
        aside={
          lacking.length > 0 && (
            <Badge variant="info">{formatMessage(copyPt.renewalWithPending, lacking.length)}</Badge>
          )
        }
        open={searching}
        title={copyPt.analyticsForecastEntrants}
      >
        <People lines={fresh.map((seat) => line(seat, entryNote(seat.person)))} />
      </Fold>
      <Fold
        amount={leaving.length}
        aside={
          unsigned > 0 && (
            <Badge variant="warning">{formatMessage(copyPt.renewalUnsignedMany, unsigned)}</Badge>
          )
        }
        open={searching}
        title={copyPt.analyticsForecastLeaving}
      >
        <People
          lines={leaving.map((seat) => {
            const exit = seat.person.exit;
            return {
              seat,
              detail: [exit ? exitReason(exit) : "", exit?.lastDay ? fullDate(exit.lastDay) : ""]
                .filter(Boolean)
                .join(", "),
              end: !exit?.signed && <Badge variant="warning">{copyPt.renewalNoAgreement}</Badge>,
            };
          })}
        />
      </Fold>
      <Fold
        amount={finishing.length}
        aside={
          undecided > 0 && (
            <Badge variant="warning">{formatMessage(copyPt.renewalToDecide, undecided)}</Badge>
          )
        }
        open={searching}
        title={copyPt.renewalFinishing}
      >
        <People
          lines={finishing.map((seat) =>
            line(
              seat,
              seat.kind === "finishing"
                ? copyPt.renewalFinishingOpen
                : copyPt.renewalFinishesCourse,
            ),
          )}
        />
      </Fold>
      <Fold amount={out.length} open title={copyPt.renewalLeftOut}>
        <People
          lines={out.map((seat) => ({
            seat,
            detail: outDetail(seat),
            end:
              editable && mayConfirm(seat.person) ? (
                <Checkbox
                  aria-label={formatMessage(copyPt.renewalIncludeName, seat.person.name)}
                  checked={added.has(seat.person.id)}
                  onCheckedChange={(on) => setAdded(toggled(added, [seat.person.id], on))}
                />
              ) : undefined,
          }))}
        />
      </Fold>
    </div>
  );
}

/** A review as it was recorded: where it looked, and who was confirmed or still open then. */
export function RecordSections({
  record,
  people,
  rooms,
}: {
  record: {
    roomIds: string[] | null;
    studentIds: string[] | null;
    confirmedIds: string[];
    pendingIds: string[];
  };
  people: readonly Person[];
  rooms: readonly Room[];
}): ReactElement {
  const names = new Map(people.map((person) => [person.studentId, person.name]));
  const where = record.roomIds
    ? rooms
        .filter((room) => record.roomIds?.includes(room.id))
        .map((room) => `${roomTitle(room)}, ${roomSchedule(room)}`)
        .join("; ")
    : record.studentIds
      ? formatMessage(copyPt.formatStudents, record.studentIds.length)
      : copyPt.theWholeSchool;
  const list = (ids: string[]): string[] =>
    ids
      .map((id) => names.get(id) ?? "")
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, "pt-BR"));
  const parts = [
    { title: copyPt.renewalAlreadyConfirmed, names: list(record.confirmedIds) },
    { title: copyPt.toConfirm, names: list(record.pendingIds) },
  ];
  return (
    <div className="lz-arrive grid gap-2 pt-2">
      <p className="text-control text-muted-foreground">{where}</p>
      {parts.map((part) => (
        <Fold key={part.title} amount={part.names.length} open={false} title={part.title}>
          <ul className="grid gap-x-8 sm:grid-cols-2">
            {part.names.map((name, index) => (
              <li key={`${name}-${String(index)}`} className="flex h-9 items-center text-control">
                {name}
              </li>
            ))}
          </ul>
        </Fold>
      ))}
    </div>
  );
}
