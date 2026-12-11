import { Hanken_Grotesk, Newsreader } from "next/font/google";

// Pedra typography (decision 0028). next/font downloads both families at build time and serves
// them from the app, so no request leaves for a font CDN at runtime. The variables land on <html>,
// where packages/ui/src/styles/tokens/typography.css reads them into --lz-font-body and
// --lz-font-display.
const hankenGrotesk = Hanken_Grotesk({
  subsets: ["latin", "latin-ext"],
  display: "swap",
  variable: "--font-hanken-grotesk",
});

const newsreader = Newsreader({
  subsets: ["latin", "latin-ext"],
  display: "swap",
  axes: ["opsz"],
  variable: "--font-newsreader",
});

export const fontVariables = `${hankenGrotesk.variable} ${newsreader.variable}`;
