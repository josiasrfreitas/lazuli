"use client";
import type { ReactElement } from "react";
import {
  BookOpen,
  CalendarDays,
  FileText,
  LayoutDashboard,
  UserRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { TabsList, TabsTab } from "@lazuli/ui";
import rail from "~/components/record-tabs-rail.module.css";
import type { Section } from "./model";
import styles from "./ficha.module.css";

const TABS: { id: Section; label: string; icon: LucideIcon }[] = [
  { id: "visao-geral", label: "Visão geral", icon: LayoutDashboard },
  { id: "cadastro", label: "Cadastro", icon: UserRound },
  { id: "pedagogico", label: "Pedagógico", icon: BookOpen },
  { id: "planejamento", label: "Planejamento", icon: CalendarDays },
  { id: "financeiro", label: "Financeiro", icon: Wallet },
];

export const CONTRACT_TRIGGER_ID = "student-contract";

/** Sections are tabs; Contrato opens a dialog, so it stays outside the tab list. */
export function StudentRail({
  sections,
  uploading,
  onContract,
}: {
  sections: ReadonlySet<Section>;
  uploading: boolean;
  /** Absent without the permission to see contracts. */
  onContract: (() => void) | undefined;
}): ReactElement {
  return (
    <aside className={rail.rail}>
      <TabsList aria-label="Seções do aluno">
        {TABS.filter((tab) => sections.has(tab.id)).map(({ id, label, icon: Icon }) => (
          <TabsTab key={id} value={id} disabled={uploading && id !== "cadastro"}>
            <Icon aria-hidden="true" />
            <span className={rail.railLabel}>{label}</span>
          </TabsTab>
        ))}
      </TabsList>
      {onContract && (
        <div className={styles.railActions}>
          <button
            id={CONTRACT_TRIGGER_ID}
            type="button"
            aria-haspopup="dialog"
            className={styles.railAction}
            onClick={onContract}
          >
            <FileText aria-hidden="true" />
            <span className={rail.railLabel}>Contrato</span>
          </button>
        </div>
      )}
    </aside>
  );
}
