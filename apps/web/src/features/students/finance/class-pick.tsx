"use client";
import { useState, type ReactElement } from "react";
import { SearchSelect } from "@lazuli/ui";
import { compactSchedule } from "~/features/class-formation/shared";
import type { NextClass } from "~/features/continuity/continuity-model";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../i18n/pt";
import { findRooms, type RoomOption } from "./class-search";
import { inPeriod } from "./going";
import { useLedger } from "./store";
import { plural } from "./texts";
import { GOING_FRESH_MS } from "./warm-renewal";
import styles from "./class-pick.module.css";

/** The classes of the ledger, with teacher, stage, timetable and seats once those arrive. */
export function useRooms(period: { start: string; end: string }, enabled = true): RoomOption[] {
  const { studentId, classes } = useLedger();
  const { data } = trpc.continuity.read.useQuery(
    { studentId },
    { enabled, staleTime: GOING_FRESH_MS },
  );
  const rooms = new Map(data?.classes.map((room) => [room.classId, room]));
  // The classes of the period come before; the ones the Formação does not tell about, between.
  const place = ({ room }: RoomOption): number => {
    if (!room) return 1;
    return inPeriod(room, period) ? 0 : 2;
  };
  return classes
    .map(({ id, name }): RoomOption => ({ key: id, name, room: rooms.get(id) ?? null }))
    .toSorted((left, right) => place(left) - place(right));
}
export const asOption = (room: NextClass): RoomOption => ({ key: room.key, name: room.name, room });

/** Finds a class by its teacher, stage, days or hour. The chosen one stays written in the field. */
export function ClassPick({
  id,
  options,
  value,
  onChange,
  suggested = null,
  none,
}: {
  id?: string;
  options: readonly RoomOption[];
  value: string;
  onChange: (key: string) => void;
  /** The key of the class that fits best. */
  suggested?: string | null;
  /** What going without a class is called, when that is an answer. */
  none?: string;
}): ReactElement {
  const [typed, setTyped] = useState<string | null>(null);
  const chosen = options.find(({ key }) => key === value);
  const found = findRooms(options, typed ?? "");
  const byKey = new Map(found.map((option) => [option.key, option]));
  return (
    <div
      className={styles.pick}
      onBlur={() => setTyped(null)}
      onFocus={(event) => {
        if (event.target instanceof HTMLInputElement) event.target.select();
      }}
    >
      <SearchSelect
        emptyMessage={copyPt.ledgerNoClassFound}
        {...(id ? { id } : { label: copyPt.class })}
        name="ledger-class"
        onClear={() => onChange("")}
        onQueryChange={setTyped}
        onSelect={({ id }) => {
          setTyped(null);
          onChange(id);
        }}
        openOnFocus
        options={[
          ...found.map(({ key, name }) => ({ id: key, label: name })),
          ...(none && !typed ? [{ id: "", label: none }] : []),
        ]}
        placeholder={copyPt.ledgerSearchClass}
        query={typed ?? chosen?.name ?? ""}
        renderOption={({ id, label }) => (
          <RoomLines
            option={byKey.get(id)}
            title={label}
            suggested={id !== "" && id === suggested}
          />
        )}
        value={null}
        wide
      />
    </div>
  );
}

function RoomFacts({ room }: { room: NextClass }): ReactElement {
  return (
    <>
      <span className={styles.seats} data-full={room.full || undefined}>
        {room.full
          ? copyPt.ledgerRoomFull
          : plural(room.capacity - room.taken, [copyPt.ledgerSeat, copyPt.ledgerSeats])}
      </span>
      <small>{room.stage ?? copyPt.customClass}</small>
      <small>{room.slots.length > 0 ? compactSchedule(room.slots) : copyPt.timetableToSet}</small>
      <small>{room.teacher ?? copyPt.continuityNoTeacher}</small>
    </>
  );
}

function RoomLines({
  option,
  title,
  suggested,
}: {
  option: RoomOption | undefined;
  title: string;
  suggested: boolean;
}): ReactElement {
  const room = option?.room;
  return (
    <span className={styles.room}>
      <span className={styles.name}>
        <strong>{title}</strong>
        {room ? <small>{room.semester}</small> : null}
        {suggested ? <em>{copyPt.ledgerRoomSuggested}</em> : null}
        {room && !room.classId ? <em>{copyPt.ledgerRoomPlanned}</em> : null}
      </span>
      {room ? <RoomFacts room={room} /> : null}
    </span>
  );
}
