import copyPt from "../../../i18n/pt";
import { useEffect, useRef, type ReactElement } from "react";
import { Field, FormRow, FormSection, Input, Label, SearchSelect } from "@lazuli/ui";
import { MIN_ADDRESS_QUERY_LENGTH, useAddressLookup, type AddressLookup } from "./address-lookup";
import type { AddressFields } from "./reducer";

const EMPTY: AddressFields = {
  street: "",
  number: "",
  complement: "",
  neighborhood: "",
  city: "",
  state: "",
  postalCode: "",
};
const FIELDS = {
  street: [copyPt.streetOrAvenue, copyPt.eGRuaDasFlores],
  number: [copyPt.number, "Ex.: 120 ou s/n"],
  complement: [copyPt.addressLine2, copyPt.eGAppropriation201BlockB],
  neighborhood: [copyPt.neighborhood, copyPt.eGCentre],
  city: [copyPt.city, copyPt.eGMaceio],
  state: ["UF", copyPt.eGAl],
  postalCode: ["CEP", "00000-000"],
} as const;
const POSTAL_CODE_LENGTH = 8;
const MAX_POSTAL_INPUT_LENGTH = 9;
const MAX_ADDRESS_LENGTH = 200;

function fieldLimit(name: keyof AddressFields): number {
  if (name === "state") return 2;
  if (name === "postalCode") return MAX_POSTAL_INPUT_LENGTH;
  return MAX_ADDRESS_LENGTH;
}

function normalizeAddressField(name: keyof AddressFields, text: string): string {
  if (name === "state") return text.replaceAll(/[^a-z]/gi, "").toUpperCase();
  if (name === "postalCode")
    return text
      .replaceAll(/\D/g, "")
      .slice(0, POSTAL_CODE_LENGTH)
      .replaceAll(/^(\d{5})(\d)/g, "$1-$2");
  return text;
}

function AddressField({
  name,
  address,
  onChange,
}: {
  name: keyof AddressFields;
  address: AddressFields;
  onChange: (value: AddressFields) => void;
}): ReactElement {
  return (
    <Field name={`address.${name}`}>
      <Label>{FIELDS[name][0]}</Label>
      <Input
        size="sm"
        name={`address.${name}`}
        autoComplete="off"
        placeholder={FIELDS[name][1]}
        value={address[name]}
        maxLength={fieldLimit(name)}
        inputMode={name === "postalCode" ? "numeric" : "text"}
        onChange={(event) =>
          onChange({ ...address, [name]: normalizeAddressField(name, event.target.value) })
        }
      />
    </Field>
  );
}

export function AddressStep({
  value,
  onChange,
  onBusyChange,
}: {
  onBusyChange: (busy: boolean) => void;
  value: AddressFields | undefined;
  onChange: (value: AddressFields) => void;
}): ReactElement {
  const address = value ?? EMPTY;
  const root = useRef<HTMLDivElement>(null);
  const revision = useRef(0);
  useEffect(() => {
    root.current?.querySelector<HTMLInputElement>('input[name="address.street"]')?.focus();
    return () => {
      revision.current += 1;
    };
  }, []);
  const lookup = useAddressLookup({ address, onChange, onBusyChange, root, revision });
  function changeField(next: AddressFields): void {
    revision.current += 1;
    onChange(next);
  }
  return (
    <div ref={root} className="grid gap-4">
      <FormSection
        title={copyPt.studentAddress}
        description={copyPt.searchZipCodeStreetNeighborhoodCityAlsoFillManually}
      >
        <AddressSearchRow address={address} lookup={lookup} onChange={changeField} />
        <AddressStatus lookup={lookup} />
        <AddressManualFields address={address} onChange={changeField} />
      </FormSection>
    </div>
  );
}

function AddressSearchRow({
  address,
  lookup,
  onChange,
}: {
  address: AddressFields;
  lookup: AddressLookup;
  onChange: (value: AddressFields) => void;
}): ReactElement {
  return (
    <FormRow className="sm:grid-cols-[minmax(0,1fr)_10rem]">
      <Field name="address.street">
        <Label>{copyPt.streetOrAvenue}</Label>
        <SearchSelect
          name="address.street"
          placeholder={copyPt.enterStreetZipCodeOrPartAddress}
          value={null}
          query={lookup.query}
          options={lookup.options}
          minQueryLength={1}
          loading={lookup.loading}
          failed={lookup.failed}
          disabled={lookup.resolving}
          emptyMessage={emptyAddressMessage(lookup)}
          onQueryChange={lookup.changeQuery}
          onSelect={(option) => {
            void lookup.select(option.id);
          }}
          onClear={lookup.clearQuery}
        />
      </Field>
      <AddressField name="number" address={address} onChange={onChange} />
    </FormRow>
  );
}

function emptyAddressMessage(lookup: AddressLookup): string {
  if (!lookup.searching) return "";
  return lookup.query.trim().length < MIN_ADDRESS_QUERY_LENGTH
    ? copyPt.typeAtLeastThreeCharactersToSearch
    : copyPt.noAddressFoundFillBelow;
}

function AddressStatus({ lookup }: { lookup: AddressLookup }): ReactElement {
  return (
    <>
      {lookup.resolving && (
        <p role="status" className="text-caption text-muted-foreground">
          {copyPt.loadingAddress}
        </p>
      )}
      {lookup.failed && (
        <p role="status" className="text-caption text-muted-foreground">
          {copyPt.searchAddressesUnavailableYouCanFillAddressManually}
        </p>
      )}
      {lookup.message && (
        <p role="status" className="text-caption">
          {lookup.message}
        </p>
      )}
    </>
  );
}

function AddressManualFields({
  address,
  onChange,
}: {
  address: AddressFields;
  onChange: (value: AddressFields) => void;
}): ReactElement {
  return (
    <>
      <FormRow columns={2}>
        <AddressField name="complement" address={address} onChange={onChange} />
        <AddressField name="neighborhood" address={address} onChange={onChange} />
      </FormRow>
      <FormRow className="sm:grid-cols-[minmax(0,1fr)_5rem_9rem]">
        <AddressField name="city" address={address} onChange={onChange} />
        <AddressField name="state" address={address} onChange={onChange} />
        <AddressField name="postalCode" address={address} onChange={onChange} />
      </FormRow>
    </>
  );
}
