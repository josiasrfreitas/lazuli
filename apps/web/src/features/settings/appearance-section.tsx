"use client";
import copyPt from "../../i18n/pt";
import { useSyncExternalStore, useId, type ReactElement, type ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui";

import { useLocale } from "~/i18n/locale";
import { currentTheme, setTheme, watchTheme } from "~/lib/theme";

import styles from "./settings-home.module.css";

/** The server cannot know this browser's theme, so nothing is marked until the page is live. */
function unknownTheme(): null {
  return null;
}

function Row({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div className={styles.row}>
      <div>
        <p className={styles.rowLabel} id={id}>
          {label}
        </p>
        <p className={styles.hint}>{hint}</p>
      </div>
      {children}
    </div>
  );
}

function ThemeChoice(): ReactElement {
  const id = useId();
  const theme = useSyncExternalStore(watchTheme, currentTheme, unknownTheme);
  return (
    <Row hint={copyPt.settingsThemeHint} id={id} label={copyPt.settingsTheme}>
      <SegmentedControl
        aria-labelledby={id}
        onValueChange={(value) => {
          if (value === "light" || value === "dark") setTheme(value);
        }}
        value={theme}
      >
        <SegmentedControlItem className="gap-1.5" value="light">
          <Sun className="size-4" aria-hidden="true" />
          {copyPt.light}
        </SegmentedControlItem>
        <SegmentedControlItem className="gap-1.5" value="dark">
          <Moon className="size-4" aria-hidden="true" />
          {copyPt.dark}
        </SegmentedControlItem>
      </SegmentedControl>
    </Row>
  );
}

function LanguageChoice(): ReactElement {
  const id = useId();
  const { locale, setLocale } = useLocale();
  return (
    <Row hint={copyPt.settingsLanguageHint} id={id} label={copyPt.language}>
      <SegmentedControl
        aria-labelledby={id}
        onValueChange={(value) => {
          if (value === "pt-BR" || value === "en") setLocale(value);
        }}
        translate="no"
        value={locale}
      >
        {/* Each language by its own name, whichever one the screen is in. */}
        <SegmentedControlItem lang="pt-BR" value="pt-BR">
          Português
        </SegmentedControlItem>
        <SegmentedControlItem lang="en" value="en">
          English
        </SegmentedControlItem>
      </SegmentedControl>
    </Row>
  );
}

/** Choices of this browser, applied and kept as soon as they are pressed. */
export function AppearanceSection(): ReactElement {
  return (
    <>
      <h2 className={styles.heading}>{copyPt.settingsAppearance}</h2>
      <p className={styles.hint}>{copyPt.settingsAppearanceHint}</p>
      <div className={`${styles.card} ${styles.rows}`}>
        <ThemeChoice />
        <LanguageChoice />
      </div>
    </>
  );
}
