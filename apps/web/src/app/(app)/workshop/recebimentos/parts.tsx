"use client";
import { useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { ChevronDown, Paperclip, Plus, RotateCcw, UserRoundPlus, X } from "lucide-react";
import {
  Button,
  cn,
  CurrencyInput,
  Field,
  FieldError,
  Input,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SegmentedControl,
  SegmentedControlItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@lazuli/ui";
import { firstTwoNames, formatBRLFromCents as money, formatDateOnlyBR } from "~/lib/format";
import { maskDateBR } from "~/lib/masks";
import { configuredRate, MAX_CARD_TIMES, METHODS, overdue, type Line } from "./model";
import type { Receipt, ReceiveState } from "./use-receive";
import styles from "./recebimentos.module.css";

/** A button with no box: its icon starts exactly at the text margin. */
const PLAIN_TEXT = "text-foreground";

/** The key restarts the entrance, so every changed value visibly settles in place. */
export function Money({
  cents,
  className,
  sign = "",
}: {
  cents: number;
  className?: string | undefined;
  sign?: string;
}): ReactElement {
  return (
    <span key={cents} className={cn(styles.value, "font-numeric", className)}>
      {sign}
      {money(cents)}
    </span>
  );
}

/** Icon-only buttons carry their accessible name; this shows it to who uses the mouse. */
function Tip({ label, children }: { label: string | null; children: ReactElement }): ReactElement {
  if (label === null) return children;
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={children} />
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function Reveal({ open, children }: { open: boolean; children: ReactNode }): ReactElement {
  return (
    <div className={styles.reveal} data-open={open || undefined} inert={!open}>
      <div>{children}</div>
    </div>
  );
}

export function dueText(line: Line): { date: string; late: string | null } {
  const { charge, details } = line;
  const date = formatDateOnlyBR(charge.dueDate);
  if (details.overdueDays <= 0) return { date, late: null };
  return { date, late: `${details.overdueDays} ${details.overdueDays === 1 ? "dia" : "dias"}` };
}

export function DateField({ state }: { state: ReceiveState }): ReactElement {
  return (
    <div className={styles.dateField}>
      <Field>
        <Label>Recebido em</Label>
        <Input
          name="date"
          autoComplete="off"
          placeholder="dd/mm/aaaa"
          inputMode="numeric"
          size="sm"
          className="font-numeric"
          value={state.draft.date}
          invalid={state.dateInvalid}
          onChange={(event) => state.patch({ date: maskDateBR(event.target.value) })}
        />
        {state.dateInvalid && <FieldError match>Informe uma data até hoje.</FieldError>}
      </Field>
    </div>
  );
}

export function MethodField({
  state,
  grid = false,
}: {
  state: ReceiveState;
  grid?: boolean;
}): ReactElement {
  const label = useId();
  const [extra, setExtra] = useState<string[]>([]);
  const options = [...METHODS, ...extra.map((name) => ({ code: name, name }))];
  return (
    <div className={styles.methodField}>
      <span id={label} className={styles.label}>
        Forma
      </span>
      <div className={grid ? styles.methodGrid : styles.methodRow}>
        <SegmentedControl
          size="sm"
          wrap
          aria-labelledby={label}
          value={state.draft.method}
          onValueChange={(method) => {
            if (method) state.patch({ method });
          }}
        >
          {options.map((method) => (
            <SegmentedControlItem key={method.code} value={method.code}>
              {method.name}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        <NewMethod
          onAdd={(name) => {
            setExtra((now) => [...now, name]);
            state.patch({ method: name });
          }}
        />
      </div>
    </div>
  );
}

function NewMethod({ onAdd }: { onAdd: (name: string) => void }): ReactElement {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button type="button" size="sm" variant="ghost" aria-label="Outra forma" />}
      >
        <Plus aria-hidden /> Outra
      </PopoverTrigger>
      <PopoverContent size="sm" align="end" showArrow={false}>
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!name.trim()) return;
            onAdd(name.trim());
            setName("");
            setOpen(false);
          }}
        >
          <Field>
            <Label>Outra forma de pagamento</Label>
            <Input
              name="paymentMethodName"
              autoComplete="off"
              size="sm"
              placeholder="Transferência"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Button type="submit" size="sm">
            Adicionar
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

/** Every card receipt says in how many times; the fee only exists when there are books in it. */
export function CardTerms({
  receipt,
  state,
}: {
  receipt: Receipt;
  state: ReceiveState;
}): ReactElement {
  const charged = receipt.receivedCents + receipt.feeCents;
  return (
    <div className={styles.card}>
      <div className={styles.cardFields}>
        <TimesField receipt={receipt} state={state} chargedCents={charged} />
        {receipt.feeBaseCents > 0 && <FeeField receipt={receipt} state={state} />}
      </div>
      <p className={styles.cardNote}>
        <FeeNote receipt={receipt} />
      </p>
    </div>
  );
}

function FeeField({ receipt, state }: { receipt: Receipt; state: ReceiveState }): ReactElement {
  const { card } = receipt;
  return (
    <div className={styles.pctField}>
      <Field>
        <Label>Taxa do cartão</Label>
        <div className={styles.pctInput}>
          <Input
            name={`card-fee-${receipt.id}`}
            autoComplete="off"
            inputMode="decimal"
            placeholder="10"
            size="sm"
            className="font-numeric"
            value={card.pctText}
            invalid={receipt.feeInvalid}
            onChange={(event) =>
              state.setCard(receipt.id, { times: card.times, pct: event.target.value })
            }
          />
          <span aria-hidden>%</span>
          {card.source === "edited" && (
            <span className={styles.enter}>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Voltar à taxa configurada"
                onClick={() => state.setCard(receipt.id, { times: card.times, pct: null })}
              >
                <RotateCcw aria-hidden />
              </Button>
            </span>
          )}
        </div>
        {receipt.feeInvalid && <FieldError match>Use de 0 a 99,99%.</FieldError>}
      </Field>
    </div>
  );
}

/** The percentage is taken from what goes on the card, so both ends of the sum are named. */
function FeeNote({ receipt }: { receipt: Receipt }): ReactElement {
  const { card, feeBaseCents, feeCents, receivedCents } = receipt;
  if (feeBaseCents === 0) return <>Mensalidade não tem taxa de cartão.</>;
  if (receipt.feeInvalid) return <>{FEE_SOURCE[card.source]}</>;
  const mixed = feeBaseCents !== receivedCents;
  return (
    <>
      {FEE_SOURCE[card.source]} A operadora desconta {card.pctText}% de{" "}
      {money(feeBaseCents + feeCents)}
      {mixed && " (só os livros)"} e sobram {money(feeBaseCents)}.
    </>
  );
}

const FEE_SOURCE: Record<Receipt["card"]["source"], string> = {
  agreed: "Taxa combinada na matrícula.",
  configured: "Taxa dos Ajustes para este parcelamento.",
  edited: "Taxa alterada só neste pagamento.",
};

export function FeeSplit({
  chargedCents,
  receivedCents,
}: {
  chargedCents: number;
  receivedCents: number;
}): ReactElement {
  return (
    <dl className={styles.split} aria-live="polite">
      <div>
        <dt>Aluno paga</dt>
        <dd>
          <Money cents={chargedCents} />
        </dd>
      </div>
      <div>
        <dt>Escola recebe</dt>
        <dd>
          <Money cents={receivedCents} />
        </dd>
      </div>
    </dl>
  );
}

function TimesField({
  receipt,
  state,
  chargedCents,
}: {
  receipt: Receipt;
  state: ReceiveState;
  chargedCents: number;
}): ReactElement {
  const times = receipt.card.times;
  const label = (count: number): string =>
    count === 1 ? "À vista" : `${count}× de ${money(Math.floor(chargedCents / count))}`;
  return (
    <div className={styles.timesField}>
      <Field>
        <Label>No cartão</Label>
        <Select
          value={String(times)}
          onValueChange={(value) => state.setCard(receipt.id, { times: Number(value), pct: null })}
        >
          <SelectTrigger size="sm" aria-label="Parcelas no cartão">
            <SelectValue>{() => label(times)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {Array.from({ length: MAX_CARD_TIMES }, (_slot, index) => (
              <SelectItem key={index} value={String(index + 1)}>
                {index === 0 ? "À vista" : `${index + 1}×`}
                {receipt.feeBaseCents > 0 &&
                  ` · ${configuredRate(index + 1).toLocaleString("pt-BR")}%`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}

/** Optional facts about the money that came in: quiet until somebody needs them. */
export function ReceiptExtras({
  receipt,
  state,
  compact = false,
}: {
  receipt: Receipt;
  state: ReceiveState;
  compact?: boolean;
}): ReactElement {
  const name = state.draft.thirdParty[receipt.id] ?? "";
  const [asked, setAsked] = useState(name !== "");
  const pix = state.draft.method === "PIX";
  return (
    <div className={cn(styles.extras, compact && styles.extrasCompact)}>
      <div className={styles.extraButtons}>
        <ProofButton receipt={receipt} state={state} compact={compact} />
        {pix && (
          <span className={styles.enter}>
            <ThirdPartyToggle
              asked={asked}
              payer={compact ? receipt.payer : null}
              onToggle={() => {
                if (asked) state.setThirdParty(receipt.id, "");
                setAsked(!asked);
              }}
            />
          </span>
        )}
      </div>
      <Reveal open={pix && asked}>
        <div className={styles.thirdParty}>
          <Field>
            <Label>Quem fez o Pix</Label>
            <Input
              name={`third-party-${receipt.id}`}
              autoComplete="off"
              size="sm"
              placeholder="Nome de quem fez o Pix"
              value={name}
              onChange={(event) => state.setThirdParty(receipt.id, event.target.value)}
            />
          </Field>
        </div>
      </Reveal>
    </div>
  );
}

/** With a payer it is the icon of a group heading, so the name goes to the accessible label. */
function ThirdPartyToggle({
  asked,
  payer,
  onToggle,
}: {
  asked: boolean;
  payer: string | null;
  onToggle: () => void;
}): ReactElement {
  const label = asked ? "Não foi terceiro" : "Pix de terceiro";
  return (
    <Tip label={payer ? label : null}>
      <Button
        type="button"
        size={payer ? "icon-sm" : "inline"}
        variant={payer ? "ghost" : "text"}
        className={cn(!payer && PLAIN_TEXT)}
        aria-expanded={asked}
        aria-label={payer ? `${label}: ${payer}` : undefined}
        onClick={onToggle}
      >
        {asked ? <X aria-hidden /> : <UserRoundPlus aria-hidden />}
        {!payer && label}
      </Button>
    </Tip>
  );
}

function ProofButton({
  receipt,
  state,
  compact,
}: {
  receipt: Receipt;
  state: ReceiveState;
  compact: boolean;
}): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const file = state.draft.proofs[receipt.id];
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        accept="application/pdf,image/jpeg,image/png"
        onChange={(event) => state.setProof(receipt.id, event.target.files?.[0]?.name ?? "")}
      />
      {file ? (
        <span className={styles.proof}>
          <Paperclip aria-hidden />
          <span>{file}</span>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="Remover comprovante"
            onClick={() => state.setProof(receipt.id, "")}
          >
            <X aria-hidden />
          </Button>
        </span>
      ) : (
        <Tip label={compact ? "Anexar comprovante" : null}>
          <Button
            type="button"
            size={compact ? "icon-sm" : "inline"}
            variant={compact ? "ghost" : "text"}
            className={cn(!compact && PLAIN_TEXT)}
            aria-label={compact ? `Anexar comprovante: ${receipt.payer}` : undefined}
            onClick={() => input.current?.click()}
          >
            <Paperclip aria-hidden />
            {!compact && "Anexar comprovante"}
          </Button>
        </Tip>
      )}
    </>
  );
}

export function AmountInput({
  line,
  state,
  hero = false,
}: {
  line: Line;
  state: ReceiveState;
  hero?: boolean;
}): ReactElement {
  const { charge, quote } = line;
  const typed = state.draft.amounts[charge.id];
  return (
    <CurrencyInput
      name={`received-${charge.id}`}
      aria-label={`Valor recebido: ${charge.label}, ${charge.student}`}
      autoComplete="off"
      placeholder="R$ 0,00"
      size="sm"
      className={cn("text-right font-numeric", hero && "font-semibold")}
      value={typed === undefined ? quote.receivedCents : typed}
      invalid={line.invalid}
      onValueChange={(value) => state.setAmount(charge.id, value)}
    />
  );
}

/** Says what the typed amount does to the charge, and nothing when it simply settles it. */
export function AmountEffect({ line }: { line: Line }): ReactElement | null {
  const { quote, invalid } = line;
  if (invalid)
    return (
      <span className={cn(styles.value, "text-destructive")}>
        Até {money(quote.settlementCents)}
      </span>
    );
  if (quote.remainingCents > 0)
    return (
      <span key={quote.remainingCents} className={cn(styles.value, "text-warning")}>
        Faltam {money(quote.remainingCents)}
      </span>
    );
  return null;
}

/** How the amount is made up, in words; zero parts are left out. */
export function Composition({ line }: { line: Line }): ReactElement {
  const { quote } = line;
  return (
    <span>
      <span className="font-numeric">{money(quote.balanceCents)}</span>
      {quote.newInterestCents > 0 && (
        <span className="font-numeric"> + {money(quote.newInterestCents)} de juros</span>
      )}
      {quote.discountCents > 0 && (
        <span className="font-numeric text-success">
          {" "}
          − {money(quote.discountCents)} por pontualidade
        </span>
      )}
    </span>
  );
}

/** Everything that used to stay open on screen: periods, interest already posted, past receipts. */
export function Calculation({ line }: { line: Line }): ReactElement {
  const { charge, details, quote } = line;
  const paid = (charge.payments ?? []).reduce((total, row) => total + row.amountCents, 0);
  return (
    <dl className={styles.calculation}>
      {details.periods.map((period) => (
        <div key={period.from}>
          <dt>
            Juros de {formatDateOnlyBR(period.from)} a {formatDateOnlyBR(period.through)}
          </dt>
          <dd>
            {period.days} dias sobre {money(period.principalCents)}, {details.monthlyPct}% ao mês
          </dd>
        </div>
      ))}
      {details.postedInterestCents > 0 && (
        <div>
          <dt>Juros já lançados</dt>
          <dd>
            {money(details.accruedInterestCents)} acumulados − {money(details.postedInterestCents)}{" "}
            = {money(quote.newInterestCents)}
          </dd>
        </div>
      )}
      {paid > 0 && (
        <div>
          <dt>Já recebido nesta cobrança</dt>
          <dd>{money(paid)}</dd>
        </div>
      )}
      {details.periods.length === 0 && paid === 0 && (
        <div>
          <dt>{overdue(charge) ? "Vencida, sem juros" : "Sem juros"}</dt>
          <dd>{charge.origin === "MATERIAL" ? "Livro não tem juros" : "Dentro do prazo"}</dd>
        </div>
      )}
    </dl>
  );
}

export function DetailToggle({
  open,
  onToggle,
  label,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
  children?: ReactNode;
}): ReactElement {
  const hint = open ? "Fechar detalhes" : "Ver detalhes";
  return (
    <Tip label={children ? null : hint}>
      <Button
        type="button"
        size={children ? "inline" : "icon-sm"}
        variant={children ? "text" : "ghost"}
        className={cn(children && PLAIN_TEXT)}
        aria-expanded={open}
        aria-label={children ? undefined : label}
        onClick={onToggle}
      >
        {children}
        <ChevronDown aria-hidden className={styles.chevron} data-open={open || undefined} />
      </Button>
    </Tip>
  );
}

export const shortStudent = (line: Line): string => firstTwoNames(line.charge.student);
export const onCard = (state: ReceiveState): boolean => state.draft.method === "CREDIT";
