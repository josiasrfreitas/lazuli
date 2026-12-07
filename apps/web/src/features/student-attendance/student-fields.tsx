import type { ReactElement } from "react";
import { Check, UserRound } from "lucide-react";
import { Button, Field, FieldError, Input, Label } from "@lazuli/ui";
import type { RouterOutputs } from "@lazuli/api";
type Matches = RouterOutputs["studentAttendance"]["search"];
export function StudentNameField({
  name,
  change,
  error,
  disabled,
  hint,
}: {
  name: string;
  change: (value: string) => void;
  error: string | null;
  disabled: boolean;
  hint?: string | undefined;
}): ReactElement {
  return (
    <Field>
      <Label htmlFor="student-name">Seu nome</Label>
      <Input
        autoFocus
        id="student-name"
        name="studentName"
        value={name}
        onChange={(event) => change(event.target.value)}
        placeholder="Ex.: Ana Beatriz Martins"
        autoComplete="off"
        size="lg"
        maxLength={120}
        disabled={disabled}
        invalid={Boolean(error)}
        aria-describedby={hint ? "student-name-hint" : undefined}
      />
      {hint && (
        <p id="student-name-hint" className="text-caption text-muted-foreground">
          {hint}
        </p>
      )}
      <FieldError match={Boolean(error)}>{error}</FieldError>
    </Field>
  );
}
export function StudentNameChoices({
  matches,
  selected,
  select,
  disabled,
}: {
  matches: Matches;
  selected: string;
  select: (id: string) => void;
  disabled: boolean;
}): ReactElement {
  if (matches.refine)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Há vários nomes parecidos. Digite mais uma parte do seu nome.
      </p>
    );
  if (matches.options.length === 0)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Seu nome não apareceu nesta turma. Confira o nome e o link com o docente.
      </p>
    );
  return (
    <section className="grid gap-3" aria-label="Escolha seu cadastro">
      <p className="text-sm font-medium">
        {matches.exactId ? "Confira seu nome antes de enviar." : "Qual destes é você?"}
      </p>
      <div className="grid gap-2">
        {matches.options.map((person) => (
          <StudentNameChoice
            key={person.id}
            person={person}
            selected={selected}
            select={select}
            disabled={disabled}
          />
        ))}
      </div>
    </section>
  );
}

function StudentNameChoice({
  person,
  selected,
  select,
  disabled,
}: {
  person: Matches["options"][number];
  selected: string;
  select: (id: string) => void;
  disabled: boolean;
}): ReactElement {
  return (
    <div className="grid gap-1">
      <Button
        size="lg"
        type="button"
        className="w-full justify-start"
        variant={person.id === selected ? "primary" : "secondary"}
        aria-pressed={person.id === selected}
        disabled={disabled || person.manualRequired}
        onClick={() => select(person.id)}
      >
        <UserRound aria-hidden="true" />
        <span className="min-w-0 whitespace-normal text-left">
          {person.name}
          {person.phoneHint ? ` · telefone final ${person.phoneHint}` : ""}
        </span>
        {person.id === selected && <Check aria-hidden="true" className="ml-auto" />}
      </Button>
      {person.manualRequired && (
        <p className="text-caption text-muted-foreground">
          Há cadastros iguais. Peça ao docente para identificar e registrar sua presença.
        </p>
      )}
    </div>
  );
}
