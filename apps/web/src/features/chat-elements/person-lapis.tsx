"use client";

import { Switch } from "@lazuli/ui/components/switch";
import type { ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import motion from "./motion.module.css";

/** What came of the last switch pressed in the list. */
export type LapisChange = { name: string; on: boolean; failed: boolean };

/** One line for the whole list, announced and faded in again for each change. */
export function LapisChangeStatus({ change }: { change: LapisChange | null }): ReactElement {
  const pattern = change?.on ? copyPt.lapisPersonOn : copyPt.lapisPersonOff;
  return (
    <p aria-live="polite" className="min-h-5 text-caption text-muted-foreground">
      {change ? (
        <span
          className={change.failed ? `text-destructive ${motion.status}` : motion.status}
          key={`${change.name}-${change.on}-${change.failed}`}
        >
          {formatMessage(change.failed ? copyPt.lapisPersonFailed : pattern, change.name)}
        </span>
      ) : null}
    </p>
  );
}

/**
 * Lápis for one person of the list. Like the switch of the own account, it saves at once; the
 * server refuses who may not use the chat, so it waits until the person is saved in the list.
 */
export function PersonLapis({
  person,
  allowed,
  describedBy,
  onChange,
}: {
  person: { id: string; name: string; version: "CURRENT" | "LAPIS" };
  /** Already saved in the list. */
  allowed: boolean;
  describedBy: string;
  onChange: (change: LapisChange | null) => void;
}): ReactElement {
  const utils = trpc.useUtils();
  const save = trpc.chat.setPersonVersion.useMutation({
    onMutate: () => onChange(null),
    onSuccess: ({ userId, version }) => {
      utils.chat.people.setData(undefined, (people) =>
        people?.map((one) => (one.id === userId ? { ...one, version } : one)),
      );
      onChange({ name: person.name, on: version === "LAPIS", failed: false });
    },
    onError: (_error, { version }) =>
      onChange({ name: person.name, on: version === "LAPIS", failed: true }),
  });
  // The switch moves with the press and goes back by itself when it was not saved.
  const version = save.isPending ? save.variables.version : person.version;
  return (
    <span className="ml-2 flex shrink-0 items-center gap-2">
      <span aria-hidden="true" className="text-caption text-muted-foreground">
        {copyPt.assistantName}
      </span>
      <Switch
        aria-busy={save.isPending}
        aria-describedby={describedBy}
        aria-label={formatMessage(copyPt.lapisPersonLabel, person.name)}
        checked={version === "LAPIS"}
        disabled={save.isPending || !allowed}
        onCheckedChange={(on) =>
          save.mutate({ userId: person.id, version: on ? "LAPIS" : "CURRENT" })
        }
      />
    </span>
  );
}
