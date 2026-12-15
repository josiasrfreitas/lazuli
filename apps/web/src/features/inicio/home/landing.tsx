"use client";

import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
import { lazy, Suspense, useState, type ReactElement } from "react";
import { trpc } from "~/lib/trpc";

import copyPt from "../../../i18n/pt";
import { HomeArrival } from "../../admin-home/home-arrival";
import { ViewLoading } from "../../catalog-blocks/result-states";
import {
  framesPending,
  HomeBody,
  type Alternative,
  type HomeKit,
} from "../../inicio-alternativas/compositions";
import { InicioFrame, usePendingState } from "../inicio-frame";
import styles from "../inicio.module.css";
import { PersonalizeBar, PersonalizeButton } from "./personalize";
import { offeredPinnable } from "./pinnable";
import { useHomePreferences } from "./preferences-store";
import {
  greetingContext,
  groupEditingFor,
  HomeFrame,
  pinControl,
  suggestionToggle,
  useHydrated,
  type HomePerson,
} from "./shared";

const HOME_COMPOSITION: Alternative = "visao";
const ChatHome = lazy(() =>
  import("../chat-home").then(({ ChatHome: Component }) => ({ default: Component })),
);

function useKit(
  person: HomePerson,
  { chat, editing, onDone }: { chat: boolean; editing: boolean; onDone: () => void },
): HomeKit {
  const pending = usePendingState({ enabled: true, today: person.today });
  const handle = useHomePreferences({
    personId: `${person.personId}:${person.role}`,
    role: person.role,
  });

  const year = Number.parseInt(person.today, 10);
  const kit: HomeKit = {
    role: person.role,
    handle,
    pending,
    editing,
    offered: offeredPinnable(person.role),
    groupEditing: groupEditingFor(handle, { editing, pending }),
    pinContext: {
      period: { semester: handle.preferences.semester, year },
      today: person.today,
    },
    bar: editing ? <PersonalizeBar handle={handle} onDone={onDone} periodsEnabled={!chat} /> : null,
  };
  return kit;
}

type ChatAccess = {
  admitted: boolean;
  settling: boolean;
  failed: boolean;
  status: RouterOutputs["chat"]["status"] | undefined;
  models: RouterOutputs["chat"]["models"];
};

/** Whether this person has the chat, and what it needs to open. */
function useChatAccess(person: HomePerson): ChatAccess {
  const enabled = person.role === "SYSTEM_ADMIN";
  const status = trpc.chat.status.useQuery(undefined, { enabled });
  const models = trpc.chat.models.useQuery(undefined, { enabled });
  trpc.chat.myUsage.useQuery(undefined, { enabled, staleTime: 60_000 });
  const admitted = enabled && status.data?.systemAdmin === true;
  const settling = enabled && status.isPending;
  return {
    admitted,
    settling,
    failed: status.isError,
    status: status.data,
    models: models.data ?? [],
  };
}

/** Conversa or Visão geral: only for who has the chat; everyone else has the one page. */
function ViewSwitch({
  held,
  chat,
  onChange,
}: {
  /** The server has not said yet whether there is a chat: the place is kept, nothing is shown. */
  held: boolean;
  chat: boolean;
  onChange: (overview: boolean) => void;
}): ReactElement {
  return (
    <SegmentedControl
      aria-label={copyPt.home}
      className={held ? "invisible" : undefined}
      size="sm"
      value={chat ? "chat" : "overview"}
      onValueChange={(value) => {
        if (value === "chat" || value === "overview") onChange(value === "overview");
      }}
    >
      <SegmentedControlItem value="chat">
        {copyPt.chatElementsConversationLabel}
      </SegmentedControlItem>
      <SegmentedControlItem value="overview">{copyPt.overview}</SegmentedControlItem>
    </SegmentedControl>
  );
}

export function Landing({
  person,
  arriving,
}: {
  person: HomePerson;
  arriving: boolean;
}): ReactElement {
  const hydrated = useHydrated();
  const access = useChatAccess(person);
  const [overview, setOverview] = useState(false);
  const chat = access.admitted && !overview;
  const [editing, setEditing] = useState(false);
  const kit = useKit(person, { chat, editing, onDone: () => setEditing(false) });
  const actions = (
    <>
      {access.admitted || access.settling ? (
        <ViewSwitch chat={!overview} held={access.settling} onChange={setOverview} />
      ) : null}
      <PersonalizeButton editing={editing} onToggle={() => setEditing((current) => !current)} />
    </>
  );
  const ready = hydrated && !access.settling;
  const loading = (
    <InicioFrame
      context={person.todayLabel}
      actions={actions}
      pendingState={kit.pending}
      pendingEnabled={false}
      today={person.today}
    >
      <ViewLoading />
    </InicioFrame>
  );
  return (
    <>
      <HomeArrival enabled={arriving} ready={ready} />
      <div className={styles.root} data-page-scroll="internal" data-home-content>
        {ready ? (
          <Suspense fallback={loading}>
            <Content
              person={person}
              kit={kit}
              actions={actions}
              failed={access.failed}
              chat={chat ? access.status : undefined}
              models={access.models}
            />
          </Suspense>
        ) : (
          loading
        )}
      </div>
    </>
  );
}

function Content({
  person,
  kit,
  actions,
  failed,
  chat,
  models,
}: {
  person: HomePerson;
  kit: HomeKit;
  actions: ReactElement;
  failed: boolean;
  chat: RouterOutputs["chat"]["status"] | undefined;
  models: RouterOutputs["chat"]["models"];
}): ReactElement {
  const { handle, editing, pending } = kit;
  if (chat)
    return (
      <ChatHome
        name={person.name}
        personId={person.personId}
        role={person.role}
        viewAs="dev"
        configured={chat.configured}
        defaultModelId={chat.defaultModelId}
        models={models}
        hiddenSuggestions={handle.preferences.hiddenSuggestions}
        onToggleSuggestion={suggestionToggle(handle, editing)}
        extras={{ pin: (message) => pinControl(handle, message) }}
        frame={({ newConversation, body }) => (
          <InicioFrame
            context={person.todayLabel}
            actions={
              <>
                {actions}
                {newConversation}
              </>
            }
            editing={kit.groupEditing}
            pendingEnabled={false}
            pendingState={pending}
            preferences={handle.preferences}
            today={person.today}
          >
            {kit.bar}
            {body}
          </InicioFrame>
        )}
      />
    );
  return (
    <HomeFrame
      actions={actions}
      context={greetingContext(person)}
      kit={kit}
      person={person}
      withPending={framesPending(HOME_COMPOSITION)}
    >
      {(openPending) => (
        <>
          {failed ? <p role="alert">{copyPt.inicioChatStatusFailed}</p> : null}
          <HomeBody alternative={HOME_COMPOSITION} kit={kit} onOpenPending={openPending} />
        </>
      )}
    </HomeFrame>
  );
}
