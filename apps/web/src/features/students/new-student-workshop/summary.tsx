"use client";

import type { ReactElement } from "react";

import { Value } from "./fields";
import { CLASSES, METHODS, scheduleLabel, stageOf, twinMark } from "./fixtures";
import {
  ageOf,
  bookTotal,
  money,
  payerOf,
  termMonths,
  totals,
  tuitionPlan,
  type Book,
  type Draft,
  type Person,
  type Step,
  addMonths,
} from "./model";
import styles from "./summary.module.css";

export type Fact = { label: string; value: string; detail?: string | undefined };
export type FactGroup = { step: Step; title: string; facts: Fact[] };

const join = (...values: (string | undefined | false | null)[]): string =>
  values.filter(Boolean).join(" · ");

function ageLabel(person: Person): string {
  const age = ageOf(person.birth);
  return age === null ? "" : `${age} anos`;
}

const personDetail = (person: Person): string =>
  join(
    person.birth && `Nascimento ${person.birth}`,
    person.cpf && `CPF ${person.cpf}`,
    person.rg && `RG ${person.rg}`,
  );
const contact = (person: Person): string => join(person.phone, person.email);

function planLabel(draft: Draft): string {
  const plan = tuitionPlan(draft);
  if (plan.count > 0 && plan.cents === 0) return "Valor a definir";
  return plan.count === 0 ? "Sem mensalidade" : `${plan.count} × ${money(plan.cents)}`;
}

function discountLabel({ tuition }: Draft): string {
  if (tuition.scholarship === "partial") return `Bolsa de ${tuition.pct || 0}%`;
  if (tuition.scholarship === "full") return "Bolsa integral";
  return Number(tuition.onTimePct) > 0 ? `${tuition.onTimePct}% de pontualidade` : "Sem desconto";
}

function tuitionPeriod(draft: Draft): string {
  const { count } = tuitionPlan(draft);
  const { firstDue } = draft.term;
  return count === 0 ? "" : `de ${firstDue} a ${addMonths(firstDue, count - 1)}`;
}

function bookPlan(book: Book): string {
  const first = book.lines[0];
  if (!first) return "";
  if (book.lines.length === 1) return `vence ${first.due}`;
  return `${book.lines.length} parcelas, de ${first.due} a ${book.lines.at(-1)?.due ?? ""}`;
}

function bookMethods(book: Book): string {
  const chosen = [...new Set(book.lines.map((line) => line.method))]
    .filter((method) => method !== "later")
    .map((id) => METHODS.find((method) => method.id === id)?.label);
  return chosen.length > 0 ? chosen.join(", ") : "forma definida no pagamento";
}

const bookName = (book: Book): string => stageOf(book.stageId)?.label ?? "Livro a escolher";

function classFact(draft: Draft): Fact {
  if (draft.placement)
    return {
      label: "Turma",
      value: "Depende do nivelamento",
      detail: `${draft.placement.date} às ${draft.placement.time}, com ${draft.placement.teacher}`,
    };
  const choice = CLASSES.find((item) => item.id === draft.classId);
  if (!choice) return { label: "Turma", value: "A definir", detail: stageOf(draft.stageId)?.label };
  return {
    label: "Turma",
    value: `${choice.stageName}, ${scheduleLabel(choice)}`,
    detail: join(
      choice.teacherName,
      choice.format === "ONLINE" ? "Online" : "Presencial",
      twinMark(choice),
    ),
  };
}

function addressFact({ address }: Draft): Fact {
  if (!address.street) return { label: "Endereço", value: "Em branco" };
  return {
    label: "Endereço",
    value: [address.street, address.number].filter(Boolean).join(", "),
    detail: join(
      address.complement,
      address.neighborhood,
      address.city && `${address.city}/${address.state}`,
      address.postalCode,
    ),
  };
}

