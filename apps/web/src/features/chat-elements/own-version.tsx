"use client";

import { Field, FieldDescription } from "@lazuli/ui/components/field";
import { InlineSkeleton } from "@lazuli/ui/components/inline-skeleton";
import { Label } from "@lazuli/ui/components/label";
import { Switch } from "@lazuli/ui/components/switch";
import { useRouter } from "next/navigation";
import { useId, type ReactElement } from "react";

import { trpc } from "~/lib/trpc";

import copyPt from "../../i18n/pt";
import motion from "./motion.module.css";

/** What happened to the last change, under the switch; each line fades in on its own. */
function ChangeStatus({
  failed,
  saved,
}: {
  failed: string | null;
  saved: string | null;
}): ReactElement {
  return (
    <span aria-live="polite" className="block min-h-5 text-caption text-muted-foreground">
      {failed ? (
        <span className={`text-destructive ${motion.status}`} key="failed">
          {failed}
        </span>
      ) : null}
      {saved ? (
        <span className={motion.status} key={saved}>
          {saved}
        </span>
      ) : null}
    </span>
  );
}

type OwnVersionState = {
  on: boolean;
  loading: boolean;
  saving: boolean;
  failed: string | null;
  saved: string | null;
  choose: (on: boolean) => void;
};

function failure(unsaved: boolean, unread: boolean): string | null {
  if (unsaved) return copyPt.lapisOwnFailed;
  return unread ? copyPt.lapisOwnUnread : null;
}

function useOwnVersion(): OwnVersionState {
  const utils = trpc.useUtils();
  const router = useRouter();
  const own = trpc.chat.ownVersion.useQuery();
  const save = trpc.chat.setOwnVersion.useMutation({
    onSuccess: (saved) => {
      utils.chat.ownVersion.setData(undefined, saved);
      // The Início is drawn by the server: the copy kept in this tab is of the other chat.
      router.refresh();
    },
  });
  // The switch moves with the press and goes back by itself when it was not saved.
  const on = (save.isPending ? save.variables.version : own.data?.version) === "LAPIS";
  const confirmation = on ? copyPt.lapisOwnOn : copyPt.lapisOwnOff;
  return {
    on,
    loading: own.data === undefined,
    saving: save.isPending,
    failed: failure(save.isError, own.isError),
    saved: save.isSuccess ? confirmation : null,
    choose: (chosen) => save.mutate({ version: chosen ? "LAPIS" : "CURRENT" }),
  };
}

/**
 * Lápis on the developer's own account. It saves at once, apart from the school's form, and the
 * server takes the account from the session: there is no one else to choose here.
 */
export function OwnVersion({
  simulating,
}: {
  /** The page is seen as another profile, whose account this is not. */
  simulating: boolean;
}): ReactElement {
  const id = useId();
  const { on, loading, saving, failed, saved, choose } = useOwnVersion();
  return (
    <Field>
      <div className="flex min-h-6 items-center gap-2">
        {loading && !failed ? (
          <InlineSkeleton className="w-11" />
        ) : (
          <Switch
            aria-busy={saving}
            aria-describedby={`${id}-hint`}
            checked={on}
            disabled={simulating || saving || loading}
            id={id}
            onCheckedChange={choose}
          />
        )}
        <Label htmlFor={id}>{copyPt.lapisOwnLabel}</Label>
      </div>
      <FieldDescription id={`${id}-hint`}>
        {simulating ? copyPt.lapisOwnSimulating : copyPt.lapisOwnHint}
      </FieldDescription>
      <ChangeStatus failed={failed} saved={saved} />
    </Field>
  );
}
