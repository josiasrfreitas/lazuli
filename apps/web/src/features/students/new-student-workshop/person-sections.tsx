"use client";

import { Badge } from "@lazuli/ui/components/badge";
import { Button } from "@lazuli/ui/components/button";
import { Field, FieldError } from "@lazuli/ui/components/field";
import { Label } from "@lazuli/ui/components/label";
import { SearchSelect } from "@lazuli/ui/components/search-select";
import { Link2 } from "lucide-react";
import { useState, type ReactElement } from "react";

import { maskCpfBR, maskPhoneBR, maskRgBR } from "~/lib/masks";

import { DateField, Row, Section, TextField } from "./fields";
import { ADDRESSES, LEADS } from "./fixtures";
import styles from "./form.module.css";
import { ageOf, isMinor, type Person } from "./model";
import motion from "./motion.module.css";
import type { SectionProps } from "./use-draft";

const CEP_HEAD = 5;
const CEP_DIGITS = 8;

const plain = (text: string): string => text.normalize("NFD").replaceAll(/[̀-ͯ]/gu, "").toLowerCase();

function maskCep(raw: string): string {
  const digits = raw.replaceAll(/\D/gu, "").slice(0, CEP_DIGITS);
  return digits.length > CEP_HEAD
    ? `${digits.slice(0, CEP_HEAD)}-${digits.slice(CEP_HEAD)}`
    : digits;
}

/** Birth, CPF, RG, telefone and e-mail in one line, the same for whoever the person is. */
export function ContactRow({
  prefix,
  person,
  onChange,
  error,
  withBirth = true,
}: {
  prefix: string;
  person: Person;
  withBirth?: boolean;
  onChange: (patch: Partial<Person>) => void;
  error: SectionProps["error"];
}): ReactElement {
  return (
    <div
      className={`${styles.row} ${styles.people}`}
      data-without-birth={withBirth ? undefined : true}
    >
      {withBirth ? (
        <DateField
          error={error(`${prefix}.birth`)}
          label="Nascimento"
          name={`${prefix}.birth`}
          onChange={(birth) => onChange({ birth })}
          span={2}
          value={person.birth}
        />
      ) : null}
      <TextField
        error={error(`${prefix}.cpf`)}
        inputMode="numeric"
        label="CPF"
        mask={maskCpfBR}
        name={`${prefix}.cpf`}
        onChange={(cpf) => onChange({ cpf })}
        placeholder="000.000.000-00"
        span={withBirth ? 2 : 3}
        value={person.cpf}
      />
      <TextField
        error={error(`${prefix}.rg`)}
        label="RG"
        mask={maskRgBR}
        name={`${prefix}.rg`}
        onChange={(rg) => onChange({ rg })}
        placeholder="00.000.000-X"
        span={2}
        value={person.rg}
      />
      <TextField
        error={error(`${prefix}.phone`)}
        inputMode="tel"
        label="Telefone"
        mask={maskPhoneBR}
        name={`${prefix}.phone`}
        onChange={(phone) => onChange({ phone })}
        placeholder="(11) 99999-9999"
        span={withBirth ? 2 : 3}
        value={person.phone}
      />
      <TextField
        inputMode="email"
        label="E-mail"
        name={`${prefix}.email`}
        onChange={(email) => onChange({ email })}
        placeholder="nome@exemplo.com"
        value={person.email}
      />
    </div>
  );
}

function LeadSearch({ draft, change, error }: SectionProps): ReactElement {
  const needle = plain(draft.student.name.trim());
  const message = error("student.name");
  const options = LEADS.filter((lead) => !draft.lead && plain(lead.person.name).includes(needle));
  return (
    <Field className={styles.s12} name="student.name">
      <Label>Nome do aluno</Label>
      <SearchSelect
        emptyMessage=""
        invalid={Boolean(message)}
        minQueryLength={2}
        name="student.name"
        onClear={() => change({ student: { ...draft.student, name: "" }, lead: null })}
        onQueryChange={(name) => change({ student: { ...draft.student, name } })}
        onSelect={(option) => {
          const lead = LEADS.find((item) => item.id === option.id);
          if (lead) change({ student: lead.person, lead: lead.origin });
        }}
        options={options.map((lead) => ({
          id: lead.id,
          label: lead.person.name,
          description: lead.origin,
        }))}
        placeholder="Digite para buscar um lead ou cadastrar um aluno"
        query={draft.student.name}
        showSearchIcon
        size="md"
        value={null}
      />
      {message ? (
        <FieldError className={motion.enter} match>
          {message}
        </FieldError>
      ) : null}
    </Field>
  );
}

