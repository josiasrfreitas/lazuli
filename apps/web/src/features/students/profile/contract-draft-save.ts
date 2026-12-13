import copyPt from "../../../i18n/pt";
import { useRef, useState } from "react";
import { trpc } from "~/lib/trpc";
import type { StudentProfile } from "./logic";
import {
  keys,
  validatedValue,
  saveRequest,
  type Key,
  type Signer,
  type Values,
} from "./contract-draft-logic";

export type DraftValues = Record<Signer, Values>;
export function blankValues(): DraftValues {
  return { student: {}, guardian: {}, other: {} };
}
type FieldChange = { key: Key; value: string };
export type SaveState = {
  saved: DraftValues;
  pending: DraftValues;
  saveField: (who: Signer, field: FieldChange) => Promise<void>;
  saving: boolean;
  error: string | null;
  commit: (who: Signer, values: Values) => Promise<StudentProfile | null>;
};
export function useDraftSave(profile: StudentProfile, today: string): SaveState {
  const utils = trpc.useUtils();
  const mutation = trpc.students.saveContractDetails.useMutation();
  const current = useRef(profile);
  const confirmed = useRef(blankValues());
  const [saved, setSaved] = useState(confirmed.current);
  const [pending, setPending] = useState(blankValues);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const queue = useRef<Promise<StudentProfile | null>>(Promise.resolve(profile));
  // Blur, Enter and rapid tabbing must never race a second write to the same record.
  async function commit(who: Signer, values: Values): Promise<StudentProfile | null> {
    if (who === "other") return queue.current;
    const next = queue.current
      .then(async () => {
        const changes: Values = {};
        for (const key of keys) {
          const value = values[key]?.trim();
          if (value && validatedValue(key, { raw: value, today }) && !confirmed.current[who][key])
            changes[key] = value;
        }
        const request = saveRequest(profile, { who, values: changes, today });
        if (!request) return current.current;
        const result = await mutation.mutateAsync(request);
        current.current = result;
        confirmed.current = {
          ...confirmed.current,
          [who]: { ...confirmed.current[who], ...changes },
        };
        setSaved(confirmed.current);
        utils.students.byId.setData({ id: profile.id }, result);
        void utils.students.list.invalidate();
        setError(null);
        return result;
      })
      .catch(() => {
        setError(copyPt.couldNotSaveCheckTheDetailsAndTryAgain);
        return null;
      });
    queue.current = next;
    setSaving(true);
    const result = await next;
    if (queue.current === next) setSaving(false);
    return result;
  }
  // Keep the lock across signer switches, including time spent waiting in the queue.
  async function saveField(who: Signer, { key, value }: FieldChange): Promise<void> {
    setPending((all) => ({ ...all, [who]: { ...all[who], [key]: value } }));
    try {
      await commit(who, { [key]: value });
    } finally {
      setPending((all) => {
        const remaining = { ...all[who] };
        delete remaining[key];
        return { ...all, [who]: remaining };
      });
    }
  }
  return { saved, pending, saving, error, commit, saveField };
}
