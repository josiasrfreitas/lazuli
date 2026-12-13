"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";

import { Button } from "@lazuli/ui";

import {
  readFont,
  readHeight,
  readRadius,
  readWidth,
  useComputedStyle,
  type StyleReader,
} from "./computed-style";
import { DesignGroup, DesignSection } from "./section";
import styles from "./design-system.module.css";

/** Shows the computed value of a style read from its sample. */
function Measured({
  read,
  children,
}: {
  read: StyleReader;
  children: (ref: (node: HTMLElement | null) => void) => ReactElement;
}): ReactElement {
  const sample = useComputedStyle<HTMLElement>(read);
  return (
    <div className="grid content-start gap-1.5">
      {children(sample.ref)}
      <code className="font-mono text-micro text-muted-foreground">{sample.value || "…"}</code>
    </div>
  );
}

const DISPLAY_FAMILY = "Newsreader · --lz-font-display";
const BODY_FAMILY = "Hanken Grotesk · --lz-font-body";

const TYPE_SCALE = [
  {
    name: "h1",
    token: "--lz-text-h1",
    family: DISPLAY_FAMILY,
    className: "font-display text-h1 font-medium tracking-tight",
  },
  {
    name: "h2",
    token: "--lz-text-h2",
    family: DISPLAY_FAMILY,
    className: "font-display text-h2 font-medium",
  },
  {
    name: "h3",
    token: "--lz-text-h3",
    family: DISPLAY_FAMILY,
    className: "font-display text-h3 font-semibold",
  },
  {
    name: "body",
    token: "--lz-text-body",
    family: BODY_FAMILY,
    className: "font-body text-body",
  },
  {
    name: "control",
    token: "--lz-text-control",
    family: BODY_FAMILY,
    className: "font-body text-control font-medium",
  },
  {
    name: "caption",
    token: "--lz-text-caption",
    family: BODY_FAMILY,
    className: "font-body text-caption text-muted-foreground",
  },
  {
    name: "micro",
    token: "--lz-text-micro",
    family: BODY_FAMILY,
    className: "font-body text-micro font-semibold",
  },
] as const;

function TypeScale(): ReactElement {
  return (
    <DesignGroup
      title={copyPt.typographicScale}
      note="Newsreader nos títulos e números de destaque; Hanken Grotesk na interface e nos dados. Tamanho, entrelinha e peso computados ao lado."
    >
      <dl className="grid gap-3">
        {TYPE_SCALE.map((step) => (
          <div
            className="grid items-baseline gap-x-6 gap-y-1 border-b border-border-subtle pb-3 last:border-b-0 last:pb-0 md:grid-cols-4"
            key={step.name}
          >
            <dt className="grid content-start gap-0.5">
              <span className="text-control font-semibold">{step.name}</span>
              <code className="font-mono text-micro text-muted-foreground">{step.token}</code>
              <span className="text-micro text-muted-foreground">{step.family}</span>
            </dt>
            <dd className="md:col-span-3">
              <Measured read={readFont}>
                {(ref) => (
                  <span className={step.className} ref={ref}>
                    {copyPt.anaBeatrizsEnrollmentConfirmedFor20262}
                  </span>
                )}
              </Measured>
            </dd>
          </div>
        ))}
      </dl>
    </DesignGroup>
  );
}

const RADII = [
  { name: "sm", use: copyPt.stampsCheckbox, className: "rounded-sm" },
  { name: "md", use: copyPt.buttonsFields, className: "rounded-md" },
  { name: "lg", use: copyPt.cardsPopover, className: "rounded-lg" },
  { name: "xl", use: copyPt.summaryTrack, className: "rounded-xl" },
  { name: "full", use: copyPt.avatarSwitch, className: "rounded-full" },
] as const;

// Shadows show the token as the browser resolves it: the computed box-shadow lists Tailwind's
// empty ring layers too, which hides the value.
const readShadowSmall: StyleReader = (style) => style.getPropertyValue("--lz-shadow-sm").trim();
const readShadowMedium: StyleReader = (style) => style.getPropertyValue("--lz-shadow-md").trim();
const readShadowLarge: StyleReader = (style) => style.getPropertyValue("--lz-shadow-lg").trim();

const SHADOWS = [
  { name: "sm", use: copyPt.minimumHighlight, className: "shadow-sm", read: readShadowSmall },
  { name: "md", use: copyPt.anchoredMenu, className: "shadow-md", read: readShadowMedium },
  { name: "lg", use: copyPt.popoverDialogueToast, className: "shadow-lg", read: readShadowLarge },
] as const;

