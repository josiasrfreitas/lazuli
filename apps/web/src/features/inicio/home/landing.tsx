"use client";

import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import type { ChatModelId, RouterOutputs } from "@lazuli/api";
import { lazy, useState, type ReactNode, type ReactElement } from "react";
import { trpc } from "~/lib/trpc";

import copyPt from "../../../i18n/pt";
import { HomeArrival } from "../../admin-home/home-arrival";
import type { HomeKit } from "../../inicio-alternativas/compositions";
import { InicioFrame, usePendingState } from "../inicio-frame";
import styles from "../inicio.module.css";
import { Overview } from "./overview";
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

/** Stands in until the server names the default; nothing can be asked before that. */
const UNKNOWN_MODEL: ChatModelId = "gpt-6-luna";
const LapisHome = lazy(() => import("../../assistant/lapis-home"));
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
  /** Absent until everything beside the composer can be drawn at once. */
  models: RouterOutputs["chat"]["models"] | undefined;
};

/** Whether this person has the chat, and what it needs to open. */
function useChatAccess(enabled: boolean): ChatAccess {
  const status = trpc.chat.status.useQuery(undefined, { enabled });
  const models = trpc.chat.models.useQuery(undefined, { enabled });
  const usage = trpc.chat.myUsage.useQuery(undefined, { enabled, staleTime: 60_000 });
  const admitted = enabled && status.data?.mayUse === true;
  const settling = enabled && status.isPending;
  return {
    admitted,
    settling,
    failed: status.isError,
    status: status.data,
    models: models.isPending || usage.isPending ? undefined : (models.data ?? []),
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
  person: HomePerson & { mayUseChat: boolean; lapis?: boolean; subjects: string[] };
  arriving: boolean;
}): ReactElement {
  const hydrated = useHydrated();
  const access = useChatAccess(person.mayUseChat);
  const [overview, setOverview] = useState(false);
  // The conversation opens before the server answers; only what depends on it waits.
  const chat = (access.admitted || access.settling) && !overview;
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
  return (
    <>
      <HomeArrival enabled={arriving} ready={hydrated} />
      <div className={styles.root} data-page-scroll="internal" data-home-content>
        {/* Drawn at once, each block and the conversation on their own. No Suspense here: the
            conversation's code arrives with the page, so nothing stands in for it and then blinks. */}
        <Content person={person} kit={kit} actions={actions} access={access} chat={chat} />
      </div>
    </>
  );
}

/** The Início around a conversation, the same for either chat. */
function chatFrame({
  person,
  kit,
  actions,
}: {
  person: HomePerson;
  kit: HomeKit;
  actions: ReactElement;
}): (input: { newConversation: ReactNode; body: ReactNode }) => ReactElement {
  return ({ newConversation, body }) => (
    <InicioFrame
      context={greetingContext(person)}
      actions={
        <>
          {newConversation}
          {actions}
        </>
      }
      editing={kit.groupEditing}
      pendingEnabled={false}
      pendingState={kit.pending}
      preferences={kit.handle.preferences}
      today={person.today}
    >
      {kit.bar}
      {body}
    </InicioFrame>
  );
}

function Content({
  person,
  kit,
  actions,
  access,
  chat,
}: {
  person: HomePerson & { lapis?: boolean; subjects: string[] };
  kit: HomeKit;
  actions: ReactElement;
  access: ChatAccess;
  chat: boolean;
}): ReactElement {
  const { handle, editing } = kit;
  const frame = chatFrame({ person, kit, actions });
  // Known before the server says how the chat stands, so the other one never shows first.
  if (chat && person.lapis)
    return (
      <LapisHome
        configured={access.status?.configured ?? false}
        frame={frame}
        key={`${person.personId}:${person.role}`}
        name={person.name}
        subjects={person.subjects}
        waiting={access.settling}
      />
    );
  if (chat)
    return (
      <ChatHome
        name={person.name}
        personId={`${person.personId}:${person.role}`}
        role={person.role}
        viewAs="dev"
        waiting={access.settling}
        configured={access.status?.configured ?? false}
        defaultModelId={access.status?.defaultModelId ?? UNKNOWN_MODEL}
        models={access.models}
        hiddenSuggestions={handle.preferences.hiddenSuggestions}
        onToggleSuggestion={suggestionToggle(handle, editing)}
        extras={{ pin: (message) => pinControl(handle, message) }}
        frame={frame}
      />
    );
  return (
    <HomeFrame
      actions={actions}
      context={greetingContext(person)}
      kit={kit}
      person={person}
      withPending
    >
      {() => (
        <>
          {access.failed ? <p role="alert">{copyPt.inicioChatStatusFailed}</p> : null}
          <Overview kit={kit} />
        </>
      )}
    </HomeFrame>
  );
}
