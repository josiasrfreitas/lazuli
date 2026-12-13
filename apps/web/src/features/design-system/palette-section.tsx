"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";

import { Badge } from "@lazuli/ui";

import { COLOR_GROUPS, CONTRAST_PAIRS, type ColorGroup, type ContrastPair } from "./color-tokens";
import { contrastRatio, formatColor } from "./color-math";
import { readBackground, readColorPair, useComputedStyle } from "./computed-style";
import { DesignGroup, DesignSection } from "./section";
import styles from "./design-system.module.css";

type Theme = "light" | "dark";

/** Applies a theme's tokens to its subtree, whatever the document theme is. */
function ThemeScope({ theme, children }: { theme: Theme; children: ReactElement }): ReactElement {
  return <span className={theme === "dark" ? "dark contents" : "light contents"}>{children}</span>;
}

function Swatch({ token, theme }: { token: string; theme: Theme }): ReactElement {
  const sample = useComputedStyle<HTMLSpanElement>(readBackground, { "--ds-swatch": token });
  return (
    <span className="flex min-w-0 items-center gap-2">
      <ThemeScope theme={theme}>
        <span
          aria-hidden="true"
          className={`${styles.swatch} size-8 shrink-0 rounded-md border border-border-strong`}
          ref={sample.ref}
        />
      </ThemeScope>
      <code className="truncate font-mono text-micro text-card-foreground">
        {sample.value ? formatColor(sample.value) : "…"}
      </code>
    </span>
  );
}

function PaletteGroup({ group }: { group: ColorGroup }): ReactElement {
  return (
    <DesignGroup title={group.title} note={group.note}>
      <table className="w-full text-left text-caption">
        <thead>
          <tr className="border-b border-border text-micro text-muted-foreground">
            <th className="py-1.5 pr-3 font-semibold" scope="col">
              {copyPt.role}
            </th>
            <th className="w-44 py-1.5 pr-3 font-semibold" scope="col">
              {copyPt.light}
            </th>
            <th className="w-44 py-1.5 font-semibold" scope="col">
              {copyPt.dark}
            </th>
          </tr>
        </thead>
        <tbody>
          {group.roles.map((role) => (
            <tr className="border-b border-border-subtle last:border-b-0" key={role.token}>
              <th className="py-1.5 pr-3 font-normal" scope="row">
                <span className="block text-card-foreground">{role.use}</span>
                <code className="font-mono text-micro text-muted-foreground">--{role.token}</code>
              </th>
              <td className="py-1.5 pr-3">
                <Swatch theme="light" token={role.token} />
              </td>
              <td className="py-1.5">
                <Swatch theme="dark" token={role.token} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </DesignGroup>
  );
}

function PairSample({ pair, theme }: { pair: ContrastPair; theme: Theme }): ReactElement {
  const sample = useComputedStyle<HTMLSpanElement>(readColorPair, {
    "--ds-foreground": pair.foreground,
    "--ds-background": pair.background,
  });
  const [foreground = "", background = ""] = sample.value.split("|");
  const ratio = contrastRatio(foreground, background);
  const passes = ratio !== null && ratio >= pair.minimum;
  return (
    <span className="flex items-center gap-2">
      <ThemeScope theme={theme}>
        <span
          aria-hidden="true"
          className={`${styles.pair} flex h-8 w-14 shrink-0 items-center justify-center gap-1 rounded-md text-control font-semibold`}
          ref={sample.ref}
        >
          {copyPt.aa}
          <span className={`${styles.pairMark} size-2 rounded-full`} />
        </span>
      </ThemeScope>
      <span className="grid justify-items-start gap-0.5">
        <span className="font-mono text-micro text-card-foreground">
          {ratio === null ? "…" : `${ratio.toFixed(2).replace(".", ",")}:1`}
        </span>
        {ratio === null ? null : (
          <Badge variant={passes ? "success" : "destructive"}>
            {passes ? copyPt.pass : copyPt.below}
          </Badge>
        )}
      </span>
    </span>
  );
}

function ContrastPairs(): ReactElement {
  return (
    <DesignGroup
      title={copyPt.mainContrastPairs}
      note="Razão WCAG 2.x calculada no navegador. Texto pede 4,5:1; marcas e contornos, 3:1."
    >
      <table className="w-full text-left text-caption">
        <thead>
          <tr className="border-b border-border text-micro text-muted-foreground">
            <th className="py-1.5 pr-3 font-semibold" scope="col">
              {copyPt.pair}
            </th>
            <th className="w-16 py-1.5 pr-3 font-semibold" scope="col">
              {copyPt.minimum}
            </th>
            <th className="w-44 py-1.5 pr-3 font-semibold" scope="col">
              {copyPt.light}
            </th>
            <th className="w-44 py-1.5 font-semibold" scope="col">
              {copyPt.dark}
            </th>
          </tr>
        </thead>
        <tbody>
          {CONTRAST_PAIRS.map((pair) => (
            <tr
              className="border-b border-border-subtle last:border-b-0"
              key={`${pair.foreground}-${pair.background}`}
            >
              <th className="py-1.5 pr-3 font-normal" scope="row">
                <span className="block text-card-foreground">{pair.label}</span>
                <code className="font-mono text-micro text-muted-foreground">
                  --{pair.foreground} {copyPt.on}
                  {pair.background}
                </code>
              </th>
              <td className="py-1.5 pr-3 font-mono text-micro">
                {pair.minimum.toString().replace(".", ",")}:1
              </td>
              <td className="py-1.5 pr-3">
                <PairSample pair={pair} theme="light" />
              </td>
              <td className="py-1.5">
                <PairSample pair={pair} theme="dark" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </DesignGroup>
  );
}

export function PaletteSection(): ReactElement {
  return (
    <DesignSection
      id="cores"
      title={copyPt.colors}
      description={copyPt.semanticPapersBothThemesReadTokensNeverReferenceColors}
    >
      <div className="grid gap-4 xl:grid-cols-2">
        {COLOR_GROUPS.map((group) => (
          <PaletteGroup group={group} key={group.id} />
        ))}
      </div>
      <ContrastPairs />
    </DesignSection>
  );
}
