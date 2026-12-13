"use client";
import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import { MoreHorizontal, Plus } from "lucide-react";

import { Avatar, Badge, Button, type AvatarSize, type BadgeVariant } from "@lazuli/ui";

import { DesignGroup, DesignSection, StateCell } from "./section";
import styles from "./design-system.module.css";

const BUTTON_VARIANTS = [
  { variant: "primary", label: copyPt.save },
  { variant: "secondary", label: copyPt.cancel },
  { variant: "ghost", label: copyPt.viewDetails },
  { variant: "text", label: copyPt.advancedOptions },
  { variant: "link", label: copyPt.openChip },
  { variant: "destructive", label: copyPt.delete },
  { variant: "destructive-ghost", label: copyPt.remove },
  { variant: "destructive-outline", label: copyPt.cancelEnrollment },
  { variant: "success", label: copyPt.confirm },
  { variant: "warning", label: copyPt.reviewAction },
  { variant: "info", label: copyPt.learnMore },
] as const;

const BUTTON_SIZES = ["sm", "md", "lg"] as const;
const ICON_SIZES = ["icon-sm", "icon-md", "icon-lg"] as const;

function ButtonVariants(): ReactElement {
  return (
    <DesignGroup
      title={copyPt.buttonVariantsAndStates}
      note="Uma ação principal por contexto. Foco aplicado pela página para comparar; Tab mostra o real."
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-160 text-left text-caption">
          <thead>
            <tr className="border-b border-border text-micro text-muted-foreground">
              <th className="py-1.5 pr-3 font-semibold" scope="col">
                {copyPt.variant}
              </th>
              <th className="py-1.5 pr-3 font-semibold" scope="col">
                {copyPt.normal}
              </th>
              <th className="py-1.5 pr-3 font-semibold" scope="col">
                {copyPt.focus}
              </th>
              <th className="py-1.5 font-semibold" scope="col">
                {copyPt.disabled}
              </th>
            </tr>
          </thead>
          <tbody>
            {BUTTON_VARIANTS.map(({ variant, label }) => (
              <tr className="border-b border-border-subtle last:border-b-0" key={variant}>
                <th className="py-2 pr-3 font-mono text-micro font-normal" scope="row">
                  {variant}
                </th>
                <td className="py-2 pr-3">
                  <Button size={variant === "text" ? "inline" : "md"} variant={variant}>
                    {label}
                  </Button>
                </td>
                <td className={`${styles.forceFocus} py-2 pr-3`}>
                  <Button size={variant === "text" ? "inline" : "md"} variant={variant}>
                    {label}
                  </Button>
                </td>
                <td className="py-2">
                  <Button disabled size={variant === "text" ? "inline" : "md"} variant={variant}>
                    {label}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DesignGroup>
  );
}

function ButtonSizes(): ReactElement {
  return (
    <DesignGroup title={copyPt.buttonSizes} note="sm 32px, md 40px, lg 48px; ícone com aria-label.">
      <div className="flex flex-wrap items-end gap-6">
        {BUTTON_SIZES.map((size) => (
          <StateCell key={size} label={size}>
            <Button size={size}>
              <Plus aria-hidden="true" />
              {copyPt.newClass}
            </Button>
          </StateCell>
        ))}
        {ICON_SIZES.map((size) => (
          <StateCell key={size} label={size}>
            <Button aria-label={copyPt.moreActions} size={size} variant="secondary">
              <MoreHorizontal aria-hidden="true" />
            </Button>
          </StateCell>
        ))}
        <StateCell label={copyPt.inline}>
          <Button size="inline" variant="link">
            {copyPt.viewHistory}
          </Button>
        </StateCell>
        <StateCell label={copyPt.loadingLabel}>
          <Button loading>{copyPt.save}</Button>
        </StateCell>
      </div>
    </DesignGroup>
  );
}

const BADGES: ReadonlyArray<{ variant: BadgeVariant; label: string }> = [
  { variant: "neutral", label: copyPt.draft },
  { variant: "success", label: copyPt.paid },
  { variant: "warning", label: copyPt.outstanding },
  { variant: "destructive", label: copyPt.overdue2 },
  { variant: "info", label: copyPt.trial },
  { variant: "over-capacity", label: copyPt.aboveCapacity },
];

const AVATAR_PEOPLE = [
  { id: "ds-ana", name: "Ana Beatriz Nogueira" },
  { id: "ds-caio", name: "Caio Fernandes" },
  { id: "ds-duda", name: "Duda Martins" },
  { id: "ds-enzo", name: "Enzo Ribeiro Prado" },
  { id: "ds-milena", name: "Milena" },
] as const;

const AVATAR_SIZES: readonly AvatarSize[] = ["sm", "md", "lg"];

function BadgesAndAvatars(): ReactElement {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <DesignGroup title={copyPt.seal} note="Status é tom e texto, sem fio.">
        <div className="flex flex-wrap gap-2">
          {BADGES.map((badge) => (
            <Badge key={badge.variant} variant={badge.variant}>
              {badge.label}
            </Badge>
          ))}
        </div>
      </DesignGroup>
      <DesignGroup title={copyPt.avatar} note="Iniciais com cor estável pela chave da pessoa.">
        <div className="grid gap-3">
          {AVATAR_SIZES.map((size) => (
            <div className="flex items-center gap-3" key={size}>
              <span className="w-6 font-mono text-micro text-muted-foreground">{size}</span>
              {AVATAR_PEOPLE.map((person) => (
                <Avatar colorKey={person.id} key={person.id} name={person.name} size={size} />
              ))}
            </div>
          ))}
        </div>
      </DesignGroup>
    </div>
  );
}

export function ActionsSection(): ReactElement {
  return (
    <DesignSection
      id="acoes"
      title={copyPt.buttonsSealsAndAvatar}
      description={copyPt.actualComponentsFromLazuliUiInEveryVariantAnd}
    >
      <ButtonVariants />
      <ButtonSizes />
      <BadgesAndAvatars />
    </DesignSection>
  );
}
