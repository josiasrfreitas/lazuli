import copyPt from "../../../i18n/pt";
import { useState, type ReactElement } from "react";
import { Check } from "lucide-react";
import {
  Field,
  FieldError,
  FormRow,
  FormSection,
  Input,
  Label,
  SegmentedControl,
  SegmentedControlItem,
} from "@lazuli/ui";
import {
  fields,
  type Key,
  type Values,
  maskValue,
  validatedValue,
  requiredKey,
  type Signer,
} from "./contract-draft-logic";

type ChoiceProps = {
  signer: Signer | null;
  hasGuardian: boolean;
  onSelect: (value: Signer) => void;
};
export function SignerChoice({ signer, hasGuardian, onSelect }: ChoiceProps): ReactElement {
  return (
    <FormSection title={copyPt.whoWillSignTheContract} className="gap-2">
      <SegmentedControl
        size="sm"
        contrast="high"
        wrap
        aria-label={copyPt.whoWillSignTheContract}
        value={signer}
        onValueChange={(value) => {
          if (value === "student" || value === "guardian" || value === "other") onSelect(value);
        }}
      >
        <SegmentedControlItem value="student">{copyPt.student}</SegmentedControlItem>
        <SegmentedControlItem value="guardian" disabled={!hasGuardian}>
          {copyPt.guardian}
        </SegmentedControlItem>
        <SegmentedControlItem value="other">{copyPt.someoneElse}</SegmentedControlItem>
      </SegmentedControl>
      {!hasGuardian && (
        <p className="text-caption text-muted-foreground">{copyPt.noGuardianOnFile}</p>
      )}
    </FormSection>
  );
}
type Props = {
  who: Signer;
  title: string;
  absent: Key[];
  values: Values;
  saved: Values;
  pending: Values;
  today: string;
  submitted: boolean;
  onChange: (key: Key, value: string) => void;
  onCommit: (key: Key, value: string) => void;
};
const errors: Values = {
  cpf: copyPt.checkAll11Digits,
  phone: copyPt.enterTheAreaCodeAndPhoneNumber,
  birthDate: copyPt.enterADateBeforeToday,
  email: copyPt.checkTheEmailAddress,
  postalCode: copyPt.enterAll8Digits,
  state: copyPt.useTwoLetters,
};
function inputMode(key: Key): "tel" | "numeric" | "email" | undefined {
  if (key === "phone") return "tel";
  if (key === "email") return "email";
  if (key === "postalCode" || key === "birthDate" || key === "cpf") return "numeric";
  return undefined;
}
function fieldWidth(key: Key): string {
  if (key === "name") return "full";
  if (key === "street" || key === "email") return "wide";
  if (key === "state") return "state";
  if (key === "number") return "number";
  if (key === "city" || key === "complement" || key === "neighborhood") return "half";
  return "regular";
}

function invalidField(
  key: Key,
  {
    value,
    required,
    touched,
    today,
    submitted,
  }: { value: string; required: boolean; touched: boolean; today: string; submitted: boolean },
): boolean {
  return (
    (touched || submitted) &&
    Boolean(value.trim() || (submitted && required)) &&
    !validatedValue(key, { raw: value, today })
  );
}

function errorText(key: Key, needsEither: boolean): string {
  return needsEither && (key === "cpf" || key === "rg")
    ? "CPF ou RG."
    : (errors[key] ?? "Revise este campo.");
}

export function DraftPersonFields({
  who,
  title,
  absent,
  values,
  saved,
  pending,
  today,
  submitted,
  onChange,
  onCommit,
}: Props): ReactElement {
  const [touched, setTouched] = useState<Set<Key>>(new Set());
  const needsDocument = absent.includes("cpf") && absent.includes("rg");
  const needsEither = needsDocument && !values.cpf?.trim() && !values.rg?.trim();
  return (
    <FormSection title={title} className="gap-2">
      {needsDocument && (
        <p className="text-caption text-muted-foreground">
          {copyPt.enterAtLeastOneIdNumberEitherCpfOr}
        </p>
      )}
      {absent.length === 0 && (
        <p className="text-caption text-muted-foreground">{copyPt.registrationComplete}</p>
      )}
      <FormRow className="grid-cols-6 gap-2">
        {absent.map((key) => {
          const { label, placeholder, maxLength } = fields[key];
          const value = saved[key] ?? pending[key] ?? values[key] ?? "";
          const required = requiredKey(key, { absent, values });
          const invalid = invalidField(key, {
            value,
            required,
            touched: touched.has(key),
            today,
            submitted,
          });
          const persisted = Boolean(saved[key]);
          const locked = persisted || Boolean(pending[key]);
          return (
            <Field
              key={key}
              data-width={fieldWidth(key)}
              className="col-span-3 data-[width=full]:col-span-full data-[width=wide]:col-span-6 data-[width=state]:col-span-2 sm:data-[width=wide]:col-span-4 sm:data-[width=state]:col-span-1 sm:data-[width=number]:col-span-2 sm:data-[width=regular]:col-span-2"
            >
              <Label>
                {label}
                {persisted && <Check aria-label={copyPt.saved} className="size-3" />}
              </Label>
              <Input
                size="sm"
                name={who + "-" + key}
                value={key === "rg" ? maskValue(key, value) : value}
                autoComplete="off"
                placeholder={placeholder}
                inputMode={inputMode(key)}
                aria-required={required}
                maxLength={maxLength}
                invalid={invalid}
                readOnly={locked}
                onChange={(event) => onChange(key, maskValue(key, event.target.value))}
                onBlur={() => {
                  setTouched((previous) => new Set(previous).add(key));
                  if (!locked && validatedValue(key, { raw: value, today })) onCommit(key, value);
                }}
              />
              {invalid && <FieldError match>{errorText(key, needsEither)}</FieldError>}
            </Field>
          );
        })}
      </FormRow>
    </FormSection>
  );
}
