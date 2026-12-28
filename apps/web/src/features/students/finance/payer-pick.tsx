"use client";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { Input } from "@lazuli/ui";
import { PartyPicker } from "~/features/contracts/party-picker";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../i18n/format-message";
import copyPt from "../../../i18n/pt";
import { Field } from "./inputs";
import { useLedger, useStore } from "./store";
import { freshPayer, type NewPayer, type Payer } from "./payer";
import styles from "./inputs.module.css";

const NOBODY: NewPayer = { name: "", document: "", phone: "", email: "" };
/** Who the student's record already tells about: the guardian, or the student. */
function useRecord(enabled: boolean): NewPayer {
  const { studentId } = useLedger();
  const { data } = trpc.students.byId.useQuery({ id: studentId }, { enabled });
  const person = data?.guardian ?? data?.contact;
  if (!person) return NOBODY;
  return {
    name: person.fullName,
    document: person.documentNumber ?? "",
    phone: person.phone ?? "",
    email: person.email ?? "",
  };
}

type PickProps = { value: Payer | null; onChange: (payer: Payer | null) => void };

/** Only where neither the record nor the contract says who pays: someone on record, or a new one. */
export function PayerPick({ value, onChange }: PickProps): ReactElement {
  const [typed, setTyped] = useState("");
  const field = useRef<HTMLDivElement>(null);
  const picked = useRef(false);
  const record = useRecord(value === null);
  // The search leaves with the choice, and what is there to focus is the way to change it.
  useEffect(() => {
    if (picked.current) field.current?.querySelector<HTMLElement>("button, input")?.focus();
    picked.current = false;
  });
  const change = (payer: Payer | null): void => {
    picked.current = payer !== null;
    onChange(payer);
  };
  const create = (name: string): void => change(freshPayer(name ? { ...NOBODY, name } : record));
  if (value?.fresh)
    return (
      <div className={styles.field} data-wide ref={field}>
        <NewPayerFields
          fresh={value.fresh}
          onBack={() => onChange(null)}
          onKnown={(payer) => change(payer)}
          onWrite={(payer) => onChange(payer)}
          another={value.another === true}
        />
      </div>
    );
  const chosen = value && { id: value.id, label: value.name };
  return (
    <div className={styles.field} data-wide ref={field}>
      <PartyPicker
        draftValue={chosen ?? undefined}
        kind="payer"
        onChange={(option) => change(option && { id: option.id, name: option.label })}
        onClear={() => onChange(null)}
        onCreate={create}
        onSearchChange={setTyped}
        value={chosen}
      />
      {chosen ? null : (
        <button className={styles.link} onClick={() => create(typed.trim())} type="button">
          {copyPt.ledgerPayerNew}
        </button>
      )}
    </div>
  );
}

const FIELDS: { id: keyof NewPayer; label: string; mode?: "tel" | "email" }[] = [
  { id: "name", label: copyPt.ledgerPayerName },
  { id: "document", label: copyPt.cpfOrRg },
  { id: "phone", label: copyPt.phone, mode: "tel" },
  { id: "email", label: copyPt.email, mode: "email" },
];

function NewPayerFields({
  fresh,
  another,
  onWrite,
  onKnown,
  onBack,
}: {
  fresh: NewPayer;
  another: boolean;
  onWrite: (payer: Payer) => void;
  onKnown: (payer: Payer) => void;
  onBack: () => void;
}): ReactElement {
  // Asked when a field is left, and not at every letter.
  const [asked, setAsked] = useState(fresh);
  const { data } = trpc.finance.payersWithDocument.useQuery(
    { documentNumber: asked.document, name: asked.name, email: asked.email },
    { enabled: asked.document.trim() !== "" || asked.email.trim() !== "" },
  );
  const [known] = data ?? [];
  const { failure } = useStore();
  const notice = useRef<HTMLParagraphElement>(null);
  const waiting = known !== undefined && !another;
  // The answer is below the fields, and a refusal asks for it again.
  useEffect(() => {
    if (waiting) notice.current?.scrollIntoView({ block: "nearest" });
  }, [waiting, failure]);
  return (
    <div className={styles.person} onBlur={() => setAsked(fresh)}>
      {FIELDS.map(({ id, label, mode }) => (
        <Field key={id} label={label}>
          {(input) => (
            <Input
              id={input}
              inputMode={mode}
              onChange={(event) => onWrite(freshPayer({ ...fresh, [id]: event.target.value }))}
              size="sm"
              value={fresh[id]}
            />
          )}
        </Field>
      ))}
      {waiting ? (
        <p className={styles.known} ref={notice} role="status">
          {formatMessage(copyPt.ledgerPayerKnown, known.name)}{" "}
          <button className={styles.link} onClick={() => onKnown(known)} type="button">
            {formatMessage(copyPt.formatUseYear, known.name)}
          </button>{" "}
          <button
            className={styles.link}
            onClick={() => onWrite({ ...freshPayer(fresh), another: true })}
            type="button"
          >
            {copyPt.ledgerPayerAnother}
          </button>
        </p>
      ) : null}
      <button className={styles.link} onClick={onBack} type="button">
        {copyPt.ledgerPayerSearch}
      </button>
    </div>
  );
}
