"use client";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import { Check, ChevronDown, LocateFixed, MapPin, ShieldCheck } from "lucide-react";
import {
  Button,
  Field,
  FieldError,
  FormRow,
  FormSection,
  Input,
  Label,
  SearchSelect,
} from "@lazuli/ui";
import { SchoolLocationMap } from "./location-map";
import { useSchoolAddressSearch, type SchoolAddressSearch } from "./location-search";
import { DEFAULT_RADIUS_METERS, numericValue, type Values } from "./settings-values";
import type { SettingsModel } from "./settings-model";
import styles from "./settings.module.css";

const COMPACT_RADIUS_METERS = 50;
const STANDARD_RADIUS_METERS = 100;
const RADIUS_PRESETS = [COMPACT_RADIUS_METERS, STANDARD_RADIUS_METERS, DEFAULT_RADIUS_METERS];
const MIN_RADIUS = 10;
const MAX_RADIUS = 1000;
const LABELS: Record<Exclude<keyof Values, "addressLabel">, string> = {
  latitude: "Latitude",
  longitude: "Longitude",
  radiusMeters: copyPt.radius,
  maxAccuracyMeters: copyPt.gpsPrecision,
};
const PLACEHOLDERS: Record<Exclude<keyof Values, "addressLabel">, string> = {
  latitude: "Ex.: -9,6000",
  longitude: "Ex.: -35,7500",
  radiusMeters: copyPt.example100,
  maxAccuracyMeters: copyPt.eG50,
};

export function AttendanceSettingsForm({ model }: { model: SettingsModel }): ReactElement {
  const search = useSchoolAddressSearch({
    label: model.fields.addressLabel,
    onSelect: model.setPoint,
    onClear: model.clearPoint,
  });
  const busy = model.save.isPending || model.locating || search.resolving;
  const value = numericValue(model.fields.radiusMeters);
  const radius =
    Number.isInteger(value) && value >= MIN_RADIUS && value <= MAX_RADIUS ? value : null;
  return (
    <form
      ref={model.formRef}
      className={styles.workspace}
      noValidate
      aria-label={copyPt.schoolLocation}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) model.submit();
      }}
    >
      <div className={styles.controls}>
        <header className={styles.introduction}>
          <div className={styles.titleIcon}>
            <MapPin aria-hidden="true" />
          </div>
          <h2>{copyPt.schoolLocation}</h2>
        </header>
        <SchoolAddressField model={model} search={search} busy={busy} />
        <AttendanceAreaFields model={model} radius={radius} busy={busy} />
        <AdvancedSettings model={model} disabled={busy} />
        <div className={styles.applicationNote}>
          <ShieldCheck aria-hidden="true" />
          <p>{copyPt.newFaceToFaceLinksUseThisArea}</p>
        </div>
      </div>
      <SchoolLocationMap
        point={model.point}
        radius={radius}
        disabled={busy}
        onPoint={model.setPoint}
        focusVersion={model.mapFocusVersion}
      />
      <SettingsFooter model={model} busy={busy} />
    </form>
  );
}

function SchoolAddressField({
  model,
  search,
  busy,
}: {
  model: SettingsModel;
  search: SchoolAddressSearch;
  busy: boolean;
}): ReactElement {
  return (
    <FormSection title={copyPt.addressOfTheSchool}>
      <div className={styles.searchRow}>
        <Field name="schoolAddress">
          <Label className="sr-only">{copyPt.findSchoolAddress}</Label>
          <SearchSelect
            size="sm"
            name="schoolAddress"
            placeholder={copyPt.streetNumberAndCity}
            showSearchIcon
            value={search.selected}
            query={search.query}
            options={search.options}
            onQueryChange={search.change}
            onSelect={(option) => void search.select(option)}
            onClear={search.clear}
            minQueryLength={3}
            loading={search.loading}
            failed={search.failed}
            disabled={busy}
            invalid={Boolean(model.errors.latitude)}
            emptyMessage={copyPt.noAddressFoundTryIncludingTheCity}
          />
          <FieldError match={Boolean(search.error || model.errors.latitude)}>
            {search.error || model.errors.latitude}
          </FieldError>
        </Field>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={copyPt.useCurrentLocation}
          title={model.locating ? copyPt.locating : copyPt.useCurrentLocation}
          disabled={busy}
          onClick={() => void model.locate()}
        >
          <LocateFixed aria-hidden="true" />
        </Button>
      </div>
      {model.point && (
        <div className={styles.selectedAddress}>
          <Check aria-hidden="true" />
          <p>{model.fields.addressLabel || copyPt.pointDefinedInTheMap}</p>
        </div>
      )}
      {model.locationError && (
        <p role="alert" className="text-caption text-destructive">
          {model.locationError}
        </p>
      )}
    </FormSection>
  );
}