const SPACES = [
  { name: "1", className: "w-1" },
  { name: "2", className: "w-2" },
  { name: "3", className: "w-3" },
  { name: "4", className: "w-4" },
  { name: "6", className: "w-6" },
  { name: "8", className: "w-8" },
  { name: "12", className: "w-12" },
] as const;

const CONTROL_HEIGHTS = [
  { name: "control-xs", className: "h-control-xs" },
  { name: "control-sm", className: "h-control-sm" },
  { name: "control-md", className: "h-control-md" },
  { name: "control-lg", className: "h-control-lg" },
] as const;

function ShapeAndDepth(): ReactElement {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <DesignGroup title={copyPt.radii} note="--lz-radius-*">
        <div className="grid grid-cols-5 gap-3">
          {RADII.map((radius) => (
            <Measured key={radius.name} read={readRadius}>
              {(ref) => (
                <div className="grid gap-1">
                  <div
                    className={`${radius.className} size-14 border border-border-strong bg-accent`}
                    ref={ref}
                  />
                  <span className="text-caption font-semibold">{radius.name}</span>
                  <span className="text-micro text-muted-foreground">{radius.use}</span>
                </div>
              )}
            </Measured>
          ))}
        </div>
      </DesignGroup>
      <DesignGroup title={copyPt.shadows} note="Só no que flutua. --lz-shadow-*">
        <div className="grid grid-cols-3 gap-4 rounded-md bg-background p-4">
          {SHADOWS.map((shadow) => (
            <Measured key={shadow.name} read={shadow.read}>
              {(ref) => (
                <div className="grid gap-1">
                  <div className={`${shadow.className} h-14 rounded-lg bg-popover`} ref={ref} />
                  <span className="text-caption font-semibold">{shadow.name}</span>
                  <span className="text-micro text-muted-foreground">{shadow.use}</span>
                </div>
              )}
            </Measured>
          ))}
        </div>
      </DesignGroup>
      <DesignGroup
        title={copyPt.spacing}
        note="Unidade de 4px (--lz-space-unit); classes p-*, gap-*."
      >
        <div className="grid gap-2">
          {SPACES.map((space) => (
            <div className="grid grid-cols-6 items-center gap-3" key={space.name}>
              <span className="text-caption font-semibold">{space.name}</span>
              <Measured read={readWidth}>
                {(ref) => (
                  <div className={`${space.className} h-3 rounded-sm bg-primary`} ref={ref} />
                )}
              </Measured>
            </div>
          ))}
        </div>
      </DesignGroup>
      <DesignGroup title={copyPt.controlHeights} note="--lz-control-*">
        <div className="flex flex-wrap items-end gap-4">
          {CONTROL_HEIGHTS.map((height) => (
            <Measured key={height.name} read={readHeight}>
              {(ref) => (
                <div className="grid gap-1">
                  <div className={`${height.className} w-20 rounded-md bg-accent`} ref={ref} />
                  <span className="text-micro font-semibold">{height.name}</span>
                </div>
              )}
            </Measured>
          ))}
        </div>
      </DesignGroup>
    </div>
  );
}

const FOCUS_SURFACES = [
  { name: "Fundo", token: "--background", className: "bg-background" },
  { name: "Cartão", token: "--card", className: "bg-card" },
  { name: "Elevado", token: "--popover", className: "bg-popover shadow-lg" },
] as const;

function FocusRing(): ReactElement {
  return (
    <div className="grid gap-3">
      <div className="grid gap-0.5">
        <h3 className="text-control font-semibold">{copyPt.focusRing}</h3>
        <p className="text-caption text-muted-foreground">
          {copyPt.doubleRingAGapInTheSurfaceColorFocus}
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {FOCUS_SURFACES.map((surface) => (
          <div
            className={`${surface.className} ${styles.forceFocus} grid justify-items-start gap-3 rounded-lg border border-border p-5`}
            key={surface.name}
          >
            <span className="text-caption font-semibold">
              {surface.name} · <code className="font-mono text-micro">{surface.token}</code>
            </span>
            <div className="flex flex-wrap gap-4">
              <Button>{copyPt.save}</Button>
              <Button variant="secondary">{copyPt.cancel}</Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function FoundationsSection(): ReactElement {
  return (
    <DesignSection
      id="fundamentos"
      title={copyPt.typographyShapeAndFocus}
      description={copyPt.textScaleRaysShadowsSpacingFocusCalculatesEachTheme}
    >
      <TypeScale />
      <ShapeAndDepth />
      <FocusRing />
    </DesignSection>
  );
}
