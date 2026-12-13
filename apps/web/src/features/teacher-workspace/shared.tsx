"use client";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import type { MouseEvent, ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronRight, RefreshCw } from "lucide-react";
import { ToastAlert, Button } from "@lazuli/ui";
import { QueryLoading } from "~/components/query-loading";
import styles from "./workspace.module.css";

export function TeacherPage({
  title,
  description,
  children,
  back,
  onBack,
  actions,
}: {
  title: string;
  description?: string | undefined;
  children: ReactNode;
  back?: string;
  /** Lets a page with unsaved work intercept "Voltar" (call `preventDefault` to stay). */
  onBack?: (event: MouseEvent<HTMLAnchorElement>) => void;
  actions?: ReactNode;
}): ReactJSX.Element {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        {back && (
          <Link
            href={back}
            aria-label={copyPt.back2}
            className={styles.back}
            {...(onBack ? { onClick: onBack } : {})}
          >
            <ArrowLeft className="size-5" aria-hidden="true" />
          </Link>
        )}
        <div className={styles.identity}>
          <div className="min-w-0">
            <h1 className={styles.title}>{title}</h1>
            {description && <p className={styles.description}>{description}</p>}
          </div>
          {actions}
        </div>
      </header>
      {children}
    </div>
  );
}

export function TeacherQueryState({
  pending,
  error,
  retry,
  loading,
  label = copyPt.loading,
}: {
  pending: boolean;
  error: { message: string } | null;
  retry: () => void;
  loading?: ReactNode;
  label?: string;
}): ReactNode {
  if (pending) return loading ?? <QueryLoading label={label} />;
  return error ? (
    <ToastAlert variant="destructive">
      {error.message}
      <Button variant="secondary" onClick={retry}>
        <RefreshCw aria-hidden="true" />
        {copyPt.tryAgain2}
      </Button>
    </ToastAlert>
  ) : null;
}

export function TeacherLinkRow({
  href,
  title,
  children,
  subtitle,
  trailing,
  leading,
}: {
  href: string;
  title: string;
  children?: ReactNode;
  subtitle?: string;
  trailing?: ReactNode;
  leading?: ReactNode;
}): ReactJSX.Element {
  return (
    <Link href={href} className={styles.row}>
      {leading}
      <div className={styles.rowIdentity}>
        <span className={styles.rowTitle}>{title}</span>
        {(children || subtitle) && <div className={styles.rowSubtitle}>{children ?? subtitle}</div>}
      </div>
      {trailing}
      <ChevronRight className={`size-4 ${styles.rowChevron}`} aria-hidden="true" />
    </Link>
  );
}