export function StudentSection(props: SectionProps): ReactElement {
  const { draft, change, error } = props;
  const patch = (next: Partial<Person>): void =>
    change((current) => ({ student: { ...current.student, ...next } }));
  return (
    <Section
      action={
        draft.lead ? (
          <p className={`${styles.facts} ${motion.enter}`}>
            <span className="inline-flex items-center gap-1.5">
              <Link2 aria-hidden="true" className="size-4" />
              Lead vinculado · {draft.lead}
            </span>
            <Button onClick={() => change({ lead: null })} size="inline" variant="link">
              Desvincular
            </Button>
          </p>
        ) : null
      }
      title="Aluno"
    >
      <Row>
        <LeadSearch {...props} />
      </Row>
      <ContactRow error={error} onChange={patch} person={draft.student} prefix="student" />
    </Section>
  );
}

export function GuardianSection({ draft, change, error }: SectionProps): ReactElement {
  const minor = isMinor(draft);
  const patch = (next: Partial<Person>): void =>
    change((current) => ({ guardian: { ...current.guardian, ...next } }));
  const rule = minor ? `Obrigatório: aluno com ${ageOf(draft.student.birth)} anos` : "Opcional";
  return (
    <Section
      note={
        <Badge className={motion.value} key={rule} variant={minor ? "info" : "neutral"}>
          {rule}
        </Badge>
      }
      title="Responsável"
    >
      <Row>
        <TextField
          error={error("guardian.name")}
          label="Nome do responsável"
          name="guardian.name"
          onChange={(name) => patch({ name })}
          placeholder="Nome completo"
          span={12}
          value={draft.guardian.name}
        />
      </Row>
      <ContactRow error={error} onChange={patch} person={draft.guardian} prefix="guardian" />
    </Section>
  );
}

function StreetSearch({ draft, change }: SectionProps): ReactElement {
  const [typed, setTyped] = useState<string | null>(null);
  const query = typed ?? draft.address.street;
  const needle = plain(query.trim());
  const digits = query.replaceAll(/\D/gu, "");
  const options = ADDRESSES.filter(
    (item) =>
      plain(item.street).includes(needle) ||
      (digits.length >= CEP_HEAD && item.postalCode.replace("-", "").startsWith(digits)),
  );
  return (
    <Field className={styles.s9} name="address.street">
      <Label>CEP, rua ou avenida</Label>
      <SearchSelect
        emptyMessage="Nenhum endereço encontrado. Preencha os campos abaixo."
        minQueryLength={3}
        name="address.street"
        onClear={() => {
          setTyped(null);
          change({ address: { ...draft.address, street: "" } });
        }}
        onQueryChange={(street) => {
          setTyped(street);
          change({ address: { ...draft.address, street } });
        }}
        onSelect={(option) => {
          const found = ADDRESSES.find((item) => item.postalCode === option.id);
          setTyped(null);
          if (found)
            change({
              address: {
                ...found,
                number: draft.address.number,
                complement: draft.address.complement,
              },
            });
        }}
        options={options.map((item) => ({
          id: item.postalCode,
          label: item.street,
          description: `${item.neighborhood}, ${item.city} · ${item.postalCode}`,
        }))}
        placeholder="Digite o CEP ou parte do endereço"
        query={query}
        showSearchIcon
        size="md"
        value={null}
      />
    </Field>
  );
}

export function AddressSection(props: SectionProps): ReactElement {
  const { draft, change } = props;
  const field = (key: keyof typeof draft.address, mask?: (raw: string) => string) => ({
    name: `address.${key}`,
    value: draft.address[key],
    onChange: (value: string): void =>
      change((current) => ({
        address: { ...current.address, [key]: mask ? mask(value) : value },
      })),
  });
  return (
    <Section title="Endereço">
      <Row>
        <StreetSearch {...props} />
        <TextField {...field("number")} label="Número" placeholder="000" />
      </Row>
      <Row>
        <TextField {...field("complement")} label="Complemento" placeholder="Apto, bloco" />
        <TextField {...field("neighborhood")} label="Bairro" placeholder="Bairro" />
        <TextField {...field("city")} label="Cidade" placeholder="Cidade" />
        <TextField
          {...field("state", (value) => value.toUpperCase().slice(0, 2))}
          label="UF"
          placeholder="SP"
          span={1}
        />
        <TextField
          {...field("postalCode", maskCep)}
          inputMode="numeric"
          label="CEP"
          placeholder="00000-000"
          span={2}
        />
      </Row>
    </Section>
  );
}
