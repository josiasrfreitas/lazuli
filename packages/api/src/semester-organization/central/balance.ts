import { z } from "@lazuli/validators";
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

type Member = { studentId: string; classId: string };
type Roster = { initial: Member[]; current: Member[]; interim: Member[] };
type Proposal = {
  studentId: string;
  roomId: string | null;
  stageId: string | null;
  entry: { state: string } | null;
  confirmation: { at: Date } | null;
  exit: { at: Date } | null;
  finishing: string | null;
  hold: string[];
  gaps: string[];
};
type Population = {
  today: string;
  rooms: { id: string; sourceClassId: string | null }[];
  people: Proposal[];
  unprepared: Member[];
  roster: Roster | null;
};
type Projection = {
  rows: Proposal[];
  next: Proposal[];
  expected: Set<string>;
  confirmed: Set<string>;
  pending: Set<string>;
  includes: (member: Member) => boolean;
};
function project(board: Population, scope: Review): Projection {
  const rooms = scope.roomIds ? new Set(scope.roomIds) : null;
  const students = scope.studentIds ? new Set(scope.studentIds) : null;
  const allowed = (id: string): boolean => !students || students.has(id);
  const inside = (id: string | null): boolean => !rooms || (!!id && rooms.has(id));
  const sources = new Set(
    board.rooms.filter((room) => inside(room.id)).map((room) => room.sourceClassId),
  );
  const local = (id: string): boolean => !rooms || sources.has(id);
  const rows = board.people.filter((proposal) => allowed(proposal.studentId));
  const next = rows.filter((proposal): boolean => !proposal.exit && proposal.finishing !== "done");
  const expected = new Set(
    next.filter((proposal) => inside(proposal.roomId)).map((proposal) => proposal.studentId),
  );
  const confirmed = new Set(
    next
      .filter(
        (proposal) =>
          inside(proposal.roomId) &&
          (proposal.confirmation || (proposal.entry?.state === "ready" && proposal.stageId)),
      )
      .map((proposal) => proposal.studentId),
  );
  const pending = new Set(
    next
      .filter(
        (proposal) =>
          inside(proposal.roomId) &&
          !confirmed.has(proposal.studentId) &&
          (proposal.hold.length > 0 ||
            proposal.finishing ||
            proposal.entry ||
            !proposal.roomId ||
            proposal.gaps.length > 0),
      )
      .map((proposal) => proposal.studentId),
  );
  for (const person of board.unprepared)
    if (allowed(person.studentId) && local(person.classId)) {
      expected.add(person.studentId);
      pending.add(person.studentId);
    }

  return {
    rows,
    next,
    expected,
    confirmed,
    pending,
    includes: (member) => allowed(member.studentId) && local(member.classId),
  };
}
function movements(
  { rows, next, expected }: Projection,
  { now, school }: { now: Set<string>; school: Set<string> },
): Pick<z.infer<typeof totals>, "leaving" | "finishing" | "movedOut" | "movedIn" | "fresh"> {
  const exits = new Set(
    rows.filter((proposal) => proposal.exit).map((proposal) => proposal.studentId),
  );
  const done = new Set(
    rows.filter((proposal) => proposal.finishing === "done").map((proposal) => proposal.studentId),
  );
  const continuing = new Set(next.map((proposal) => proposal.studentId));
  let leaving = 0,
    finishing = 0,
    movedOut = 0,
    movedIn = 0,
    fresh = 0;
  for (const id of now) {
    if (expected.has(id)) continue;
    if (!continuing.has(id) && exits.has(id)) leaving++;
    else if (!continuing.has(id) && done.has(id)) finishing++;
    else movedOut++;
  }
  for (const id of expected) {
    if (now.has(id)) continue;
    if (school.has(id)) movedIn++;
    else fresh++;
  }

  return { leaving, finishing, movedOut, movedIn, fresh };
}
function compare(board: Roster, projection: Projection): z.infer<typeof totals> {
  const { expected, confirmed, pending, includes } = projection;
  const { initial, current, interim } = board;
  const start = new Set(
    initial.filter((member) => includes(member)).map((member) => member.studentId),
  );
  const now = new Set(
    current.filter((member) => includes(member)).map((member) => member.studentId),
  );
  const through = new Set([
    ...start,
    ...now,
    ...interim.filter((member) => includes(member)).map((member) => member.studentId),
  ]);
  const school = new Set(current.map((member) => member.studentId));
  return {
    started: start.size,
    left: [...through].filter((id) => !now.has(id)).length,
    joined: [...through].filter((id) => !start.has(id)).length,
    today: now.size,
    ...movements(projection, { now, school }),
    forecast: expected.size,
    undecided: pending.size,
    confirmed: confirmed.size,
  };
}
export function balanceOf(board: Population, scope: Review): z.infer<typeof snapshot> {
  const projection = project(board, scope);
  const { confirmed, expected, pending } = projection;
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
  return { ...base, reason: null, balance: compare(board.roster, projection) };
}
