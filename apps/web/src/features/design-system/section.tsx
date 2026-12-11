import type { ReactElement, ReactNode } from "react";

/** One h2 section of the page; groups inside it use h3 over a card surface. */
export function DesignSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}): ReactElement {
  return (
    <section aria-labelledby={`${id}-titulo`} className="grid scroll-mt-4 gap-4" id={id}>
      <header className="grid gap-1">
        <h2 className="font-display text-h3 font-semibold text-heading" id={`${id}-titulo`}>
          {title}
        </h2>
        <p className="max-w-3xl text-caption text-muted-foreground">{description}</p>
      </header>
      {children}
    </section>
  );
}

export function DesignGroup({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div className="grid content-start gap-3 rounded-lg bg-card p-4 text-card-foreground">
      <div className="grid gap-0.5">
        <h3 className="text-control font-semibold">{title}</h3>
        {note ? <p className="text-caption text-muted-foreground">{note}</p> : null}
      </div>
      {children}
    </div>
  );
}

/** A labelled cell in a state grid: the label names the state shown below it. */
export function StateCell({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div className="grid content-start gap-1.5">
      <span className="text-micro font-semibold text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}
