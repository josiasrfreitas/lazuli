"use client";
import copyPt from "../../../i18n/pt";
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
import type { StudentSection } from "./student-sections";
import styles from "./student-rail.module.css";

const TABS: { id: StudentSection; label: string; icon: LucideIcon }[] = [
  { id: "visao-geral", label: copyPt.overview, icon: LayoutDashboard },
  { id: "cadastro", label: copyPt.registration, icon: UserRound },
  { id: "pedagogico", label: copyPt.academics, icon: BookOpen },
  { id: "planejamento", label: copyPt.planning, icon: CalendarDays },
  { id: "financeiro", label: copyPt.finance, icon: Wallet },
];

const CONTRACT_TRIGGER_ID = "student-contract";

/** On touch the rail opens on focus-within: focusing it would cover the page again. */
export function contractReturnFocus(closeType: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    closeType === "touch" ? '[data-slot="tabs-panel"]' : `#${CONTRACT_TRIGGER_ID}`,
  );
}

/** Sections are tabs; Contrato opens a dialog, so it stays outside the tab list. */
export function StudentRail({
  showPlanning,
  showFinance,
  disabled,
  onContract,
}: {
  showPlanning: boolean;
  /** The student's contracts and receivables: the Financeiro tab and the Contrato button. */
  showFinance: boolean;
  /** A document is being sent in Cadastro. */
  disabled: boolean;
  onContract: () => void;
}): ReactElement {
  const hidden = new Set<StudentSection>([
    ...(showPlanning ? [] : (["planejamento"] as const)),
    ...(showFinance ? [] : (["financeiro"] as const)),
  ]);
  return (
    <aside className={rail.rail}>
      <TabsList aria-label={copyPt.studentSections}>
        {TABS.filter((tab) => !hidden.has(tab.id)).map(({ id, label, icon: Icon }) => (
          <TabsTab key={id} value={id} disabled={disabled && id !== "cadastro"}>
            <Icon aria-hidden="true" />
            <span className={rail.railLabel}>{label}</span>
          </TabsTab>
        ))}
      </TabsList>
      {showFinance && (
        <div className={styles.actions}>
          <button
            id={CONTRACT_TRIGGER_ID}
            type="button"
            aria-haspopup="dialog"
            disabled={disabled}
            className={styles.action}
            onClick={onContract}
          >
            <FileText aria-hidden="true" />
            <span className={rail.railLabel}>{copyPt.contract}</span>
          </button>
        </div>
      )}
    </aside>
  );
}