function peopleFacts(draft: Draft): Fact[] {
  const { student, guardian } = draft;
  const facts: Fact[] = [
    {
      label: "Aluno",
      value: join(student.name || "A preencher", ageLabel(student)),
      detail: join(personDetail(student), contact(student)),
    },
  ];
  if (guardian.name)
    facts.push({
      label: "Responsável",
      value: guardian.name,
      detail: join(personDetail(guardian), contact(guardian)),
    });
  return facts;
}

function contractFacts(draft: Draft): Fact[] {
  const { agreement } = draft.tuition;
  return [
    { label: "Quem paga", value: payerOf(draft).name || "A definir" },
    {
      label: "Vigência",
      value: `${draft.term.start} a ${draft.term.end}`,
      detail: join(`${termMonths(draft)} meses`, `acordo em ${draft.term.agreed}`),
    },
    {
      label: "Mensalidades",
      value: planLabel(draft),
      detail: join(
        discountLabel(draft),
        tuitionPeriod(draft),
        draft.tuition.scholarship !== "none" && agreement,
      ),
    },
  ];
}

/** Each group of the contract in one line, for when it is folded. */
export function contractGist(draft: Draft): { payer: string; term: string; tuition: string } {
  const { start, end, firstDue } = draft.term;
  return {
    payer: payerOf(draft).name || "A preencher",
    term: join(`${start} a ${end}`, `1º vencimento ${firstDue}`),
    tuition: join(planLabel(draft), discountLabel(draft)),
  };
}

function bookFacts(draft: Draft): Fact[] {
  if (draft.books.length === 0) return [{ label: "Livros", value: "Nenhum livro" }];
  return draft.books.map((book) => ({
    label: bookName(book),
    value: money(bookTotal(book)),
    detail: join(bookPlan(book), bookMethods(book)),
  }));
}

/** The whole enrollment, by step, for the review screens. */
export function enrollmentFacts(draft: Draft): FactGroup[] {
  return [
    { step: "aluno", title: "Pessoas", facts: peopleFacts(draft) },
    { step: "endereco", title: "Endereço", facts: [addressFact(draft)] },
    { step: "pedagogico", title: "Pedagógico", facts: [classFact(draft)] },
    { step: "contrato", title: "Contrato", facts: contractFacts(draft) },
    { step: "material", title: "Material", facts: bookFacts(draft) },
  ];
}

/** One line per screen: what was agreed there. Empty until there is something to say. */
export function stepOutcome(draft: Draft, steps: readonly Step[]): string {
  if (steps.includes("aluno")) return join(draft.student.name, ageLabel(draft.student));
  if (steps.includes("pedagogico")) {
    if (draft.placement) return `Nivelamento em ${draft.placement.date}`;
    const choice = CLASSES.find((item) => item.id === draft.classId);
    if (choice) return join(choice.stageName, scheduleLabel(choice));
    return stageOf(draft.stageId)?.label ?? "Turma a definir";
  }
  if (!steps.includes("contrato")) return "";
  const [first, ...others] = draft.books;
  const several = others.length > 0 && `${draft.books.length} livros`;
  return join(planLabel(draft), several || (first ? bookName(first) : "Nenhum livro"));
}

/** `only` is the name already written as the title of the group: it stays for screen readers. */
export function Facts({ facts, only }: { facts: Fact[]; only?: string }): ReactElement {
  return (
    <dl className={styles.facts}>
      {facts.map((fact) => (
        <div key={fact.label}>
          <dt className={fact.label === only ? "sr-only" : undefined}>{fact.label}</dt>
          <dd>
            <Value>{fact.value}</Value>
            {fact.detail ? (
              <small>
                {fact.detail.split(" · ").map((piece) => (
                  <span key={piece}>{piece}</span>
                ))}
              </small>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Total({ draft }: { draft: Draft }): ReactElement {
  const sum = totals(draft);
  return (
    <div className={styles.total}>
      <span>Total do contrato</span>
      <strong>
        <Value>{money(sum.total)}</Value>
      </strong>
      {sum.onTimeTotal === null ? null : (
        <small>
          <Value>{`${money(sum.onTimeTotal)} pagando até o vencimento`}</Value>
        </small>
      )}
    </div>
  );
}
