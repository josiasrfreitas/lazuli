"use client";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { ArrowLeft, Trash2 } from "lucide-react";
import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
} from "@lazuli/ui";

export type DiscardCopy = {
  title: string;
  description: string;
  consequence: string;
  discard: string;
  keep: string;
};

const DEFAULT_COPY: DiscardCopy = {
  title: copyPt.discardChangesQuestion,
  description: copyPt.theCompletedOrChangedDataHasYetBeenSaved,
  consequence: copyPt.ifYouCloseNowTheseChangesWillBeLost,
  discard: copyPt.discardAndClose,
  keep: copyPt.keepFilling,
};

export function DiscardRegistrationDialog({
  onKeep,
  onDiscard,
  copy = DEFAULT_COPY,
}: {
  onKeep: () => void;
  onDiscard: () => void;
  copy?: DiscardCopy;
}): ReactJSX.Element {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onKeep();
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent className="md:max-w-lg">
          <DialogHeader>
            <DialogTitle>{copy.title}</DialogTitle>
            <DialogDescription>{copy.description}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <p className="py-3 text-sm">{copy.consequence}</p>
          </DialogBody>
          <DialogFooter>
            <Button variant="destructive" onClick={onDiscard}>
              <Trash2 />
              {copy.discard}
            </Button>
            <Button onClick={onKeep}>
              <ArrowLeft />
              {copy.keep}
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}
