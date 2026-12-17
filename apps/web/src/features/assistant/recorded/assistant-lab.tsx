"use client";

import { useState, type ReactElement } from "react";

import { greetingContext, useHydrated, type HomePerson } from "../../inicio/home/shared";
import { InicioFrame } from "../../inicio/inicio-frame";
import home from "../../inicio/inicio.module.css";
import { AssistantHome } from "../assistant-home";
import { recordedEngine, recordedSubjects } from "./engine";
import { httpEngine } from "../http-engine";

/** The development screen, in the Início's own frame. */
export function AssistantLab({
  person,
  subjects,
}: {
  person: HomePerson;
  subjects: string[];
}): ReactElement {
  const [demo] = useState(() => new URLSearchParams(globalThis.location?.search).has("demo"));
  const [engine] = useState(() => (demo ? recordedEngine() : httpEngine()));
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
          subjects={demo ? recordedSubjects : subjects}
        />
      ) : null}
    </div>
  );
}
