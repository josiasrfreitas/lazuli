"use client";

import type { ReactElement } from "react";
import { MoreHorizontal, Plus } from "lucide-react";

import { Avatar, Badge, Button, type AvatarSize, type BadgeVariant } from "@lazuli/ui";

import { DesignGroup, DesignSection, StateCell } from "./section";
import styles from "./design-system.module.css";

const BUTTON_VARIANTS = [
  { variant: "primary", label: "Salvar" },
  { variant: "secondary", label: "Cancelar" },
  { variant: "ghost", label: "Ver detalhes" },
  { variant: "text", label: "Opções avançadas" },
  { variant: "link", label: "Abrir ficha" },
  { variant: "destructive", label: "Excluir" },
  { variant: "destructive-ghost", label: "Remover" },
  { variant: "destructive-outline", label: "Cancelar matrícula" },
  { variant: "success", label: "Confirmar" },
  { variant: "warning", label: "Revisar" },
  { variant: "info", label: "Saiba mais" },
] as const;

const BUTTON_SIZES = ["sm", "md", "lg"] as const;
const ICON_SIZES = ["icon-sm", "icon-md", "icon-lg"] as const;

function ButtonVariants(): ReactElement {
  return (
    <DesignGroup
      title="Botão · variantes e estados"
      note="Uma ação principal por contexto. Foco aplicado pela página para comparar; Tab mostra o real."
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-160 text-left text-caption">
          <thead>
            <tr className="border-b border-border text-micro text-muted-foreground">
              <th className="py-1.5 pr-3 font-semibold" scope="col">
                Variante
              </th>
              <th className="py-1.5 pr-3 font-semibold" scope="col">
                Normal
              </th>
              <th className="py-1.5 pr-3 font-semibold" scope="col">
                Foco
              </th>
              <th className="py-1.5 font-semibold" scope="col">
                Desabilitado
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
    <DesignGroup title="Botão · tamanhos" note="sm 32px, md 40px, lg 48px; ícone com aria-label.">
      <div className="flex flex-wrap items-end gap-6">
        {BUTTON_SIZES.map((size) => (
          <StateCell key={size} label={size}>
            <Button size={size}>
              <Plus aria-hidden="true" />
              Nova turma
            </Button>
          </StateCell>
        ))}
        {ICON_SIZES.map((size) => (
          <StateCell key={size} label={size}>
            <Button aria-label="Mais ações" size={size} variant="secondary">
              <MoreHorizontal aria-hidden="true" />
            </Button>
          </StateCell>
        ))}
        <StateCell label="inline">
          <Button size="inline" variant="link">
            Ver histórico
          </Button>
        </StateCell>
        <StateCell label="carregando">
          <Button loading>Salvar</Button>
        </StateCell>
      </div>
    </DesignGroup>
  );
}

const BADGES: ReadonlyArray<{ variant: BadgeVariant; label: string }> = [
  { variant: "neutral", label: "Rascunho" },
  { variant: "success", label: "Pago" },
  { variant: "warning", label: "Em aberto" },
  { variant: "destructive", label: "Atrasado" },
  { variant: "info", label: "Experimental" },
  { variant: "over-capacity", label: "Acima da capacidade" },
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
      <DesignGroup title="Selo" note="Status é tom e texto, sem fio.">
        <div className="flex flex-wrap gap-2">
          {BADGES.map((badge) => (
            <Badge key={badge.variant} variant={badge.variant}>
              {badge.label}
            </Badge>
          ))}
        </div>
      </DesignGroup>
      <DesignGroup title="Avatar" note="Iniciais com cor estável pela chave da pessoa.">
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
      title="Botões, selos e avatar"
      description="Componentes reais de @lazuli/ui em todas as variantes e tamanhos."
    >
      <ButtonVariants />
      <ButtonSizes />
      <BadgesAndAvatars />
    </DesignSection>
  );
}
