"use client";
import { useLayoutEffect, type ReactNode } from "react";

export type ProductArea = "teacher";

/**
 * Scopes an area palette to the whole document. The attribute lives on <html> so portaled
 * dialogs, popovers and toasts inherit the same semantic roles as the page. The inline
 * script applies it before the first paint of a server-rendered page; the effect covers
 * client navigations into the area and removes it when the area unmounts.
 */
export function AreaAttribute({ area }: { area: ProductArea }): ReactNode {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.area = area;
    return () => {
      delete root.dataset.area;
    };
  }, [area]);
  return (
    <script
      dangerouslySetInnerHTML={{
        __html: `document.documentElement.dataset.area=${JSON.stringify(area)};`,
      }}
    />
  );
}
