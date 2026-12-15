"use client";

import { Button, Field, Label, SearchSelect } from "@lazuli/ui";
import { Pencil, UserRoundSearch } from "lucide-react";
import { useDeferredValue, useState, type ReactElement } from "react";

import { payerDocumentFields, type ContractFields } from "~/features/contracts/contract-form-model";
import motion from "~/features/shared/form-motion.module.css";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../../i18n/pt";
import type { EnrollmentModel } from "../new-student-dialog";
import type { ContractDraft, PayerSource } from "./contract-draft";
import { groupHasError, writePayer } from "./contract-draft";
import { Choice, ErrorText, Row, Section, TextField, type Fold } from "./fields";
import styles from "./form.module.css";
import { ContactRow } from "./person-sections";
import { payerName } from "./summary-model";

const PAYERS: readonly { id: PayerSource; label: string }[] = [
  { id: "student", label: copyPt.theStudent },
  { id: "guardian", label: copyPt.guardian },
  { id: "other", label: copyPt.someoneElse },
];
const NAMES = {
  cpf: "payerCpf",
  rg: "payerRg",
  phone: "payerPhone",
  email: "payerEmail",
} as const;

type PayerProps = { model: EnrollmentModel; draft: ContractDraft };

/** The payer already registered as a person: one line instead of five repeated fields. */
function PayerFacts({
  fields,
  registered,
  onEdit,
}: {
  fields: ContractFields;
  registered: boolean;
  onEdit: () => void;
}): ReactElement {
  const facts = [
    fields.payerCpf && `CPF ${fields.payerCpf}`,
    fields.payerRg && `RG ${fields.payerRg}`,
    fields.payerPhone,
    fields.payerEmail,
  ].filter(Boolean);
  return (
    <div className={`${styles.payer} ${motion.enter}`} key={fields.payerName}>
      <strong>{fields.payerName}</strong>
      <span>
        {facts.map((fact) => (
          <span key={fact}>{fact}</span>
        ))}
      </span>
      <div className={styles.flush}>
        <Button onClick={onEdit} size="sm" type="button" variant="ghost">
          {registered ? <UserRoundSearch aria-hidden="true" /> : <Pencil aria-hidden="true" />}
          {registered ? copyPt.change : copyPt.adjust2}
        </Button>
      </div>
    </div>
  );
}

/** Someone outside the registration: looks for a known payer while the name is typed. */
function PayerSearch({ model }: { model: EnrollmentModel }): ReactElement {
  const { fields, errors, change } = model.contract;
  const query = fields.payerName;
  const deferred = useDeferredValue(query);
  const results = trpc.finance.searchContractParties.useQuery(
    { query: deferred },
    { enabled: deferred.trim().length > 0 },
  );
  const pending = results.isFetching || query !== deferred;
  const rows = pending ? [] : (results.data?.payers ?? []);
  const error = errors.payerName ?? errors.payerId;
  return (
    <div className={styles.s12}>
      <Field name="payerName">
        <Label>{copyPt.payerName}</Label>
        <SearchSelect
          emptyMessage=""
          failed={results.isError}
          invalid={Boolean(error)}
          loading={Boolean(query) && pending}
          minQueryLength={1}
          name="payerName"
          onClear={() => change("payerName", "")}
          onQueryChange={(value) => change("payerName", value)}
          onSelect={(option) => {
            const row = rows.find((item) => item.id === option.id);
            if (!row) return;
            const documents = payerDocumentFields({
              documentType: row.documentType,
              documentNumber: row.document,
              additionalRg: row.additionalRg,
            });
            writePayer(change, {
              ...documents,
              payerName: row.name,
              payerPhone: row.phone ?? "",
              payerEmail: row.email ?? "",
            });
            change("payerMode", "existing");
            change("payerId", row.id);
            change("payerLabel", row.name);
          }}
          options={rows.map((row) => ({
            id: row.id,
            label: row.name,
            ...(row.document ? { description: row.document } : {}),
          }))}
          placeholder={copyPt.typeToFindAPayerOrRegisterAnother}
          query={query}
          resultsOnly
          showSearchIcon
          size="md"
          value={null}
        />
        {error ? <ErrorText>{error}</ErrorText> : null}
      </Field>
    </div>
  );
}

/** Enough to bill: the line of facts can stand for the fields. */
function isComplete(fields: ContractFields): boolean {
  const { payerName: name, payerCpf, payerRg, payerPhone, payerEmail } = fields;
  return [name.trim(), payerCpf || payerRg, payerPhone || payerEmail].every(Boolean);
}

function PayerFields({ model, draft }: PayerProps): ReactElement {
  const { fields, errors, change } = model.contract;
  const { source, adjust } = draft.payer;
  const edit = (name: keyof ContractFields, value: string): void => {
    adjust();
    change(name, value);
  };
  return (
    <div className={`${styles.section} ${motion.enter}`} key={source}>
      <Row>
        {source === "other" ? (
          <PayerSearch model={model} />
        ) : (
          <TextField
            error={errors.payerName ?? errors.payerId}
            label={copyPt.payerName}
            name="payerName"
            onChange={(value) => edit("payerName", value)}
            placeholder={copyPt.fullName}
            span="s12"
            value={fields.payerName}
          />
        )}
      </Row>
      <ContactRow
        errors={errors}
        names={NAMES}
        onChange={(name, value) => edit(name as keyof ContractFields, value)}
        values={fields}
      />
    </div>
  );
}

export function PayerSection({
  model,
  draft,
  fold,
}: PayerProps & { fold: Omit<Fold, "summary"> }): ReactElement {
  const { fields, errors } = model.contract;
  const { source, adjusted, choose } = draft.payer;
  const [editing, setEditing] = useState(false);
  const registered = fields.payerMode === "existing" && Boolean(fields.payerId);
  const copied = source !== "other" && !editing && !adjusted;
  const reading = registered || (copied && isComplete(fields) && !groupHasError("payer", errors));
  return (
    <Section
      action={
        <Choice
          label={copyPt.whoPays}
          onChange={(next) => {
            setEditing(false);
            choose(next);
          }}
          options={PAYERS}
          size="sm"
          value={source}
        />
      }
      fold={{ ...fold, summary: payerName(fields) || copyPt.filling }}
      title={copyPt.whoPays}
    >
      {reading ? (
        <PayerFacts
          fields={fields}
          onEdit={() => {
            if (registered) choose("other");
            else setEditing(true);
          }}
          registered={registered}
        />
      ) : (
        <PayerFields draft={draft} model={model} />
      )}
    </Section>
  );
}
