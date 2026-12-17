"use client";

import type { ReactElement } from "react";
import { SegmentedControl, SegmentedControlItem } from "@lazuli/ui";

import { useLocale } from "./locale";

export function LanguageToggle(): ReactElement {
  const { locale, setLocale } = useLocale();
  const english = locale === "en";

  return (
    <div className="flex shrink-0 items-center" translate="no">
      <SegmentedControl
        aria-label={english ? "Language" : "Idioma"}
        size="sm"
        value={locale}
        onValueChange={(language) => {
          if (language === "pt-BR" || language === "en") setLocale(language);
        }}
      >
        <SegmentedControlItem value="pt-BR" aria-label="Português" lang="pt-BR" title="Português">
          PT
        </SegmentedControlItem>
        <SegmentedControlItem value="en" aria-label="English" lang="en" title="English">
          EN
        </SegmentedControlItem>
      </SegmentedControl>
    </div>
  );
}
