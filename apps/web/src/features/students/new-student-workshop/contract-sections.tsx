"use client";

import { Button } from "@lazuli/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@lazuli/ui/components/popover";
import { Info, Pencil } from "lucide-react";
import { useState, type ReactElement } from "react";

import {
  Choice,
  ChoiceField,
  DateField,
  MoneyField,
  Row,
  Section,
  type Fold,
  TextField,
  Value,
} from "./fields";
import styles from "./form.module.css";
import { money, payerOf, termMonths, tuitionPlan, type Draft, type Person } from "./model";
import motion from "./motion.module.css";
import { ContactRow } from "./person-sections";
import { contractGist } from "./summary";
import type { SectionProps } from "./use-draft";

/** Who folds the groups of the contract. */
type FoldProps = { fold: Omit<Fold, "summary"> };

const PAYERS = [
  { id: "student", label: "O próprio aluno" },
  { id: "guardian", label: "Responsável" },
  { id: "other", label: "Outra pessoa" },
] as const;
const SCHOLARSHIPS = [
  { id: "none", label: "Sem bolsa" },
  { id: "partial", label: "Parcial" },
  { id: "full", label: "Integral" },
] as const;
const CONDITIONS = [
  ["Mensalidade de referência", "R$ 250,00"],
  ["Desconto máximo", "20%"],
  ["Pontualidade padrão", "10%"],
  ["Juros por atraso", "1% ao mês"],
  ["Multa rescisória", "10%"],
] as const;

const digits = (raw: string): string => raw.replaceAll(/\D/gu, "").slice(0, 2);

/** The payer already registered as a person: one line instead of five repeated fields. */
function PayerFacts({ person, onEdit }: { person: Person; onEdit: () => void }): ReactElement {
  return (
    <div className={`${styles.payer} ${motion.enter}`} key={person.name}>
      <strong>{person.name}</strong>
      <span>
        {[`CPF ${person.cpf}`, `RG ${person.rg}`, person.phone, person.email]
          .filter(Boolean)
          .map((fact) => (
            <span key={fact}>{fact}</span>
          ))}
      </span>
      <Button className={styles.flush} onClick={onEdit} size="sm" variant="ghost">
        <Pencil aria-hidden="true" />
        Ajustar
      </Button>
    </div>
  );
}

export function PayerSection({
  draft,
  change,
  error,
  fold,
}: SectionProps & FoldProps): ReactElement {
  const [editing, setEditing] = useState(false);
  const person = payerOf(draft);
  const complete = Boolean(
    person.name && person.cpf && person.rg && (person.phone || person.email),
  );
  const open = draft.payerMode === "other" || editing || !complete;
  const patch = (next: Partial<Person>): void => {
    const key = draft.payerMode === "other" ? "payer" : draft.payerMode;
    change((current) => ({ [key]: { ...current[key], ...next } }) as Partial<Draft>);
  };
  return (
    <Section
      action={
        <Choice
          label="Quem paga"
          onChange={(payerMode) => {
            setEditing(false);
            change({ payerMode });
          }}
          options={PAYERS}
          size="sm"
          value={draft.payerMode}
        />
      }
      fold={{ ...fold, summary: contractGist(draft).payer }}
      title="Quem paga"
    >
      {open ? (
        <div className={`${styles.section} ${motion.enter}`} key={draft.payerMode}>
          <Row>
            <TextField
              error={error("payer.name")}
              label="Nome do pagador"
              name="payer.name"
              onChange={(name) => patch({ name })}
              placeholder="Nome completo"
              span={12}
              value={person.name}
            />
          </Row>
          <ContactRow
            error={error}
            onChange={patch}
            person={person}
            prefix="payer"
            withBirth={false}
          />
        </div>
      ) : (
        <PayerFacts onEdit={() => setEditing(true)} person={person} />
      )}
    </Section>
  );
}

export function TermSection({ draft, change, fold }: SectionProps & FoldProps): ReactElement {
  const patch = (next: Partial<Draft["term"]>): void =>
    change((current) => ({ term: { ...current.term, ...next } }));
  const months = termMonths(draft);
  return (
    <Section
      note={<Value>{`${months} meses`}</Value>}
      fold={{ ...fold, summary: contractGist(draft).term }}
      title="Vigência"
    >
      <Row>
        <DateField
          label="Início"
          name="term.start"
          onChange={(start) => patch({ start })}
          value={draft.term.start}
        />
        <DateField
          label="Fim"
          name="term.end"
          onChange={(end) => patch({ end })}
          value={draft.term.end}
        />
        <DateField
          label="Data do acordo"
          name="term.agreed"
          onChange={(agreed) => patch({ agreed })}
          value={draft.term.agreed}
        />
        <DateField
          label="1º vencimento"
          name="term.firstDue"
          onChange={(firstDue) => patch({ firstDue })}
          value={draft.term.firstDue}
        />
      </Row>
    </Section>
  );
}

