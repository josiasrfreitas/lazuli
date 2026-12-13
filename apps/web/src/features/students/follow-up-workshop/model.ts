import copyPt from "../../../i18n/pt";
const WORKSHOP_AUTHOR = copyPt.nowYou;
export type RecordStatus = "OPEN" | "IN_PROGRESS" | "CONCLUDED";
export type Entry = { title: string; body: string; date: string };
export type Case = {
  id: string;
  title: string;
  objective: string;
  nextStep: string;
  teacher: string;
  due: string;
  status: RecordStatus;
  occurrenceIds: string[];
  history: Entry[];
};
export type Occurrence = {
  id: string;
  title: string;
  body: string;
  response: string;
  lesson: string;
  category: string;
  notes: Entry[];
};
export type WorkshopState = { cases: Case[]; occurrences: Occurrence[] };
export type ActionKind =
  | "occurrence"
  | "create"
  | "note"
  | "start"
  | "conclude"
  | "reopen"
  | "assign"
  | "link"
  | "complement";
export type Draft = {
  title: string;
  body: string;
  nextStep: string;
  teacher: string;
  due: string;
  occurrenceIds: string[];
  lesson: string;
  category: string;
  response: string;
};
export const ACTION_LABELS: Record<ActionKind, string> = {
  occurrence: copyPt.logIncident,
  create: copyPt.openIntervention,
  note: copyPt.registerEvolution,
  start: copyPt.startActing,
  conclude: copyPt.concludeIntervention,
  reopen: copyPt.reopenIntervention,
  assign: copyPt.changeResponsible,
  link: copyPt.linkIncidents,
  complement: copyPt.complementaryAccount,
};
export const STATUS_LABELS: Record<RecordStatus, string> = {
  OPEN: copyPt.starting,
  IN_PROGRESS: copyPt.inProgress,
  CONCLUDED: copyPt.completedFeminine,
};
const INITIAL_STATE: WorkshopState = {
  cases: [
    {
      id: "writing",
      title: copyPt.gainingAutonomyInWriting,
      teacher: copyPt.beatrizAlbuquerque,
      objective: copyPt.organizeSmallPhrasesMoreSafelyWithoutDependingModelFrame,
      nextStep: copyPt.resumeTextKeywordSupportCompareFirstVersion,
      due: "15/10/2026",
      status: "IN_PROGRESS",
      occurrenceIds: ["writing-lesson"],
      history: [
        {
          title: copyPt.firstReturn,
          date: "12 out · Beatriz Albuquerque",
          body: copyPt.heWasAbleWriteThreePhrasesHeDeliversThem,
        },
        {
          title: copyPt.actionInitiated,
          date: "08 out · Beatriz Albuquerque",
          body: copyPt.weAgreedTenMinutesWritingOrientedEndLesson,
        },
      ],
    },
    {
      id: "participation",
      title: copyPt.participateInTheActivitiesInPairs,
      teacher: copyPt.beatrizAlbuquerque,
      objective: copyPt.helpStudentParticipateSafelyDoubleConversations,
      nextStep: copyPt.observeParticipationInTheNextOralActivity,
      due: "09/10/2026",
      status: "OPEN",
      occurrenceIds: [],
      history: [],
    },
    {
      id: "adaptation",
      title: copyPt.adaptationToTheNewClass,
      teacher: "Rafael Lima",
      objective: copyPt.welcomeStudentTransitionNewGroup,
      nextStep: "",
      due: "25/09/2026",
      status: "CONCLUDED",
      occurrenceIds: [],
      history: [
        {
          title: copyPt.interventionCompleted,
          date: "25 set · Rafael Lima",
          body: copyPt.studentIntegratedIntoGroupParticipatesActivitiesWithoutAdditionalSupport,
        },
      ],
    },
  ],
  occurrences: [
    {
      id: "writing-lesson",
      title: copyPt.difficultyStartingText,
      lesson: "07/10/2026 · Connect 1",
      category: "Aprendizagem",
      body: copyPt.inWritingActivityHeWaitedModelOrganizeFirstSentences,
      response: copyPt.iRetookInstructionsExampleIProposedStartingKeywords,
      notes: [],
    },
    {
      id: "oral-lesson",
      title: copyPt.lowParticipationInTheConversation,
      lesson: "12/10/2026 · Connect 1",
      category: "Participação",
      body: copyPt.hePreferredObservePairDuringOralHeKnewVocabulary,
      response: copyPt.iInvitedStudentRehearseAnswerMeSpokeHerColleague,
      notes: [],
    },
  ],
};
export function initialWorkshopState(): WorkshopState {
  return structuredClone(INITIAL_STATE);
}
export type WorkshopAction = { kind: ActionKind; id: string; draft: Draft; newId: string };
function createCase({ draft, newId, kind }: WorkshopAction): Case {
  return {
    id: newId,
    title: draft.title,
    objective: draft.body,
    nextStep: draft.nextStep,
    teacher: draft.teacher,
    due: draft.due,
    status: "OPEN",
    occurrenceIds: draft.occurrenceIds,
    history: [{ title: ACTION_LABELS[kind], body: draft.body, date: WORKSHOP_AUTHOR }],
  };
}
function updateCase(row: Case, { kind, id, draft }: WorkshopAction): Case {
  if (row.id !== id) return row;
  let status = row.status;
  if (kind === "conclude") status = "CONCLUDED";
  if (kind === "start") status = "IN_PROGRESS";
  if (kind === "reopen") status = "OPEN";
  return {
    ...row,
    status,
    history: [
      { title: ACTION_LABELS[kind], body: draft.body, date: WORKSHOP_AUTHOR },
      ...row.history,
    ],
    ...(kind === "assign" ? { teacher: draft.teacher } : {}),
    ...(kind === "link" ? { occurrenceIds: draft.occurrenceIds } : {}),
    ...(["note", "start", "reopen"].includes(kind)
      ? { nextStep: draft.nextStep, due: draft.due }
      : {}),
  };
}
export function isOverdue(row: Case): boolean {
  return (
    row.status !== "CONCLUDED" &&
    Boolean(row.due) &&
    row.due.split("/").toReversed().join("-") < "2026-10-13"
  );
}
export function applyWorkshopAction(state: WorkshopState, action: WorkshopAction): WorkshopState {
  const { kind, id, draft, newId } = action;
  if (kind === "occurrence")
    return {
      ...state,
      occurrences: [
        {
          id: newId,
          title: draft.title,
          body: draft.body,
          lesson: draft.lesson,
          category: draft.category,
          response: draft.response,
          notes: [],
        },
        ...state.occurrences,
      ],
    };
  if (kind === "create") return { ...state, cases: [createCase(action), ...state.cases] };
  if (kind === "complement")
    return {
      ...state,
      occurrences: state.occurrences.map((row) =>
        row.id === id
          ? {
              ...row,
              notes: [
                { title: ACTION_LABELS[kind], body: draft.body, date: WORKSHOP_AUTHOR },
                ...row.notes,
              ],
            }
          : row,
      ),
    };
  return { ...state, cases: state.cases.map((row) => updateCase(row, action)) };
}
