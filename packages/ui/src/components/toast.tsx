"use client";
import copyPt from "../i18n/pt.json";
import type { ReactNode } from "react";
import { Button } from "./button";
import { Toast } from "@base-ui/react/toast";
import { CircleAlert, CircleCheck, LoaderCircle, TriangleAlert, X } from "lucide-react";

export const toastManager = Toast.createToastManager();
export function ToastProvider({ children }: { children: ReactNode }): ReactNode {
  return (
    <Toast.Provider toastManager={toastManager} timeout={15_000} limit={3}>
      {children}
      <ToastList />
    </Toast.Provider>
  );
}
function ToastList(): ReactNode {
  const { toasts } = Toast.useToastManager();
  return (
    <Toast.Portal>
      <Toast.Viewport
        aria-label={copyPt.notifications}
        className="fixed inset-x-4 bottom-2 z-[100] flex flex-col gap-2 outline-none sm:left-auto sm:w-[min(26.5rem,calc(100vw-2rem))] sm:items-end"
      >
        {toasts.map((toast) => (
          <Toast.Root
            key={toast.id}
            toast={toast}
            swipeDirection={[]}
            className="lz-toast relative rounded-lg sm:min-w-64 sm:max-w-full border border-transparent bg-popover p-3 pr-9 text-popover-foreground shadow-lg data-[limited]:hidden teacher:border-border teacher:data-[type=error]:border-destructive/40 teacher:data-[type=warning]:border-warning/40"
          >
            <Toast.Content>
              <div className="flex items-start gap-3">
                {toast.type === "job-running" && (
                  <LoaderCircle
                    aria-hidden="true"
                    className="mt-0.5 size-5 shrink-0 animate-spin text-interactive"
                  />
                )}
                {toast.type === "job-success" && (
                  <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-success" />
                )}
                {toast.type === "error" && (
                  <CircleAlert
                    aria-hidden="true"
                    className="lz-toast-icon mt-0.5 size-5 shrink-0 text-destructive"
                  />
                )}
                {/* Pedra tells warning from error by shape as well as hue (amber and red are
                    1.01:1 apart in the dark theme); the teacher area keeps the circle. */}
                {toast.type === "warning" && (
                  <>
                    <TriangleAlert
                      aria-hidden="true"
                      className="lz-toast-icon mt-0.5 size-5 shrink-0 text-warning teacher:hidden"
                    />
                    <CircleAlert
                      aria-hidden="true"
                      className="lz-toast-icon mt-0.5 hidden size-5 shrink-0 text-warning teacher:block"
                    />
                  </>
                )}
                {/* A short notice keeps its action on the same line; one that explains itself puts it below. */}
                <div
                  className={
                    toast.description
                      ? "min-w-0"
                      : "flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-2"
                  }
                >
                  <Toast.Title render={<div />} className="text-sm font-medium leading-6" />
                  {toast.description && (
                    <Toast.Description className="mt-1 text-sm leading-relaxed text-muted-foreground" />
                  )}
                  {toast.actionProps && (
                    <div className={toast.description ? "mt-2" : "-my-1 mr-1"}>
                      <Toast.Action
                        render={<Button variant="secondary" size="sm" />}
                        {...toast.actionProps}
                      />
                    </div>
                  )}
                </div>
              </div>
              <Toast.Close
                aria-label={copyPt.closeWarning}
                className="absolute right-2 top-2 rounded-sm p-1 text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                <X className="size-4" />
              </Toast.Close>
            </Toast.Content>
          </Toast.Root>
        ))}
      </Toast.Viewport>
    </Toast.Portal>
  );
}
