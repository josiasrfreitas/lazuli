"use client";

import { Button } from "@lazuli/ui/components/button";
import { TooltipProvider } from "@lazuli/ui/components/tooltip";
import { SlidersHorizontal } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useSyncExternalStore, type ReactElement } from "react";

import { AlternativeA } from "./alt-a/alt-a";
import { AlternativeB } from "./alt-b/alt-b";
import { AlternativeC } from "./alt-c/alt-c";
import { ControlBar } from "./control-bar";
import { refusalProfile } from "./fixtures/chat";
import { MenuPreview } from "./menu-preview";
import { readState, stateQuery, type WorkshopState } from "./model";
import type { AltProps } from "./shell-parts";
import styles from "./workshop.module.css";

/*
 * The Início and Analytics workshop (issue #365): three structurally different alternatives over the
 * same scenarios, switched from the Dev control bar. Fictional data, no model calls, no API.
 */

function subscribeToNothing(): () => void {
  return () => {};
}

/** True in the browser after hydration: motion and reduced-motion checks exist only there. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
}

function alternativeView(id: WorkshopState["alternative"]): typeof AlternativeA {
  if (id === "a") return AlternativeA;
  return id === "b" ? AlternativeB : AlternativeC;
}

function Stage(props: AltProps): ReactElement {
  if (props.state.surface === "menu") return <MenuPreview alternative={props.state.alternative} />;
  const Alternative = alternativeView(props.state.alternative);
  // Administração and Dev see everything: the refusal scenario shows the whole page as Coordenação.
  const refusal = props.state.surface === "chat" && props.state.chat === "recusa";
  const profile = refusal ? refusalProfile(props.state.profile) : props.state.profile;
  return <Alternative set={props.set} state={{ ...props.state, profile }} />;
}

export function InicioWorkshop(): ReactElement {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const hydrated = useHydrated();
  const [replay, setReplay] = useState(0);
  const state = readState(new URLSearchParams(params.toString()));
  const set = (next: Partial<WorkshopState>): void => {
    router.replace(`${pathname}${stateQuery({ ...state, ...next })}`, { scroll: false });
  };
  // A new alternative, screen, scenario or profile replays its entrance from the start.
  const stageKey = [state.alternative, state.surface, state.chat, state.profile, replay].join("-");
  return (
    <TooltipProvider>
      <div className={styles.root} data-page-scroll="internal">
        {state.bar ? (
          <ControlBar
            onChange={set}
            onReplay={() => setReplay((count) => count + 1)}
            state={state}
          />
        ) : (
          <div />
        )}
        <div className={styles.stage}>
          {hydrated ? <Stage key={stageKey} set={set} state={state} /> : null}
        </div>
        {state.bar ? null : (
          <div className={styles.reopen}>
            <Button
              aria-label="Mostrar controles da oficina"
              onClick={() => set({ bar: true })}
              size="icon-sm"
              variant="secondary"
            >
              <SlidersHorizontal aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
