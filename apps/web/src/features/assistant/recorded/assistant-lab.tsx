"use client";

import { useState, type ReactElement } from "react";

import { greetingContext, useHydrated, type HomePerson } from "../../inicio/home/shared";
import { InicioFrame } from "../../inicio/inicio-frame";
import home from "../../inicio/inicio.module.css";
import { AssistantHome } from "../assistant-home";
import { recordedEngine } from "./engine";

/** The screen over the recorded engine, in the Início's own frame. */
export function AssistantLab({ person }: { person: HomePerson }): ReactElement {
  const [engine] = useState(() => recordedEngine());
  const hydrated = useHydrated();
  return (
    <div className={home.root} data-page-scroll="internal">
      {hydrated ? (
        <AssistantHome
          engine={engine}
          frame={({ newConversation, body }) => (
            <InicioFrame
              actions={newConversation}
              context={greetingContext(person)}
              pendingEnabled={false}
              today={person.today}
              withPending={false}
            >
              {body}
            </InicioFrame>
          )}
          name={person.name}
        />
      ) : null}
    </div>
  );
}