function SchoolConditions(): ReactElement {
  return (
    <Popover>
      <PopoverTrigger render={<Button className={styles.flush} size="sm" variant="ghost" />}>
        <Info aria-hidden="true" />
        Condições da escola
      </PopoverTrigger>
      <PopoverContent align="end" size="md">
        <PopoverTitle>Condições da escola</PopoverTitle>
        <dl className="mt-3 grid gap-2">
          {CONDITIONS.map(([term, value]) => (
            <div className="flex justify-between gap-4" key={term}>
              <dt className="text-muted-foreground">{term}</dt>
              <dd className="font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  );
}

/** What each month costs after the rules on this line, next to the name of the section. */
function Outcome({ draft }: { draft: Draft }): ReactElement | null {
  const plan = tuitionPlan(draft);
  const { scholarship } = draft.tuition;
  let text = "";
  if (scholarship === "full") text = "Nenhuma mensalidade será cobrada";
  else if (plan.onTimeCents !== null) text = `${money(plan.onTimeCents)} pagando até o vencimento`;
  else if (plan.cents > 0) text = `${money(plan.cents)} por mês`;
  return text ? <Value>{text}</Value> : null;
}

/** Punctuality and scholarship exclude each other: one percent field, with the name that applies. */
function PercentField({ draft, error, patch }: TuitionFieldProps): ReactElement | null {
  const { tuition } = draft;
  if (tuition.scholarship === "full") return null;
  const partial = tuition.scholarship === "partial";
  return (
    <TextField
      error={partial ? error("tuition.pct") : undefined}
      inputMode="numeric"
      key={tuition.scholarship}
      label={partial ? "Percentual" : "Pontualidade"}
      mask={digits}
      name={partial ? "tuition.pct" : "tuition.onTimePct"}
      onChange={(value) => patch(partial ? { pct: value } : { onTimePct: value })}
      placeholder={partial ? "50" : "10"}
      suffix="%"
      value={partial ? tuition.pct : tuition.onTimePct}
    />
  );
}

type TuitionFieldProps = Pick<SectionProps, "draft" | "error"> & {
  patch: (next: Partial<Draft["tuition"]>) => void;
};

export function TuitionSection({
  draft,
  change,
  error,
  fold,
}: SectionProps & FoldProps): ReactElement {
  const { tuition } = draft;
  const patch = (next: Partial<Draft["tuition"]>): void =>
    change((current) => ({ tuition: { ...current.tuition, ...next } }));
  const full = tuition.scholarship === "full";
  return (
    <Section
      action={<SchoolConditions />}
      fold={{ ...fold, summary: contractGist(draft).tuition }}
      note={<Outcome draft={draft} />}
      title="Mensalidade"
    >
      <Row>
        <MoneyField
          error={error("tuition.cents")}
          label="Valor"
          name="tuition.cents"
          onChange={(cents) => patch({ cents })}
          value={tuition.cents}
        />
        <TextField
          disabled={full}
          inputMode="numeric"
          label="Parcelas"
          mask={digits}
          name="tuition.count"
          onChange={(count) => patch({ count })}
          placeholder="12"
          value={full ? "0" : tuition.count}
        />
        <ChoiceField
          label="Bolsa"
          onChange={(scholarship) => patch({ scholarship })}
          options={SCHOLARSHIPS}
          span={full ? 6 : 3}
          value={tuition.scholarship}
        />
        <PercentField draft={draft} error={error} patch={patch} />
      </Row>
      {tuition.scholarship === "none" ? null : (
        <div className={motion.enter}>
          <Row>
            <TextField
              error={error("tuition.agreement")}
              label="Acordo da bolsa"
              name="tuition.agreement"
              onChange={(agreement) => patch({ agreement })}
              placeholder="Ex.: convênio com a empresa, revisado a cada semestre"
              span={12}
              value={tuition.agreement}
            />
          </Row>
        </div>
      )}
    </Section>
  );
}
