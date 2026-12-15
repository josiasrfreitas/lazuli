"use client";
import { useRef, useState, type ReactElement, type RefObject } from "react";
import {
  BookOpen,
  CalendarDays,
  LayoutDashboard,
  UserRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { TabsList, TabsTab } from "@lazuli/ui";
import rail from "~/components/record-tabs-rail.module.css";
import type { Direction, Section } from "./model";
import type { MoreOption } from "./more-options";
import { MoreDirect } from "./more-direct";
import { MoreSecondLevel } from "./more-second-level";
import { MoreStatusPanel } from "./more-status-panel";
import { MoreSubmenu } from "./more-submenu";
import styles from "./ficha.module.css";

const TABS: { id: Section; label: string; icon: LucideIcon }[] = [
  { id: "visao-geral", label: "Visão geral", icon: LayoutDashboard },
  { id: "cadastro", label: "Cadastro", icon: UserRound },
  { id: "pedagogico", label: "Pedagógico", icon: BookOpen },
  { id: "planejamento", label: "Planejamento", icon: CalendarDays },
  { id: "financeiro", label: "Financeiro", icon: Wallet },
];

export type MoreProps = {
  options: MoreOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChoose: (id: string) => void;
  railRef: RefObject<HTMLElement | null>;
};

const MORE = { d: MoreDirect, a: MoreSubmenu, b: MoreSecondLevel, c: MoreStatusPanel } as const;

export function StudentRail({
  direction,
  options,
  sections,
  uploading,
  onChoose,
}: {
  direction: Direction;
  options: MoreOption[];
  sections: ReadonlySet<Section>;
  uploading: boolean;
  onChoose: (id: string) => void;
}): ReactElement {
  const railRef = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const More = MORE[direction];
  return (
    // The rail stays wide for as long as its options are open, wherever the pointer is.
    <aside
      ref={railRef}
      className={`${rail.rail} ${styles.rail}`}
      data-held={open || undefined}
      data-direction={direction}
    >
      <TabsList aria-label="Seções do aluno">
        {TABS.filter((tab) => sections.has(tab.id)).map(({ id, label, icon: Icon }) => (
          <TabsTab key={id} value={id} disabled={uploading && id !== "cadastro"}>
            <Icon aria-hidden="true" />
            <span className={rail.railLabel}>{label}</span>
          </TabsTab>
        ))}
      </TabsList>
      {options.length > 0 && (
        <div className={styles.more}>
          <More key={direction} {...{ options, open, onChoose, railRef }} onOpenChange={setOpen} />
        </div>
      )}
    </aside>
  );
}
