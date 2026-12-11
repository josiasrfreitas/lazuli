/** Color helpers for the design-system page: format computed colors and measure contrast. */

type Rgba = { red: number; green: number; blue: number; alpha: number };

const CHANNEL_MAX = 255;
const HEX_RADIX = 16;
const PERCENT = 100;
const OPAQUE = 1;

// WCAG 2.x relative luminance (sRGB transfer function and channel weights).
const SRGB_LINEAR_LIMIT = 0.039_28;
const SRGB_LINEAR_SLOPE = 12.92;
const SRGB_OFFSET = 0.055;
const SRGB_GAMMA = 2.4;
const RED_WEIGHT = 0.2126;
const GREEN_WEIGHT = 0.7152;
const BLUE_WEIGHT = 0.0722;
const FLARE = 0.05;

function channels(list: string, scale: number): Rgba {
  const [red = 0, green = 0, blue = 0, alpha = OPAQUE] = list
    .split(/[\s,/]+/u)
    .filter(Boolean)
    .map(Number);
  return { red: red * scale, green: green * scale, blue: blue * scale, alpha };
}

/** Parses the `rgb()`, `rgba()` and `color(srgb …)` forms browsers return for computed colors. */
export function parseColor(value: string): Rgba | null {
  const rgb = /^rgba?\(([^)]+)\)$/u.exec(value.trim())?.[1];
  if (rgb) return channels(rgb, 1);
  const srgb = /^color\(srgb ([^)]+)\)$/u.exec(value.trim())?.[1];
  return srgb ? channels(srgb, CHANNEL_MAX) : null;
}

function hexByte(channel: number): string {
  return Math.round(channel).toString(HEX_RADIX).padStart(2, "0");
}

/** `#rrggbb`, with the opacity beside it when the token is translucent. */
export function formatColor(value: string): string {
  const color = parseColor(value);
  if (!color) return value;
  const hex = `#${hexByte(color.red)}${hexByte(color.green)}${hexByte(color.blue)}`;
  return color.alpha < OPAQUE ? `${hex} · ${Math.round(color.alpha * PERCENT)}%` : hex;
}

function linear(channel: number): number {
  const value = channel / CHANNEL_MAX;
  return value <= SRGB_LINEAR_LIMIT
    ? value / SRGB_LINEAR_SLOPE
    : ((value + SRGB_OFFSET) / (1 + SRGB_OFFSET)) ** SRGB_GAMMA;
}

function luminance(color: Rgba): number {
  return (
    RED_WEIGHT * linear(color.red) +
    GREEN_WEIGHT * linear(color.green) +
    BLUE_WEIGHT * linear(color.blue)
  );
}

/** WCAG 2.x contrast ratio between two opaque computed colors. */
export function contrastRatio(foreground: string, background: string): number | null {
  const first = parseColor(foreground);
  const second = parseColor(background);
  if (!first || !second) return null;
  const lighter = Math.max(luminance(first), luminance(second));
  const darker = Math.min(luminance(first), luminance(second));
  return (lighter + FLARE) / (darker + FLARE);
}
