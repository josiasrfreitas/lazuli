import localFont from "next/font/local";

// Pedra typography (decision 0028). The variable woff2 files live in ./fonts with their OFL
// licences, subset to Latin and Latin Extended (enough for pt-BR), so `next build` needs no
// network and no request leaves for a font CDN at runtime. The variables land on <html>, where
// packages/ui/src/styles/tokens/typography.css reads them into --lz-font-body and
// --lz-font-display. Italic files are real, so the browser never synthesises an oblique.
const hankenGrotesk = localFont({
  src: [
    {
      path: "./fonts/hanken-grotesk/HankenGrotesk-Variable.woff2",
      weight: "100 900",
      style: "normal",
    },
    {
      path: "./fonts/hanken-grotesk/HankenGrotesk-Italic-Variable.woff2",
      weight: "100 900",
      style: "italic",
    },
  ],
  display: "swap",
  // A metric-matched fallback keeps the swap from shifting layout (next/font's default, explicit).
  adjustFontFallback: "Arial",
  fallback: ["Segoe UI", "system-ui", "sans-serif"],
  variable: "--font-hanken-grotesk",
});

const newsreader = localFont({
  src: [
    { path: "./fonts/newsreader/Newsreader-Variable.woff2", weight: "200 800", style: "normal" },
    {
      path: "./fonts/newsreader/Newsreader-Italic-Variable.woff2",
      weight: "200 800",
      style: "italic",
    },
  ],
  display: "swap",
  // Serif metrics for the display face's fallback, so the swap barely moves headings.
  adjustFontFallback: "Times New Roman",
  fallback: ["Georgia", "serif"],
  variable: "--font-newsreader",
});

export const fontVariables = `${hankenGrotesk.variable} ${newsreader.variable}`;
