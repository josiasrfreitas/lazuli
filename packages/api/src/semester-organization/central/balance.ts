import { z } from "@lazuli/validators";
import type { Board } from "./read.js";
import type { Review } from "./contracts.js";

const count = z.number().int().nonnegative();
const totals = z.object({
  started: count,
  left: count,
  joined: count,
  today: count,
  leaving: count,
  finishing: count,
  movedOut: count,
  movedIn: count,
  fresh: count,
  forecast: count,
  undecided: count,
  confirmed: count,
});
export const snapshot = z.object({
  day: z.string(),
  roomIds: z.array(z.string()).nullable(),
  studentIds: z.array(z.string()).nullable(),
  balance: totals.nullable(),
  reason: z.string().nullable(),
  confirmedIds: z.array(z.string()),
  forecastIds: z.array(z.string()),
  pendingIds: z.array(z.string()),
});
export function balanceOf(board: Board, scope: Review) {
  const rooms = scope.roomIds ? new Set(scope.roomIds) : null;
  const students = scope.studentIds ? new Set(scope.studentIds) : null;
  const allowed = (id: string) => !students || students.has(id);
  const inside = (id: string | null) => !rooms || (!!id && rooms.has(id));
  const sources = new Set(
    board.rooms.filter((room) => inside(room.id)).map((room) => room.sourceClassId),
  );
  const local = (id: string) => !rooms || sources.has(id);
  const rows = board.people.filter((r) => allowed(r.studentId));
  const next = rows.filter((r) => !r.exit && r.finishing !== "done");
  const expected = new Set(next.filter((r) => inside(r.roomId)).map((p) => p.studentId));
  const confirmed = new Set(
    next
      .filter(
        (r) => inside(r.roomId) && (r.confirmation || (r.entry?.state === "ready" && r.stageId)),
      )
      .map((p) => p.studentId),
  );
  const pending = new Set(
    next
      .filter(
        (r) =>
          inside(r.roomId) &&
          !confirmed.has(r.studentId) &&
          (r.hold.length || r.finishing || r.entry || !r.roomId || r.gaps.length),
      )
      .map((p) => p.studentId),
  );
  for (const person of board.unprepared)
    if (allowed(person.studentId) && local(person.classId)) {
      expected.add(person.studentId);
      pending.add(person.studentId);
    }
  const base = {
    day: board.today,
    roomIds: scope.roomIds ?? null,
    studentIds: scope.studentIds ?? null,
    confirmedIds: [...confirmed],
    forecastIds: [...expected],
    pendingIds: [...pending],
  };
  if (!board.roster)
    return {
      ...base,
      balance: null,
      reason: "Sem semestre anterior iniciado para calcular o balanço.",
    };
  const { initial, current, interim } = board.roster;
  const start = new Set(
    initial.filter((e) => allowed(e.studentId) && local(e.classId)).map((e) => e.studentId),
  );
  const now = new Set(
    current.filter((e) => allowed(e.studentId) && local(e.classId)).map((e) => e.studentId),
  );
  const through = new Set([
    ...start,
    ...now,
    ...interim.filter((e) => allowed(e.studentId) && local(e.classId)).map((e) => e.studentId),
  ]);
  const school = new Set(current.map((e) => e.studentId));
  const exits = new Set(rows.filter((r) => r.exit).map((r) => r.studentId));
  const done = new Set(rows.filter((r) => r.finishing === "done").map((r) => r.studentId));
  const continuing = new Set(next.map((p) => p.studentId));
  let leaving = 0,
    finishing = 0,
    movedOut = 0,
    movedIn = 0,
    fresh = 0;
  for (const id of now)
    if (!expected.has(id)) {
      if (!continuing.has(id) && exits.has(id)) leaving++;
      else if (!continuing.has(id) && done.has(id)) finishing++;
      else movedOut++;
    }
  for (const id of expected)
    if (!now.has(id)) {
      if (school.has(id)) movedIn++;
      else fresh++;
    }
  return {
    ...base,
    reason: null,
    balance: {
      started: start.size,
      left: [...through].filter((id) => !now.has(id)).length,
      joined: [...through].filter((id) => !start.has(id)).length,
      today: now.size,
      leaving,
      finishing,
      movedOut,
      movedIn,
      fresh,
      forecast: expected.size,
      undecided: pending.size,
      confirmed: confirmed.size,
    },
  };
}
