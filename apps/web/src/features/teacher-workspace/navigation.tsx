"use client";
import type { JSX as ReactJSX } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, CalendarDays, BookOpen, GraduationCap, NotebookPen } from "lucide-react";
import styles from "./navigation.module.css";

/** Thumb-reach destinations for the classroom day. Every other page stays in the menu. */
export const TEACHER_TABS = [
  { href: "/professor", label: "Início", icon: Home },
  { href: "/professor/agenda", label: "Agenda", icon: CalendarDays },
  { href: "/professor/turmas", label: "Turmas", icon: BookOpen },
  { href: "/avaliacoes", label: "Notas", icon: GraduationCap },
  { href: "/professor/acompanhamento", label: "Ocorrências", icon: NotebookPen },
] as const;

export function TeacherNavigation(): ReactJSX.Element {
  const pathname = usePathname();
  return (
    <nav data-navigation-surface="" aria-label="Navegação do docente" className={styles.navigation}>
      {TEACHER_TABS.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || (href !== "/professor" && pathname.startsWith(href));
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={styles.tab}
          >
            <span className={styles.icon}>
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <span className={styles.label}>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
