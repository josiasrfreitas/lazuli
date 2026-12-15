"use client";
import copyPt from "../../../i18n/pt";
import type { ReactElement, ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import {
  Button,
  type ButtonProps,
  cn,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@lazuli/ui";
import styles from "./payment.module.css";

/** A button with no box: its icon starts exactly at the text margin. */
export function PlainButton(
  props: Omit<ButtonProps, "size" | "variant" | "className">,
): ReactElement {
  return (
    <Button {...props} type="button" size="inline" variant="text" className="text-foreground" />
  );
}

/** The key restarts the entrance, so every changed value visibly settles in place. */
export function Value({
  children,
  className,
}: {
  children: string;
  className?: string | undefined;
}): ReactElement {
  return (
    <span key={children} className={cn(styles.value, "font-numeric", className)}>
      {children}
    </span>
  );
}

export function Reveal({ open, children }: { open: boolean; children: ReactNode }): ReactElement {
  return (
    <div className={styles.reveal} data-open={open || undefined} inert={!open}>
      <div>{children}</div>
    </div>
  );
}

/** Icon-only buttons carry their accessible name; this shows it to who uses the mouse. */
export function Tip({ label, children }: { label: string; children: ReactElement }): ReactElement {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={children} />
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function DetailToggle({
  open,
  onToggle,
  label,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
  children?: ReactNode;
}): ReactElement {
  const chevron = (
    <ChevronDown aria-hidden className={styles.chevron} data-open={open || undefined} />
  );
  if (children)
    return (
      <PlainButton aria-expanded={open} onClick={onToggle}>
        {children}
        {chevron}
      </PlainButton>
    );
  return (
    <Tip label={open ? copyPt.payCloseDetails : copyPt.viewDetails}>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-expanded={open}
        aria-label={label}
        onClick={onToggle}
      >
        {chevron}
      </Button>
    </Tip>
  );
}
