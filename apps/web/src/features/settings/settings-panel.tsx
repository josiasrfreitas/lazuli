"use client";
import copyPt from "../../i18n/pt";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import type { FinanceSettingsUpdate } from "@lazuli/validators";
import { Button } from "@lazuli/ui";
import { trpc } from "~/lib/trpc";

import {
  loadedFields,
  validateSettings,
  type SettingsErrors,
  type SettingsFields,
  type SettingsRow,
} from "./settings-model";
import { SettingsSections } from "./settings-sections";
import styles from "./finance-settings.module.css";
import page from "./settings-home.module.css";

export type SettingsMutation = {
  isPending: boolean;
  mutateAsync: (values: FinanceSettingsUpdate) => Promise<SettingsRow | null>;
};

type SettingsFormProps = {
  row: SettingsRow | null;
  mutation: SettingsMutation;
  onCancel: () => void;
  onSaved: () => void;
};

type FormState = {
  fields: SettingsFields;
  errors: SettingsErrors;
  message: string;
  dirty: boolean;
  formRef: RefObject<HTMLFormElement | null>;
  onChange: (name: keyof SettingsFields, value: string) => void;
  submit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
};

function useSettingsForm({ row, mutation, onSaved }: SettingsFormProps): FormState {
  const [fields, setFields] = useState(() => loadedFields(row));
  const [errors, setErrors] = useState<SettingsErrors>({});
  const [message, setMessage] = useState("");
  const [validationAttempt, setValidationAttempt] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // The first field in view, so opening the form never scrolls the person away from their line.
    const form = formRef.current;
    if (!form) return;
    const top = form.closest("section")?.getBoundingClientRect().top ?? 0;
    const inputs = [...form.querySelectorAll("input")];
    const first = inputs.find((input) => input.getBoundingClientRect().top >= top) ?? inputs[0];
    first?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (validationAttempt === 0) return;
    const frame = requestAnimationFrame(() => {
      formRef.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [validationAttempt]);
  const onChange = (name: keyof SettingsFields, value: string): void => {
    setFields((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
    setMessage("");
  };
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (mutation.isPending) return;
    setMessage("");
    const result = validateSettings(fields);
    if (!result.success) {
      setErrors(result.errors);
      setValidationAttempt((current) => current + 1);
      return;
    }
    setErrors({});
    try {
      const updated = await mutation.mutateAsync(result.values);
      if (updated === null) throw new Error(copyPt.settingsWereNotReturnedAfterSaving);
      onSaved();
    } catch {
      setMessage(copyPt.unableToSaveYourValuesHaveBeenKept);
    }
  }
  const dirty = JSON.stringify(fields) !== JSON.stringify(loadedFields(row));
  return { fields, errors, message, dirty, formRef, onChange, submit };
}

/** Who changed it last, and what may be done, in the same place while reading and editing. */
function ActionBar({
  row,
  status,
  children,
}: {
  row: SettingsRow | null;
  status: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <div className={styles.dock}>
      <div className={styles.bar}>
        <div className={styles.status}>
          {status}
          <UpdateCredit row={row} />
        </div>
        <div className={styles.actions}>{children}</div>
      </div>
    </div>
  );
}

function EditStatus({ message, dirty }: { message: string; dirty: boolean }): ReactElement | null {
  if (message)
    return (
      <p role="alert" className="text-destructive">
        {message}
      </p>
    );
  return dirty ? <p role="status">{copyPt.lapisUnsavedChanges}</p> : null;
}

export function SettingsForm(input: SettingsFormProps): ReactElement {
  const { mutation, onCancel, row } = input;
  const form = useSettingsForm(input);
  return (
    <form
      ref={form.formRef}
      noValidate
      aria-label={copyPt.financialSettings}
      className={styles.panel}
      onSubmit={(event) => void form.submit(event)}
    >
      <SettingsSections
        fields={form.fields}
        errors={form.errors}
        disabled={mutation.isPending}
        onChange={form.onChange}
      />
      <ActionBar row={row} status={<EditStatus dirty={form.dirty} message={form.message} />}>
        <Button
          type="button"
          variant="ghost"
          size="compact-responsive"
          disabled={mutation.isPending}
          onClick={onCancel}
        >
          {form.dirty ? copyPt.discard : copyPt.cancel}
        </Button>
        <Button type="submit" size="compact-responsive" disabled={mutation.isPending}>
          {mutation.isPending ? copyPt.savingEllipsis : copyPt.save}
        </Button>
      </ActionBar>
    </form>
  );
}

function UpdateCredit({ row }: { row: SettingsRow | null }): ReactElement {
  if (row === null) return <p>{copyPt.notYetSet}</p>;
  const date = new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(row.updatedAt);
  return (
    <p>
      {copyPt.updated} {date} {copyPt.by} {row.updatedByName ?? copyPt.unknownAuthor}.
    </p>
  );
}

type SettingsPanelProps = {
  row: SettingsRow | null;
  mutation: SettingsMutation;
};

export function SettingsPanel({ row, mutation }: SettingsPanelProps): ReactElement {
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const editRef = useRef<HTMLButtonElement>(null);
  const hasEdited = useRef(false);
  useEffect(() => {
    if (!editing && hasEdited.current) editRef.current?.focus();
  }, [editing]);
  if (editing)
    return (
      <SettingsForm
        row={row}
        mutation={mutation}
        onCancel={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          setSaved(true);
        }}
      />
    );
  return (
    <div className={styles.panel}>
      <SettingsSections fields={loadedFields(row)} readOnly />
      <ActionBar row={row} status={saved && <p role="status">{copyPt.settingsSaved}</p>}>
        <Button
          ref={editRef}
          type="button"
          size="compact-responsive"
          variant="secondary"
          onClick={() => {
            hasEdited.current = true;
            setSaved(false);
            setEditing(true);
          }}
        >
          {row === null ? copyPt.configure : copyPt.edit}
        </Button>
      </ActionBar>
    </div>
  );
}

export function SettingsPage(): ReactElement {
  const utils = trpc.useUtils();
  const query = trpc.finance.readSettings.useQuery();
  const mutation = trpc.finance.saveSettings.useMutation({
    onSuccess: (row) => {
      if (row !== null) {
        utils.finance.readSettings.setData(undefined, row);
        void utils.finance.readMaterialPrice.invalidate();
      }
    },
  });
  return (
    <>
      <h2 className={page.heading}>{copyPt.financialSettings}</h2>
      <p className={page.hint}>{copyPt.conditionsForNewContractsAndBookPricesPerTrack}</p>
      {query.isPending && <p role="status">{copyPt.loadingSettings}</p>}
      {query.isError && (
        <div role="alert">
          {copyPt.couldNotLoadSettings}{" "}
          <Button type="button" variant="link" onClick={() => void query.refetch()}>
            {copyPt.tryAgain2}
          </Button>
        </div>
      )}
      {query.data !== undefined && <SettingsPanel row={query.data} mutation={mutation} />}
    </>
  );
}
