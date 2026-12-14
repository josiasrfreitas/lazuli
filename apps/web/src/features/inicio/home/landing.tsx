"use client";

import { Button } from "@lazuli/ui/components/button";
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
import { offeredPinnable, useListing } from "./pinnable";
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
  const pending = usePendingState({ enabled: true, today: person.today });
  const handle = useHomePreferences({
    personId: `${person.personId}:${person.role}`,
    role: person.role,
  });
  const [editing, setEditing] = useState(false);
  const listing = useListing();
  const year = Number.parseInt(person.today, 10);
  const kit: HomeKit = {
    role: person.role,
    handle,
    pending,
    editing,
    offered: listing ? offeredPinnable(listing) : [],
    groupEditing: groupEditingFor(handle, { editing, pending }),
    pinContext: {
      period: { semester: handle.preferences.semester, year },
      today: person.today,
      currentYear: year,
    },
    bar: editing ? (
      <PersonalizeBar handle={handle} onDone={() => setEditing(false)} periodsEnabled={!chat} />
    ) : null,
  };
  const actions = (
    <>
      {admitted ? (
        <Button size="sm" variant="ghost" onClick={() => setOverview((current) => !current)}>
          {chat ? copyPt.overview : copyPt.chatElementsConversationLabel}
        </Button>
      ) : null}
      <Link prefetch={false} className="text-caption hover:underline" href="/?painel=1">
        {copyPt.indicators}
      </Link>
      <PersonalizeButton editing={editing} onToggle={() => setEditing((current) => !current)} />
    </>
  );
  const ready =
    hydrated &&
    !(person.role === "SYSTEM_ADMIN" && status.isPending) &&
    !(chat && models.isPending);
  return (
    <>
      <HomeArrival enabled={arriving} ready={ready} />
      <div className={styles.root} data-page-scroll="internal" data-home-content>
        {!ready ? (
          <ViewLoading />
        ) : chat && status.data ? (
          <Suspense fallback={<ViewLoading />}>
            <ChatHome
              name={person.name}
              personId={person.personId}
              role={person.role}
              viewAs="dev"
              configured={status.data.configured}
              defaultModelId={status.data.defaultModelId}
              models={models.data ?? []}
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
        ) : (
          <HomeFrame
            actions={actions}
            context={greetingContext(person)}
            kit={kit}
            person={person}
            withPending={framesPending(HOME_COMPOSITION)}
          >
            {(openPending) => (
              <>
                {status.isError ? <p role="alert">{copyPt.inicioChatStatusFailed}</p> : null}
                <HomeBody alternative={HOME_COMPOSITION} kit={kit} onOpenPending={openPending} />
              </>
            )}
          </HomeFrame>
        )}
      </div>
    </>
  );
}
