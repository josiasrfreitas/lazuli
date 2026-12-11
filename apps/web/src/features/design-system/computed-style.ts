"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

/**
 * The design-system page shows what the browser computes from the CSS tokens, never a copy of
 * their values. Samples point a private custom property at a token and read the result back.
 */

function subscribeToTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "data-theme", "data-area"],
  });
  return () => observer.disconnect();
}

function themeSnapshot(): string {
  return document.documentElement.dataset.theme ?? "";
}

function serverThemeSnapshot(): string {
  return "";
}

/** Changes whenever the document theme flips, so samples re-read their computed values. */
export function useThemeKey(): string {
  return useSyncExternalStore(subscribeToTheme, themeSnapshot, serverThemeSnapshot);
}

export type StyleReader = (style: CSSStyleDeclaration) => string;

/**
 * Reads a computed style from the sampled element after mount and after every theme change.
 * `variables` maps private custom properties to the tokens they sample, e.g.
 * `{ "--ds-swatch": "primary" }` sets `--ds-swatch: var(--primary)` on the element.
 */
export function useComputedStyle<T extends HTMLElement>(
  read: StyleReader,
  variables: Readonly<Record<string, string>> = NO_VARIABLES,
): { ref: (node: T | null) => void; value: string } {
  const [node, setNode] = useState<T | null>(null);
  const [value, setValue] = useState("");
  const theme = useThemeKey();
  const variableKey = JSON.stringify(variables);

  const ref = useCallback(
    (element: T | null) => {
      if (element) {
        const entries = Object.entries(JSON.parse(variableKey) as Record<string, string>);
        for (const [property, token] of entries) {
          element.style.setProperty(property, `var(--${token})`);
        }
      }
      setNode(element);
    },
    [variableKey],
  );

  useEffect(() => {
    if (!node) return;
    const frame = requestAnimationFrame(() => setValue(read(getComputedStyle(node))));
    return () => cancelAnimationFrame(frame);
  }, [node, read, theme]);

  return { ref, value };
}

const NO_VARIABLES: Readonly<Record<string, string>> = {};

export const readBackground: StyleReader = (style) => style.backgroundColor;
export const readColorPair: StyleReader = (style) => `${style.color}|${style.backgroundColor}`;
export const readRadius: StyleReader = (style) => style.borderTopLeftRadius;
export const readWidth: StyleReader = (style) => style.width;
export const readHeight: StyleReader = (style) => style.height;
export const readFont: StyleReader = (style) =>
  `${style.fontSize} / ${style.lineHeight} · ${style.fontWeight}`;