function AttendanceAreaFields({
  model,
  radius,
  busy,
}: {
  model: SettingsModel;
  radius: number | null;
  busy: boolean;
}): ReactElement {
  return (
    <FormSection title={copyPt.attendanceArea}>
      <div className={styles.areaFields}>
        <SettingInput model={model} name="radiusMeters" disabled={busy} unit="m" />
        <SettingInput model={model} name="maxAccuracyMeters" disabled={busy} unit="m" />
      </div>
      <div className={styles.presets} aria-label={copyPt.lightningSuggestions}>
        {RADIUS_PRESETS.map((preset) => (
          <Button
            type="button"
            variant={radius === preset ? "secondary" : "ghost"}
            aria-pressed={radius === preset}
            size="sm"
            key={preset}
            disabled={busy}
            onClick={() => model.change("radiusMeters", String(preset))}
          >
            {preset} {copyPt.m}
          </Button>
        ))}
      </div>
      <p className="text-caption text-muted-foreground">
        {copyPt.gpsPrecisionErrorMarginAcceptedInStudentLocation}
      </p>
    </FormSection>
  );
}

function SettingsFooter({ model, busy }: { model: SettingsModel; busy: boolean }): ReactElement {
  return (
    <footer className={styles.footer}>
      <div className={styles.feedback} aria-live="polite">
        {model.save.error ? (
          <p role="alert" className="text-caption text-destructive">
            {model.save.error.message}
          </p>
        ) : (
          <SaveFeedback model={model} />
        )}
      </div>
      <div className={styles.footerActions}>
        {model.dirty && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={model.reset}>
            {copyPt.discardChanges}
          </Button>
        )}
        <Button type="submit" size="sm" disabled={busy || !model.dirty}>
          {model.save.isPending ? copyPt.savingEllipsis : copyPt.saveLocation}
        </Button>
      </div>
    </footer>
  );
}

function SaveFeedback({ model }: { model: SettingsModel }): ReactElement {
  if (model.save.isSuccess)
    return (
      <p className="text-caption text-success">
        <Check aria-hidden="true" />
        {copyPt.locationSaved}
      </p>
    );
  return (
    <p className="text-caption text-muted-foreground">
      {model.dirty ? copyPt.changesNotYetSaved : copyPt.adjustThePointAndCheckTheAreaBeforeSaving}
    </p>
  );
}

function AdvancedSettings({
  model,
  disabled,
}: {
  model: SettingsModel;
  disabled: boolean;
}): ReactElement {
  const [expanded, setExpanded] = useState(false);
  const invalid = Boolean(model.errors.latitude || model.errors.longitude);
  return (
    <details
      className={styles.advanced}
      open={expanded || invalid}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>
        {copyPt.advancedOptions}
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className={styles.advancedBody}>
        <FormSection title={copyPt.entryCoordinates}>
          <FormRow>
            <SettingInput model={model} name="latitude" disabled={disabled} />
            <SettingInput model={model} name="longitude" disabled={disabled} />
          </FormRow>
        </FormSection>
      </div>
    </details>
  );
}

function SettingInput({
  model,
  name,
  disabled,
  unit,
}: {
  model: SettingsModel;
  name: Exclude<keyof Values, "addressLabel">;
  disabled: boolean;
  unit?: string;
}): ReactElement {
  return (
    <Field name={name}>
      <Label htmlFor={`school-${name}`}>
        {LABELS[name]}
        {unit && <span className="text-muted-foreground"> ({unit})</span>}
      </Label>
      <Input
        id={`school-${name}`}
        name={name}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        size="sm"
        required
        disabled={disabled}
        placeholder={PLACEHOLDERS[name]}
        value={model.fields[name]}
        invalid={Boolean(model.errors[name])}
        onChange={(event) => model.change(name, event.target.value)}
      />
      <FieldError match={Boolean(model.errors[name])}>{model.errors[name]}</FieldError>
    </Field>
  );
}
