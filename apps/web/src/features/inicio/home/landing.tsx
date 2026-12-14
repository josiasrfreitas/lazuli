"use client";

import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { MessagesSquare, CalendarDays } from "lucide-react";
import type { RouterOutputs } from "@lazuli/api";
import Link from "next/link";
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

function isReady(state: {
  hydrated: boolean;
  checkChat: boolean;
  statusPending: boolean;
  chat: boolean;
  modelsPending: boolean;
}): boolean {
  return (
    state.hydrated &&
    !(state.checkChat && state.statusPending) &&
    !(state.chat && state.modelsPending)
  );
}

function ViewSwitch({
  admitted,
  chat,
  onChange,
}: {
  admitted: boolean;
  chat: boolean;
  onChange: (overview: boolean) => void;
}): ReactElement {
  return (
    <SegmentedControl
      aria-label={copyPt.home}
      size="sm"
      value={chat ? "chat" : "overview"}
      onValueChange={(value) => {
        if (value === "chat" || value === "overview") onChange(value === "overview");
      }}
    >
      {admitted ? (
        <SegmentedControlItem value="chat" title={copyPt.chatElementsConversationLabel}>
          <MessagesSquare className="size-4 sm:hidden" aria-hidden="true" />
          <span className="max-sm:sr-only">{copyPt.chatElementsConversationLabel}</span>
        </SegmentedControlItem>
      ) : null}
      <SegmentedControlItem value="overview">{copyPt.overview}</SegmentedControlItem>
      <SegmentedControlItem
        value="daily"
        nativeButton={false}
        render={<Link prefetch={false} href="/?painel=1" />}
        title={copyPt.inicioDailySummary}
      >
        <CalendarDays className="size-4 sm:hidden" aria-hidden="true" />
        <span className="max-sm:sr-only">{copyPt.inicioDailySummary}</span>
      </SegmentedControlItem>
      <SegmentedControlItem
        value="indicators"
        nativeButton={false}
        render={<Link href="/analytics?modulo=pedagogico&secao=indicadores" />}
      >
        {copyPt.indicators}
      </SegmentedControlItem>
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
  const status = trpc.chat.status.useQuery(undefined, { enabled: person.role === "SYSTEM_ADMIN" });
  const admitted = person.role === "SYSTEM_ADMIN" && status.data?.systemAdmin === true;
  const [overview, setOverview] = useState(false);
  const chat = admitted && !overview;
  const models = trpc.chat.models.useQuery(undefined, { enabled: chat });
  const [editing, setEditing] = useState(false);
  const kit = useKit(person, { chat, editing, onDone: () => setEditing(false) });
  const actions = (
    <>
      <ViewSwitch admitted={admitted} chat={chat} onChange={setOverview} />
      <PersonalizeButton editing={editing} onToggle={() => setEditing((current) => !current)} />
    </>
  );
  const ready = isReady({
    hydrated,
    checkChat: person.role === "SYSTEM_ADMIN",
    statusPending: status.isPending,
    chat,
    modelsPending: models.isPending,
  });
  return (
    <>
      <HomeArrival enabled={arriving} ready={ready} />
      <div className={styles.root} data-page-scroll="internal" data-home-content>
        {ready ? (
          <Content
            person={person}
            kit={kit}
            actions={actions}
            failed={status.isError}
            chat={chat ? status.data : undefined}
            models={models.data ?? []}
          />
        ) : (
          <ViewLoading />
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
      <Suspense fallback={<ViewLoading />}>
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
      </Suspense>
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
