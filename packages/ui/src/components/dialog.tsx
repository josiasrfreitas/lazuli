"use client";
import copyPt from "../i18n/pt.json";
import { forwardRef, type ReactElement, type RefAttributes } from "react";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { cva } from "class-variance-authority";

import { ownSubmit } from "../lib/own-submit";
import { cn } from "../lib/utils";
import { DialogCloseButton } from "./dialog-layout";

export { DialogBody, DialogCloseButton, DialogFooter, DialogHeader } from "./dialog-layout";
export type {
  DialogBodyProps,
  DialogCloseButtonProps,
  DialogFooterProps,
  DialogHeaderProps,
} from "./dialog-layout";

/**
 * A modal dialog root. It supports controlled and uncontrolled open state,
 * focus management, and pointer or keyboard dismissal through Base UI.
 */
export const Dialog = DialogPrimitive.Root;

export type DialogProps<Payload = unknown> = DialogPrimitive.Root.Props<Payload>;

export type DialogTriggerProps<Payload = unknown> = DialogPrimitive.Trigger.Props<Payload>;

interface DialogTriggerComponent {
  <Payload>(props: DialogTriggerProps<Payload> & RefAttributes<HTMLButtonElement>): ReactElement;
}

const DialogTriggerImpl = forwardRef<HTMLButtonElement, DialogTriggerProps>(
  ({ className, ...props }, ref) => (
    <DialogPrimitive.Trigger
      {...props}
      className={cn(className)}
      data-slot="dialog-trigger"
      ref={ref}
    />
  ),
);

DialogTriggerImpl.displayName = "DialogTrigger";

export const DialogTrigger = DialogTriggerImpl as DialogTriggerComponent;

export type DialogPortalProps = DialogPrimitive.Portal.Props;

export const DialogPortal = forwardRef<HTMLDivElement, DialogPortalProps>(
  ({ className, ...props }, ref) => (
    <DialogPrimitive.Portal
      {...props}
      className={cn(className)}
      data-slot="dialog-portal"
      ref={ref}
    />
  ),
);

DialogPortal.displayName = "DialogPortal";

export type DialogBackdropProps = DialogPrimitive.Backdrop.Props;

export const DialogBackdrop = forwardRef<HTMLDivElement, DialogBackdropProps>(
  ({ className, ...props }, ref) => (
    <DialogPrimitive.Backdrop
      {...props}
      className={cn(
        ["fixed inset-0 z-50 bg-overlay backdrop-blur-sm", "lz-dialog-backdrop"],
        className,
      )}
      data-slot="dialog-backdrop"
      ref={ref}
    />
  ),
);

DialogBackdrop.displayName = "DialogBackdrop";

export const dialogContentVariants = cva([
  "fixed inset-x-4 top-1/2 z-50 flex max-h-[calc(100dvh-4rem)] w-auto translate-x-0 -translate-y-1/2 flex-col overflow-hidden",
  // Pedra: a raised surface is tone plus shadow; the edge stays, transparent, so the box keeps
  // its size. The teacher area keeps its outline.
  "rounded-lg border border-transparent teacher:border-border-strong bg-popover p-6 text-popover-foreground shadow-lg outline-none",
  "lz-dialog-popup focus-visible:shadow-focus",
  "md:left-1/2 md:w-full md:max-w-lg md:-translate-x-1/2",
]);

export type DialogContentProps = DialogPrimitive.Popup.Props & {
  /** Subtle fade for compact operational forms that should not scale on entry. */
  motion?: "default" | "subtle";
  /** Accessible name of the built-in close button. */
  closeLabel?: string;
  /** Hides the built-in close button rendered in the top-right corner. */
  showCloseButton?: boolean;
};

export const DialogContent = forwardRef<HTMLDivElement, DialogContentProps>(
  (
    {
      children,
      className,
      closeLabel = copyPt.close,
      showCloseButton = true,
      motion = "default",
      onSubmit,
      ...props
    },
    ref,
  ) => (
    <DialogPrimitive.Popup
      {...props}
      className={cn(dialogContentVariants(), className)}
      data-slot="dialog-content"
      data-motion={motion}
      onSubmit={ownSubmit(onSubmit)}
      ref={ref}
    >
      {showCloseButton ? <DialogCloseButton aria-label={closeLabel} /> : null}
      {children}
    </DialogPrimitive.Popup>
  ),
);

DialogContent.displayName = "DialogContent";

export type DialogTitleProps = DialogPrimitive.Title.Props & {
  /** Larger identity heading for spacious detail dialogs. */
  size?: "md" | "lg";
};

export const DialogTitle = forwardRef<HTMLHeadingElement, DialogTitleProps>(
  ({ className, size = "md", ...props }, ref) => (
    <DialogPrimitive.Title
      {...props}
      className={cn(
        "font-display font-semibold text-heading",
        size === "lg" ? "text-h2 sm:text-h1" : "text-h3",
        className,
      )}
      data-slot="dialog-title"
      ref={ref}
    />
  ),
);

DialogTitle.displayName = "DialogTitle";

export type DialogDescriptionProps = DialogPrimitive.Description.Props;

export const DialogDescription = forwardRef<HTMLParagraphElement, DialogDescriptionProps>(
  ({ className, ...props }, ref) => (
    <DialogPrimitive.Description
      {...props}
      className={cn("text-caption text-muted-foreground", className)}
      data-slot="dialog-description"
      ref={ref}
    />
  ),
);

DialogDescription.displayName = "DialogDescription";

export type DialogCloseProps = DialogPrimitive.Close.Props;

/**
 * Unstyled close control for composition — style comes from the rendered
 * element (e.g. `render={<Button variant="secondary">Cancelar</Button>}`).
 * The dialog's corner "X" is built into `DialogContent`.
 */
export const DialogClose = forwardRef<HTMLButtonElement, DialogCloseProps>(
  ({ className, ...props }, ref) => (
    <DialogPrimitive.Close
      {...props}
      className={cn(className)}
      data-slot="dialog-close"
      ref={ref}
    />
  ),
);

DialogClose.displayName = "DialogClose";
