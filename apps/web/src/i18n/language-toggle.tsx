"use client";

import type { ReactElement } from "react";
import { Button, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";

import { useLocale } from "./locale";

export function LanguageToggle({ compact = false }: { compact?: boolean }): ReactElement {
  const { locale, setLocale } = useLocale();
  const english = locale === "en";
  const action = english ? "Mudar para português" : "Switch to English";

  return (
    <div className="flex shrink-0 items-center" translate="no">
      {compact && (
        <Button
          className="sm:hidden"
          size="icon-compact-responsive"
          variant="ghost"
          aria-label={action}
          title={action}
          lang={english ? "pt-BR" : "en"}
          onClick={() => setLocale(english ? "pt-BR" : "en")}
        >
          {english ? "PT" : "EN"}
        </Button>
      )}
      <SegmentedControl
        aria-label={english ? "Language" : "Idioma"}
        className={compact ? "hidden sm:inline-flex" : undefined}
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
