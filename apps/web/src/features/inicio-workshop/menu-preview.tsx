"use client";

import { cn } from "@lazuli/ui/lib/utils";
import {
  BookOpen,
  CalendarRange,
  ChartNoAxesCombined,
  ChevronDown,
  DollarSign,
  FileText,
  GraduationCap,
  Home,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { ReactElement } from "react";

import type { Alternative } from "./model";
import motion from "./motion.module.css";
import styles from "./menu-preview.module.css";

/*
 * A facsimile of the navigation rail for each alternative, collapsed (icons) and expanded (as it
 * opens over the page on hover or focus). The other sections lose their own Analytics entries.
 */

type Item = {
  label: string;
  icon: LucideIcon;
  active?: boolean;
  attention?: boolean;
  children?: string[];
};
type Group = { label: string | null; items: Item[]; quiet?: boolean };

const REST: Group[] = [
  {
    label: "Pedagógico",
    quiet: true,
    items: [
      { label: "Alunos", icon: Users },
      { label: "Professores", icon: GraduationCap },
      { label: "Turmas", icon: BookOpen },
      { label: "Agenda", icon: CalendarRange },
    ],
  },
  { label: "Comercial", quiet: true, items: [{ label: "Interessados", icon: Users }] },
  {
    label: "Financeiro",
    quiet: true,
    items: [
      { label: "Contratos", icon: FileText },
      { label: "Recebíveis", icon: DollarSign },
    ],
  },
];

type Menu = { groups: Group[]; note: string };

const MENU_A: Menu = {
  note: "Início e Analytics no grupo de abertura, sem rótulo, como o Início hoje. O módulo se escolhe dentro da página.",
  groups: [
    {
      label: null,
      items: [
        { label: "Início", icon: Home, active: true },
        { label: "Analytics", icon: ChartNoAxesCombined },
      ],
    },
  ],
};

const MENU_B: Menu = {
  note: "Analytics abre como grupo, como a Agenda: cada módulo é um destino direto. Fechado, mostra só o ícone.",
  groups: [
    {
      label: null,
      items: [
        { label: "Início", icon: Home, active: true },
        {
          label: "Analytics",
          icon: ChartNoAxesCombined,
          children: ["Pedagógico", "Financeiro", "Comercial"],
        },
      ],
    },
  ],
};

const MENU_C: Menu = {
  note: "Grupo rotulado “Visão geral”. O ponto dourado no Início marca pendência que pede atenção agora.",
  groups: [
    {
      label: "Visão geral",
      items: [
        { label: "Início", icon: Home, active: true, attention: true },
        { label: "Analytics", icon: ChartNoAxesCombined },
      ],
    },
  ],
};

function menuFor(alternative: Alternative): Menu {
  if (alternative === "a") return MENU_A;
  return alternative === "b" ? MENU_B : MENU_C;
}

function NavItem({ item, expanded }: { item: Item; expanded: boolean }): ReactElement {
  const Icon = item.icon;
  return (
    <li>
      <span className={styles.item} data-active={item.active === true}>
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        {item.attention ? (
          <span
            aria-label="Pendência que pede atenção"
            className={cn(styles.attention, motion.pulse)}
            role="img"
          />
        ) : null}
        {expanded ? <span className={styles.label}>{item.label}</span> : null}
        {expanded && item.children ? (
          <ChevronDown aria-hidden="true" className="ml-auto size-3.5" />
        ) : null}
      </span>
      {expanded && item.children ? (
        <ul className={cn(styles.children, motion.stagger)}>
          {item.children.map((child) => (
            <li className={styles.child} key={child}>
              {child}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function Rail({
  alternative,
  expanded,
}: {
  alternative: Alternative;
  expanded: boolean;
}): ReactElement {
  const groups = [...menuFor(alternative).groups, ...REST];
  return (
    <nav
      aria-label={expanded ? "Menu aberto" : "Menu fechado"}
      className={cn(styles.rail, motion.enter)}
      data-expanded={expanded}
    >
      {groups.map((group, index) => (
        <div className={styles.group} data-quiet={group.quiet === true} key={group.label ?? index}>
          {group.label ? <p className={styles.groupLabel}>{expanded ? group.label : ""}</p> : null}
          <ul className={styles.list}>
            {group.items.map((item) => (
              <NavItem expanded={expanded} item={item} key={item.label} />
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function MenuPreview({ alternative }: { alternative: Alternative }): ReactElement {
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Grupo Início / Analytics no menu</h1>
      <p className={styles.note}>{menuFor(alternative).note}</p>
      <div className={styles.rails}>
        <figure className={styles.figure}>
          <Rail alternative={alternative} expanded={false} />
          <figcaption>Fechado</figcaption>
        </figure>
        <figure className={styles.figure}>
          <Rail alternative={alternative} expanded />
          <figcaption>Aberto sobre a página</figcaption>
        </figure>
      </div>
      <p className={styles.note}>
        Esmaecido: seções que continuam como hoje, sem suas entradas de Analytics.
      </p>
    </div>
  );
}
