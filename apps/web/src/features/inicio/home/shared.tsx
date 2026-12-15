"use client";

import type { ChatUIMessage } from "@lazuli/api";
import type { StaffRole } from "@lazuli/auth/roles";
import { useState, useSyncExternalStore, type ReactElement, type ReactNode } from "react";

import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import type { HomeKit } from "../../inicio-alternativas/compositions";
import { answerParts, pinnedReads, type PinControl } from "../answer/answer-card";
import { InicioFrame } from "../inicio-frame";
import { arrangeGroups, type GroupEditing } from "../pending-groups";
import type { PendingState } from "../pending-panel";
import {
  addPin,
  hasPin,
  MAX_PINS,
  moveGroup,
  removePin,
  toggleCollapsed,
  toggleSuggestion,
  type PinnedRead,
} from "./preferences";

export type HomePerson = {
  mayUseChat: boolean;
  personId: string;
  name: string;
  role: StaffRole;
  today: string;
  todayLabel: string;
};

function subscribeToNothing(): () => void {
  return () => {};
}

export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
}

export function groupEditingFor(
  handle: HomeKit["handle"],
  { editing, pending }: { editing: boolean; pending: PendingState },
): GroupEditing | null {
  if (!editing || pending.status !== "ready") return null;
  return {
    onMove: (id, delta) =>
      handle.update((current) =>
        moveGroup(current, {
          shown: arrangeGroups(pending.groups, current).shown.map((group) => group.meta.id),
          id,
          delta,
        }),
      ),
    onToggle: (id) => handle.update((current) => toggleCollapsed(current, id)),
  };
}

/** The greeting; the date only on a phone, where the top bar leaves it out. */
export function greetingContext(person: HomePerson): ReactNode {
  const first = person.name.trim().split(/\s+/u)[0] ?? "";
  // Separate texts, so the English catalog matches the greeting and the date each on its own.
  return (
    <>
      <span>{formatMessage(copyPt.inicioHello, first)}</span>
      <span className="sm:hidden">
        <span aria-hidden="true"> · </span>
        <span>{person.todayLabel}</span>
      </span>
    </>
  );
}

export function HomeFrame({
  person,
  context,
  actions,
  kit,
  withPending,
  children,
}: {
  person: HomePerson;
  context: ReactNode;
  actions: ReactNode;
  kit: HomeKit;
  withPending: boolean;
  children: (openPending: () => void) => ReactNode;
}): ReactElement {
  const [openRequest, setOpenRequest] = useState(0);
  return (
    <InicioFrame
      actions={actions}
      context={context}
      editing={kit.groupEditing}
      openRequest={openRequest}
      pendingEnabled={false}
      pendingState={kit.pending}
      preferences={kit.handle.preferences}
      today={person.today}
      withPending={withPending}
    >
      {children(() => setOpenRequest((current) => current + 1))}
    </InicioFrame>
  );
}

/** The reads an answer pin runs again: the answer's own, or its successful catalog reads. */
function answerReads(parts: NonNullable<ReturnType<typeof answerParts>>): PinnedRead[] {
  return (
    pinnedReads(parts) ??
    parts.reads.flatMap((read) =>
      read.id && read.data.result?.status === "ok"
        ? [{ id: read.id, key: read.data.result.item, input: {} }]
        : [],
    )
  );
}

export function pinControl(
  handle: HomeKit["handle"],
  message: ChatUIMessage,
): PinControl | undefined {
  const parts = answerParts(message);
  if (!parts || parts.blocks.length === 0) return undefined;
  const id = `answer:${message.id}`;
  const reads = answerReads(parts);
  if (reads.length === 0) return undefined;
  const pinned = hasPin(handle.preferences, id);
  return {
    pinned,
    full: handle.preferences.pins.length >= MAX_PINS,
    toggle: () =>
      handle.update((current) =>
        pinned
          ? removePin(current, id)
          : addPin(current, {
              id,
              kind: "answer",
              title: parts.title,
              reads,
              blocks: parts.blocks,
              size: "wide",
            }),
      ),
  };
}

export function suggestionToggle(
  handle: HomeKit["handle"],
  editing: boolean,
): ((item: string) => void) | undefined {
  if (!editing) return undefined;
  return (item) => handle.update((current) => toggleSuggestion(current, item));
}
