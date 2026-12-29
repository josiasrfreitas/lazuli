"use client";
import { useRef, type ReactElement } from "react";
import dynamic from "next/dynamic";
import { Dialog, DialogBackdrop, DialogPortal } from "@lazuli/ui";
import copyPt from "../../../i18n/pt";
import { EnrollmentSurface } from "../new-student/modal/enrollment-surface";
import { SheetLoading } from "./sheet-loading";
import { useStore, type SheetTarget } from "./store";

const load = (): Promise<typeof import("./sheet")> => import("./sheet");
/** Asked for when the page is idle or the pointer reaches a button that opens it. */
export function preloadSheet(): void {
  void load();
}
const EnrollmentSheet = dynamic(load, { loading: () => <SheetLoading /> });
const ContractSheet = dynamic(() => import("./sheet-contract"), {
  loading: () => <SheetLoading title={copyPt.editContract} />,
});

/** Opens at once, whatever is still on its way to go inside it. */
export function SheetFrame({ target }: { target: SheetTarget }): ReactElement {
  const { openSheet, saving } = useStore();
  const closer = useRef<() => void>(() => openSheet(null));
  // Another way to fill the same sheet: the one of a contract that already exists.
  const Sheet = target.mode === "fix" ? ContractSheet : EnrollmentSheet;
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
          <Sheet
            closer={closer}
            key={`${target.mode}:${target.enrollmentId ?? ""}`}
            target={target}
          />
        </EnrollmentSurface>
      </DialogPortal>
    </Dialog>
  );
}
