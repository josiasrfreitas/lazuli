"use client";
import { useRef, type ReactElement } from "react";
import dynamic from "next/dynamic";
import { Dialog, DialogBackdrop, DialogPortal, DialogTitle, InlineSkeleton } from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import { EnrollmentSurface } from "../new-student/modal/enrollment-surface";
import { useStore, type SheetTarget } from "./store";
import styles from "./sheet.module.css";

const LINES = 10;
const load = (): Promise<typeof import("./sheet")> => import("./sheet");
/** Asked for when the page is idle or the pointer reaches a button that opens it. */
export function preloadSheet(): void {
  void load();
}
const EnrollmentSheet = dynamic(load, { loading: SheetLoading });

/** Opens at once, whatever is still on its way to go inside it. */
export function SheetFrame({ target }: { target: SheetTarget }): ReactElement {
  const { openSheet, saving } = useStore();
  const closer = useRef<() => void>(() => openSheet(null));
  const surface = useRef<HTMLDivElement>(null);
  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next && !saving) closer.current();
      }}
      open
    >
      <DialogPortal>
        <DialogBackdrop />
        <EnrollmentSurface
          initialFocus={() =>
            surface.current?.querySelector<HTMLInputElement>("#mensalidade") ?? null
          }
          ref={surface}
          size="sheet"
        >
          <EnrollmentSheet
            closer={closer}
            key={`${target.mode}:${target.enrollmentId ?? ""}`}
            target={target}
          />
        </EnrollmentSurface>
      </DialogPortal>
    </Dialog>
  );
}

function SheetLoading(): ReactElement {
  return (
    <div aria-busy className={styles.sheet}>
      <div className={styles.rail}>
        <header>
          <DialogTitle>{copyPt.enrollment}</DialogTitle>
        </header>
        <div className={styles.conditions}>
          {Array.from({ length: LINES / 2 }, (_item, index) => (
            <InlineSkeleton className="h-8 w-full" key={index} shape="block" />
          ))}
        </div>
      </div>
      <div className={styles.stage}>
        <div className="grid flex-1 content-start gap-3 p-4">
          {Array.from({ length: LINES }, (_item, index) => (
            <InlineSkeleton className="h-6 w-full" key={index} shape="block" />
          ))}
        </div>
      </div>
    </div>
  );
}
