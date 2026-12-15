"use client";
import { useState, type ReactElement } from "react";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { Button, InlineSkeleton } from "@lazuli/ui";
import motion from "~/features/catalog-blocks/motion.module.css";
import { plural } from "./format";
import type { AttentionItem, Target } from "./attention";
import styles from "./docente.module.css";

const ICONS = { warning: TriangleAlert, danger: CircleAlert, info: Info };
const SHOWN = 4;

/** "O que precisa de alguém agora?": each line is a fact and the way to resolve it. */
export function AttentionList({
  items,
  loading,
  quiet,
  onGo,
}: {
  items: AttentionItem[];
  loading: boolean;
  /** Said when nothing is waiting. */
  quiet: string;
  onGo: (target: Target) => void;
}): ReactElement {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, SHOWN);
  return (
    <section className={styles.panel} aria-labelledby="pede-atencao" aria-busy={loading}>
      <header className={styles.panelHeader}>
        <h2 id="pede-atencao">Para resolver</h2>
        {!loading && items.length > 0 && <span>{plural(items.length, "item", "itens")}</span>}
      </header>
      {loading && <AttentionLoading />}
      {!loading && items.length === 0 && (
        <p className={`${styles.quiet} ${motion.enter}`}>
          <CircleCheck aria-hidden="true" /> {quiet}
        </p>
      )}
      {!loading && items.length > 0 && (
        <ul className={`${styles.tasks} ${motion.stagger}`}>
          {shown.map((item) => (
            <AttentionRow key={item.id} item={item} onGo={onGo} />
          ))}
        </ul>
      )}
      {!loading && items.length > SHOWN && (
        <Button size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Mostrar menos" : `Ver mais ${items.length - SHOWN}`}
        </Button>
      )}
    </section>
  );
}

function AttentionRow({
  item,
  onGo,
}: {
  item: AttentionItem;
  onGo: (target: Target) => void;
}): ReactElement {
  const Icon = ICONS[item.tone];
  const { action } = item;
  return (
    <li data-tone={item.tone}>
      <Icon aria-hidden="true" />
      <p>
        <strong>{item.title}</strong>
        <small>{item.detail}</small>
      </p>
      {action && (
        <Button size="sm" variant="secondary" onClick={() => onGo(action.target)}>
          {action.label}
        </Button>
      )}
    </li>
  );
}

function AttentionLoading(): ReactElement {
  return (
    <ul className={styles.tasks}>
      {[0, 1, 2].map((key) => (
        <li key={key}>
          <InlineSkeleton className="size-4" />
          <span className="grid h-9 content-center gap-2">
            <InlineSkeleton className="h-3.5 w-56" />
            <InlineSkeleton className="h-3 w-72 max-w-full" />
          </span>
          <InlineSkeleton shape="block" className="h-8 w-24" />
        </li>
      ))}
    </ul>
  );
}
