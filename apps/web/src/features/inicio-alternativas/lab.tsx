"use client";

import copyPt from "../../i18n/pt";
import type { ChatModelId, ChatUIMessage } from "@lazuli/api";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  lazy,
  Suspense,
  useMemo,
  useState,
  type Dispatch,
  type ReactElement,
  type ReactNode,
  type SetStateAction,
} from "react";

import { trpc } from "~/lib/trpc";

import { ViewLoading } from "../catalog-blocks/result-states";
import type { Results } from "../catalog-blocks/spec";
import { writeSession } from "../chat-elements/session-store";
import { answerParts } from "../inicio/answer/answer-card";
import { PersonalizeBar, PersonalizeButton } from "../inicio/home/personalize";
import type { PinContext } from "../inicio/home/pinned-card";
import { listingFor, offeredPinnable, useListing } from "../inicio/home/pinnable";
import { type Pin } from "../inicio/home/preferences";
import { useHomePreferences } from "../inicio/home/preferences-store";
import { InicioFrame, usePendingState } from "../inicio/inicio-frame";
import type { PendingState } from "../inicio/pending-panel";
import { ChatCompanion, framesPending, HomeBody, type HomeKit } from "./compositions";
import { LabControls } from "./lab-controls";
import { labPersonKey, labStore } from "./lab-preferences";
import {
  decided,
  labQuery,
  PROFILE_ROLE,
  PROFILE_VIEW_AS,
  readLabState,
  type LabState,
} from "./lab-state";
import { scenarioPending } from "./scenario-pending";
import {
  denseAnswerResults,
  denseConversation,
  scenarioViewResults,
  sparseConversation,
} from "./scenario-results";
import {
  groupEditingFor,
  greetingContext,
  HomeFrame,
  suggestionToggle,
  pinControl,
  useHydrated,
  type HomePerson as LabPerson,
} from "../inicio/home/shared";
import styles from "./alternativas.module.css";

const ChatHome = lazy(() =>
  import("../inicio/chat-home").then(({ ChatHome: Component }) => ({ default: Component })),
);

/*
 * The laboratory of the Início's alternatives (issue #365): the real page's building blocks with a
 * switch for the composition, the profile, chat and the scenario. Profiles are previews of a
 * SYSTEM_ADMIN: the views offered follow the previewed role's capabilities (`listingFor`), so a
 * view the role could not read is never requested; Pendências of a narrower profile cannot be
 * narrowed by the server, so the laboratory shows scenario Pendências for it, labelled as such.
 */

function conversationFor(state: LabState, real: ChatUIMessage[]): ChatUIMessage[] {
  if (!state.conversation) return [];
  if (state.scenario === "dense") return denseConversation();
  if (state.scenario === "sparse") return sparseConversation();
  return real;
}

/** Results of answers pinned from a scenario conversation, which have no real read to run again. */
function answerResults(messages: readonly ChatUIMessage[]): Map<string, Results> {
  const map = new Map<string, Results>();
  for (const message of messages) {
    const parts = answerParts(message);
    if (parts) map.set(`answer:${message.id}`, parts.results);
  }
  return map;
}

export function InicioAlternativesLab({
  person,
  realMessages,
}: {
  person: LabPerson;
  realMessages: ChatUIMessage[];
}): ReactElement {
  const hydrated = useHydrated();
  const params = useSearchParams();
  if (!hydrated) return <ViewLoading />;
  const state = readLabState(new URLSearchParams(params.toString()));
  return (
    <LabContent
      key={`${state.profile}-${state.scenario}-${state.chat}-${state.conversation}-${state.alternative}`}
      person={person}
      realMessages={realMessages}
      state={state}
    />
  );
}

const YEAR_DIGITS = 4;

/** How a pinned card finds its results in a scenario: dense views are synthetic, answers local. */
function scenarioPins(
  scenario: LabState["scenario"],
  pinnedAnswers: Map<string, Results>,
): PinContext["scenario"] {
  if (scenario === "dense")
    return (pin: Pin) =>
      pin.kind === "view"
        ? scenarioViewResults(pin.view)
        : (pinnedAnswers.get(pin.id) ?? denseAnswerResults());
  return (pin: Pin) => (pin.kind === "answer" ? pinnedAnswers.get(pin.id) : undefined);
}

type LabSetup = { person: LabPerson; realMessages: ChatUIMessage[]; state: LabState };

function useLabKit({ person, realMessages, state }: LabSetup): {
  kit: HomeKit;
  messages: ChatUIMessage[];
  editing: boolean;
  setEditing: Dispatch<SetStateAction<boolean>>;
  own: boolean;
} {
  const role = PROFILE_ROLE[state.profile];
  // The server narrows Pendências to the signed-in person only: they are real when the profile shown
  // is the person's own (an administrator seen as Administração has the same capabilities).
  const own =
    role === person.role || (state.profile === "administracao" && person.role === "SYSTEM_ADMIN");
  const exact = own && state.scenario === "normal";
  const handle = useHomePreferences({
    personId: labPersonKey(person.personId, role),
    role,
    store: labStore(state.scenario, role),
  });
  const [editing, setEditing] = useState(false);
  const listing = useListing();
  const offered = useMemo(
    () => (listing ? offeredPinnable(listingFor(listing, role)) : []),
    [listing, role],
  );
  const served = usePendingState({ enabled: exact, today: person.today });
  const pending: PendingState = exact ? served : scenarioPending(state.scenario, role);
  const messages = useMemo(() => conversationFor(state, realMessages), [state, realMessages]);
  const pinnedAnswers = useMemo(() => answerResults(messages), [messages]);
  const year = Number(person.today.slice(0, YEAR_DIGITS));
  const kit: HomeKit = {
    role,
    handle,
    offered,
    pinContext: {
      period: { semester: handle.preferences.semester, year },
      today: person.today,
      currentYear: year,
      scenario: scenarioPins(state.scenario, pinnedAnswers),
    },
    pending,
    editing,
    groupEditing: groupEditingFor(handle, { editing, pending }),
    bar: editing ? (
      <PersonalizeBar handle={handle} onDone={() => setEditing(false)} periodsEnabled />
    ) : null,
  };
  return { kit, messages, editing, setEditing, own };
}

