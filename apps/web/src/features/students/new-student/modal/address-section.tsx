"use client";

import { Field, Label, SearchSelect } from "@lazuli/ui";
import { useEffect, useRef, type ReactElement, type RefObject } from "react";

import { GoogleAttribution } from "~/features/shared/google-attribution";
import motion from "~/features/shared/form-motion.module.css";
import copyPt from "../../../../i18n/pt";
import { MIN_ADDRESS_QUERY_LENGTH, useAddressLookup, type AddressLookup } from "../address-lookup";
import type { EnrollmentModel } from "../new-student-dialog";
import type { AddressFields } from "../reducer";
import { Row, Section, TextField } from "./fields";
import styles from "./form.module.css";

const EMPTY: AddressFields = {
  street: "",
  number: "",
  complement: "",
  neighborhood: "",
  city: "",
  state: "",
  postalCode: "",
};
const MAX_ADDRESS_LENGTH = 200;
const STATE_LENGTH = 2;
const POSTAL_DIGITS = 8;

const maskState = (text: string): string =>
  text
    .replaceAll(/[^a-z]/giu, "")
    .toUpperCase()
    .slice(0, STATE_LENGTH);
const maskPostalCode = (text: string): string =>
  text
    .replaceAll(/\D/gu, "")
    .slice(0, POSTAL_DIGITS)
    .replace(/^(\d{5})(\d)/u, "$1-$2");

function emptyMessage(lookup: AddressLookup): string {
  if (!lookup.searching) return "";
  return lookup.query.trim().length < MIN_ADDRESS_QUERY_LENGTH
    ? copyPt.typeAtLeastThreeCharactersToSearch
    : copyPt.noAddressFoundFillBelow;
}

function lookupStatus(lookup: AddressLookup): string {
  if (lookup.resolving) return copyPt.loadingAddress;
  if (lookup.failed) return copyPt.searchAddressesUnavailableYouCanFillAddressManually;
  return lookup.message;
}

function StreetSearch({ lookup }: { lookup: AddressLookup }): ReactElement {
  return (
    <div className={styles.s9}>
      <Field name="address.street">
        <Label>{copyPt.postalCodeStreetOrAvenue}</Label>
        <SearchSelect
          disabled={lookup.resolving}
          emptyMessage={emptyMessage(lookup)}
          failed={lookup.failed}
          loading={lookup.loading}
          minQueryLength={1}
          name="address.street"
          onClear={lookup.clearQuery}
          onQueryChange={lookup.changeQuery}
          attribution={lookup.options[0]?.provider === "google" ? <GoogleAttribution /> : undefined}
          onSelect={(option) =>
            void lookup.select(
              option.id,
              lookup.options[0]?.provider === "google" ? option.label : undefined,
            )
          }
          options={lookup.options}
          placeholder={copyPt.enterStreetZipCodeOrPartAddress}
          query={lookup.query}
          showSearchIcon
          size="md"
          value={null}
        />
      </Field>
    </div>
  );
}

type AddressInput = {
  name: string;
  value: string;
  maxLength: number;
  onChange: (value: string) => void;
};

function useAddressDraft(model: EnrollmentModel): {
  root: RefObject<HTMLDivElement | null>;
  lookup: AddressLookup;
  field: (key: keyof AddressFields, mask?: (text: string) => string) => AddressInput;
} {
  const address = model.state.fields.address ?? EMPTY;
  const root = useRef<HTMLDivElement>(null);
  const revision = useRef(0);
  useEffect(
    () => () => {
      revision.current += 1;
    },
    [],
  );
  const change = (next: AddressFields): void => {
    model.setDirty(true);
    model.dispatch({ type: "addressChanged", address: next });
  };
  const lookup = useAddressLookup({
    address,
    onChange: change,
    onBusyChange: model.setAddressPending,
    root,
    revision,
  });
  const field = (key: keyof AddressFields, mask?: (text: string) => string): AddressInput => ({
    name: `address.${key}`,
    value: address[key],
    maxLength: MAX_ADDRESS_LENGTH,
    onChange: (value) => {
      revision.current += 1;
      change({ ...address, [key]: mask ? mask(value) : value });
    },
  });
  return { root, lookup, field };
}

/** The search fills the rest of the address; every field stays open to be typed by hand. */
export function AddressSection({ model }: { model: EnrollmentModel }): ReactElement {
  const { root, lookup, field } = useAddressDraft(model);
  const status = lookupStatus(lookup);
  return (
    <div ref={root}>
      <Section
        note={
          status ? (
            <small className={`${styles.note} ${motion.value}`} key={status} role="status">
              {status}
            </small>
          ) : null
        }
        title={copyPt.address}
      >
        <Row>
          <StreetSearch lookup={lookup} />
          <TextField {...field("number")} label={copyPt.number} placeholder="120" />
        </Row>
        <Row>
          <TextField
            {...field("complement")}
            label={copyPt.addressLine2}
            placeholder={copyPt.apartmentBlock}
          />
          <TextField
            {...field("neighborhood")}
            label={copyPt.neighborhood}
            placeholder={copyPt.eGCentre}
          />
          <TextField {...field("city")} label={copyPt.city} placeholder={copyPt.eGMaceio} />
          <TextField {...field("state", maskState)} label="UF" placeholder="AL" span="s1" />
          <TextField
            {...field("postalCode", maskPostalCode)}
            inputMode="numeric"
            label="CEP"
            placeholder="00000-000"
            span="s2"
          />
        </Row>
      </Section>
    </div>
  );
}
