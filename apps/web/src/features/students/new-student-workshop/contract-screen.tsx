"use client";

import { useLayoutEffect, useRef, type ReactElement } from "react";

import { BooksSection } from "./books-section";
import { PayerSection, TermSection, TuitionSection } from "./contract-sections";
import type { DraftController } from "./use-draft";

const GROUPS = ["payer", "term", "tuition"] as const;
type Group = (typeof GROUPS)[number];

/** The groups of the contract that are closed in one line. */
export type Folded = readonly Group[];

const FIELDS: Record<Group, readonly string[]> = {
  payer: ["payer.name", "payer.cpf", "payer.rg", "payer.phone"],
  term: [],
  tuition: ["tuition.cents", "tuition.pct", "tuition.agreement"],
};

/**
 * The contract in four groups. The first three fold into a line to give their room to Material;
 * only the person folds them, and only a problem opens one by itself.
 */
export function ContractScreen({
  controller,
  folded,
  onFold,
}: {
  controller: DraftController;
  folded: Folded;
  onFold: (folded: Folded) => void;
}): ReactElement {
  const { attempts, error } = controller;
  const seen = useRef(attempts);
  useLayoutEffect(() => {
    if (seen.current === attempts) return;
    seen.current = attempts;
    const kept = folded.filter((group) => !FIELDS[group].some((field) => error(field)));
    if (kept.length < folded.length) onFold(kept);
  }, [attempts, error, folded, onFold]);
  const fold = (group: Group): { open: boolean; onToggle: () => void } => ({
    open: !folded.includes(group),
    onToggle: () =>
      onFold(folded.includes(group) ? folded.filter((item) => item !== group) : [...folded, group]),
  });
  return (
    <>
      <PayerSection {...controller} fold={fold("payer")} />
      <TermSection {...controller} fold={fold("term")} />
      <TuitionSection {...controller} fold={fold("tuition")} />
      <BooksSection
        {...controller}
        onRoom={folded.length < GROUPS.length ? () => onFold(GROUPS) : undefined}
        onUndoRoom={folded.length === GROUPS.length ? () => onFold([]) : undefined}
      />
    </>
  );
}