function LabContent({ person, realMessages, state }: LabSetup): ReactElement {
  const router = useRouter();
  const pathname = usePathname();
  const set = (next: Partial<LabState>): void =>
    router.replace(`${pathname}${labQuery({ ...state, ...next })}`, { scroll: false });
  const { kit, messages, editing, setEditing, own } = useLabKit({ person, realMessages, state });
  const personalize = (
    <PersonalizeButton editing={editing} onToggle={() => setEditing((current) => !current)} />
  );
  const controls = state.bar ? <LabControls onChange={set} ownPending={own} state={state} /> : null;

  if (state.chat)
    return (
      <div className={styles.lab} data-page-scroll="internal">
        {controls}
        <LabChat
          companion={
            decided(state) || state.conversation ? null : (
              <ChatCompanion alternative={state.alternative} kit={kit} />
            )
          }
          editing={editing}
          kit={kit}
          messages={messages}
          pendingOpen={!decided(state) && state.alternative === "mesa"}
          person={person}
          personalize={personalize}
          state={state}
        />
      </div>
    );

  return (
    <div className={styles.lab} data-page-scroll="internal">
      {controls}
      <HomeFrame
        actions={personalize}
        context={greetingContext(person)}
        kit={kit}
        person={person}
        withPending={framesPending(state.alternative)}
      >
        {(openPending) => (
          <HomeBody alternative={state.alternative} kit={kit} onOpenPending={openPending} />
        )}
      </HomeFrame>
    </div>
  );
}

type LabChatProps = {
  person: LabPerson;
  state: LabState;
  kit: HomeKit;
  messages: ChatUIMessage[];
  companion: ReactNode;
  pendingOpen: boolean;
  personalize: ReactNode;
  editing: boolean;
};

function LabChatFrame({
  props,
  newConversation,
  body,
}: {
  props: LabChatProps;
  newConversation: ReactNode;
  body: ReactNode;
}): ReactElement {
  const { person, kit, pendingOpen, personalize, editing } = props;
  return (
    <InicioFrame
      actions={
        <>
          {personalize}
          {newConversation}
        </>
      }
      context={person.todayLabel}
      editing={kit.groupEditing}
      pendingEnabled={false}
      pendingOpen={pendingOpen}
      pendingState={kit.pending}
      preferences={kit.handle.preferences}
      today={person.today}
    >
      {editing ? <div className="px-6 pb-2">{kit.bar}</div> : null}
      {body}
    </InicioFrame>
  );
}

/** The chat waits for its status, and for the models when a provider is configured. */
function chatLoading(
  status: { isPending: boolean; data?: { configured: boolean } | undefined },
  models: { isPending: boolean },
): boolean {
  return status.isPending || Boolean(status.data?.configured && models.isPending);
}

function defaultModel(data: { defaultModelId: ChatModelId } | undefined): ChatModelId {
  return data?.defaultModelId ?? "gpt-6-luna";
}

function LabChat(props: LabChatProps): ReactElement {
  const { person, state, kit, messages, companion, editing } = props;
  const status = trpc.chat.status.useQuery();
  const models = trpc.chat.models.useQuery();
  const viewAs = PROFILE_VIEW_AS[state.profile];
  // The tab session starts on the previewed profile and empty, so the chat asks as that profile;
  // the answers are handed to the chat once it mounts (the session keeps no rows, only a note to
  // ask again, so it cannot carry them).
  const [seeded] = useState(() => {
    writeSession(person.personId, { viewAs, messages: [] });
    return true;
  });
  if (!seeded || chatLoading(status, models)) return <ViewLoading />;
  const { handle } = kit;
  const scenarioExport = (message: ChatUIMessage): ReactNode =>
    state.scenario === "normal" ? undefined : <ScenarioExport message={message} />;
  return (
    <Suspense fallback={<ViewLoading />}>
      <ChatHome
        companion={companion}
        configured={status.data?.configured ?? false}
        defaultModelId={defaultModel(status.data)}
        extras={{ pin: (message) => pinControl(handle, message), exportSlot: scenarioExport }}
        frame={({ newConversation, body }) => (
          <LabChatFrame body={body} newConversation={newConversation} props={props} />
        )}
        hiddenSuggestions={handle.preferences.hiddenSuggestions}
        models={models.data ?? []}
        name={person.name}
        onToggleSuggestion={suggestionToggle(handle, editing)}
        personId={person.personId}
        role={person.role}
        seedMessages={messages}
        viewAs={viewAs}
      />
    </Suspense>
  );
}

/** Scenario answers have no real read: the spreadsheet action is shown, labelled, and inert. */
function ScenarioExport({ message }: { message: ChatUIMessage }): ReactElement | null {
  const parts = answerParts(message);
  const ok = parts?.reads.some((read) => read.data.result?.status === "ok");
  if (!ok) return null;
  return (
    <span className="text-caption text-muted-foreground" title={copyPt.inicioScenarioExport}>
      {copyPt.inicioScenarioExportShort}
    </span>
  );
}
