"use client";
import { useState } from "react";
import type { ContinuityKind } from "@lazuli/domain";
import copyPt from "../../i18n/pt";
import {
  contractSituation,
  initialAnswer,
  NO_CLASS,
  offeredClasses,
  returningStatus,
  sameClass,
  scheduledMove,
  type ClassAnswer,
  type Continuity,
  type ContractSituation,
  type NextClass,
  type OfferedClasses,
  type Study,
} from "./continuity-model";

export type ClassChoice = {
  study: Study | undefined;
  /** Where someone without a class under way starts; it was decided elsewhere. */
  entry: Continuity["entry"];
  kind: ContinuityKind;
  offered: OfferedClasses;
  room: NextClass | null;
  date: string;
  /** The day the next class starts, or today while there is none. */
  from: string;
  errors: { room?: string; date?: string };
  situation: ContractSituation | null;
  /** Whether the contract is agreed on again now, or the first one is made. */
  renewing: boolean;
  /** The situation the student leaves behind by entering the class. */
  returnsFrom: string | null;
  chooseStudy: (progressId: string) => void;
  chooseKind: (kind: ContinuityKind) => void;
  chooseRoom: (key: string) => void;
  changeDate: (date: string) => void;
  setRenewing: (renewing: boolean) => void;
  chooseContract: (id: string) => void;
  refuse: () => boolean;
};

type Start = {
  progressId?: string | undefined;
  contractId?: string | undefined;
  kind?: ContinuityKind | undefined;
};

const firstDay = (data: Continuity, key: string): string =>
  data.classes.find((room) => room.key === key)?.opensOn ?? data.today;

function dateError(choice: Pick<ClassChoice, "room" | "date">, today: string): string | undefined {
  const { room, date } = choice;
  if (!room) return undefined;
  if (!date) return copyPt.continuityDateMissing;
  if (date < room.opensOn || date < today) return copyPt.continuityDateEarly;
  return date > room.semesterEnd ? copyPt.continuityDateLate : undefined;
}

const firstCoveredDay = (
  { entry, today }: Continuity,
  { room, date }: Pick<ClassChoice, "room" | "date">,
): string => (room && date ? date : (entry?.startsOn ?? today));

/** What the contracts cover from the day the class, chosen here or already recorded, starts. */
function coverage(
  data: Continuity,
  {
    study,
    room,
    date,
    contractId,
  }: Pick<ClassChoice, "study" | "room" | "date"> & { contractId: string | undefined },
): Pick<ClassChoice, "from" | "situation"> {
  const { entry, today, finance } = data;
  const recorded = scheduledMove(study);
  const from = recorded?.effectiveDate ?? firstCoveredDay(data, { room, date });
  if (!finance) return { from, situation: null };
  const nextRoom = recorded
    ? data.classes.find((item) => item.classId === recorded.classKey)
    : room;
  const situation = contractSituation(finance.contracts, {
    today,
    from,
    through: nextRoom?.semesterEnd ?? entry?.semesterEnd ?? null,
    preferredId: contractId,
  });
  return { from, situation };
}

function answerErrors(
  {
    study,
    room,
    date,
    situation,
    renewing,
  }: Pick<ClassChoice, "study" | "room" | "date" | "situation" | "renewing">,
  today: string,
): ClassChoice["errors"] {
  if (!room)
    return renewing || situation?.materialId ? {} : { room: copyPt.continuityNothingChosen };
  const wrongDate = study && !sameClass(study, room) ? dateError({ room, date }, today) : undefined;
  return wrongDate ? { date: wrongDate } : {};
}

export function useClassChoice(data: Continuity, start: Start): ClassChoice {
  const [progressId, setProgressId] = useState(start.progressId);
  const study = data.studies.find((row) => row.progressId === progressId) ?? data.studies[0];
  const [answer, setAnswer] = useState<ClassAnswer>(() =>
    // A class nobody agreed on is not suggested to who came to change it.
    start.kind ? { kind: start.kind, key: NO_CLASS } : initialAnswer(study, data.classes),
  );
  const [date, setDate] = useState(() => firstDay(data, answer.key));
  const [errors, setErrors] = useState<ClassChoice["errors"]>({});
  const [contractId, setContractId] = useState(start.contractId);
  // Only another class is not another contract, unless it is asked for.
  const [renewal, setRenewing] = useState<boolean | null>(start.kind === "TRANSFER" ? false : null);

  const offered = offeredClasses(study, { kind: answer.kind, classes: data.classes });
  const room = scheduledMove(study)
    ? null
    : (offered.classes.find((item) => item.key === answer.key) ?? null);
  const { from, situation } = coverage(data, { study, room, date, contractId });
  const renewing = Boolean(situation?.renewable && (renewal ?? situation.status !== "COVERED"));
  const apply = (next: ClassAnswer): void => {
    setAnswer(next);
    setDate(firstDay(data, next.key));
    setErrors({});
  };
  return {
    study,
    entry: data.entry,
    kind: answer.kind,
    offered,
    room,
    date,
    from,
    errors,
    situation,
    renewing,
    returnsFrom: returningStatus(data.student, { study, room }),
    chooseStudy: (id) => {
      setProgressId(id);
      apply(
        initialAnswer(
          data.studies.find((row) => row.progressId === id),
          data.classes,
        ),
      );
    },
    chooseKind: (kind) => {
      const { suggested } = offeredClasses(study, { kind, classes: data.classes });
      apply({ kind, key: suggested?.key ?? NO_CLASS });
    },
    chooseRoom: (key) => apply({ ...answer, key }),
    changeDate: (value) => {
      setDate(value);
      setErrors({});
    },
    setRenewing,
    chooseContract: setContractId,
    refuse: () => {
      const next = answerErrors({ study, room, date, situation, renewing }, data.today);
      setErrors(next);
      return Object.keys(next).length > 0;
    },
  };
}
