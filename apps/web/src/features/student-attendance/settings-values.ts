import copyPt from "../../i18n/pt";
import type { RouterOutputs } from "@lazuli/api";
import { attendanceSettingsSchema } from "@lazuli/validators";

export type Settings = RouterOutputs["studentAttendance"]["settings"];
export type SchoolPoint = { latitude: number; longitude: number };
export type Values = {
  addressLabel: string;
  latitude: string;
  longitude: string;
  radiusMeters: string;
  maxAccuracyMeters: string;
};
export type SettingsErrors = Partial<Record<keyof Values, string>>;
export const DEFAULT_RADIUS_METERS = 200;
const MAX_LATITUDE = 90;
const MAX_LONGITUDE = 180;

export function settingsValues(initial: Settings): Values {
  if (!initial) {
    return {
      addressLabel: "",
      latitude: "",
      longitude: "",
      radiusMeters: String(DEFAULT_RADIUS_METERS),
      maxAccuracyMeters: "",
    };
  }
  return {
    addressLabel: initial.addressLabel ?? "",
    latitude: String(initial.latitude),
    longitude: String(initial.longitude),
    radiusMeters: String(initial.radiusMeters),
    maxAccuracyMeters: String(initial.maxAccuracyMeters),
  };
}

export function numericValue(value: string): number {
  const text = value.trim().replace(",", ".");
  return text && /^-?\d+(?:\.\d+)?$/u.test(text) ? Number(text) : Number.NaN;
}

export function settingsPoint(values: Values): SchoolPoint | null {
  const latitude = numericValue(values.latitude);
  const longitude = numericValue(values.longitude);
  if (
    !Number.isFinite(latitude) ||
    Math.abs(latitude) > MAX_LATITUDE ||
    !Number.isFinite(longitude) ||
    Math.abs(longitude) > MAX_LONGITUDE
  )
    return null;
  return { latitude, longitude };
}

export function validateLocation(
  values: Values,
):
  | { values: ReturnType<typeof attendanceSettingsSchema.parse>; errors: null }
  | { values: null; errors: SettingsErrors } {
  const result = attendanceSettingsSchema.safeParse({
    addressLabel: values.addressLabel.trim() || null,
    latitude: numericValue(values.latitude),
    longitude: numericValue(values.longitude),
    radiusMeters: numericValue(values.radiusMeters),
    maxAccuracyMeters: numericValue(values.maxAccuracyMeters),
  });
  if (result.success) return { values: result.data, errors: null };
  const messages: Record<keyof Values, string> = {
    addressLabel: copyPt.useAnAddressWithUpTo500Characters,
    latitude: copyPt.chooseAddressMarkMapOrReportValidLatitude,
    longitude: copyPt.enterALongitudeBetween180And180,
    radiusMeters: copyPt.enterEntireRadiusBetween101000Meters,
    maxAccuracyMeters: copyPt.enterAboutAPrecisionBetween5And500Meters,
  };
  const errors: SettingsErrors = {};
  for (const issue of result.error.issues) {
    const name = issue.path[0] as keyof Values;
    errors[name] = messages[name];
  }
  return { values: null, errors };
}
