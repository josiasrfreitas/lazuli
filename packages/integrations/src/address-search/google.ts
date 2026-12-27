import { quotaProject } from "./env.js";
import { GoogleAuth } from "google-auth-library";
import type { AddressSuggestion, ResolvedAddress } from "../address-search.js";

const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
const places = "https://places.googleapis.com/v1/places";
const TIMEOUT_MS = 5000;

async function request<T>(
  url: string,
  { fields, data }: { fields: string; data?: object },
): Promise<T> {
  try {
    const project = quotaProject();
    const response = await auth.request<T>({
      url,
      method: data ? "POST" : "GET",
      ...(data ? { data } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      retry: false,
      headers: { "X-Goog-User-Project": project, "X-Goog-FieldMask": fields },
    });
    return response.data;
  } catch {
    // Do not expose addresses, access tokens or the provider request to telemetry.
    throw new Error("Address lookup unavailable");
  }
}

interface Suggestions {
  suggestions?: { placePrediction?: { placeId?: string; text?: { text?: string } } }[];
}

export async function googleSuggestions(query: string): Promise<AddressSuggestion[]> {
  const result = await request<Suggestions>(places + ":autocomplete", {
    fields: "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text",
    data: {
      input: query,
      languageCode: "pt-BR",
      regionCode: "BR",
      includedRegionCodes: ["br"],
      includedPrimaryTypes: [
        "street_address",
        "route",
        "postal_code",
        "locality",
        "sublocality_level_1",
      ],
    },
  });
  return (result.suggestions ?? []).flatMap(({ placePrediction }) => {
    const id = placePrediction?.placeId;
    const label = placePrediction?.text?.text;
    return id && label ? [{ id, label, provider: "google" as const }] : [];
  });
}

interface ValidatedAddress {
  postalAddress?: {
    regionCode?: string;
    postalCode?: string;
    locality?: string;
    administrativeArea?: string;
    sublocality?: string;
  };
  addressComponents?: { componentType?: string; componentName?: { text?: string } }[];
}

/** Only populate editable fields. No provider identifiers, verdicts or inferred coordinates. */
export function googleAddress(address: ValidatedAddress): ResolvedAddress {
  const postal = address.postalAddress;
  if (postal?.regionCode !== "BR") throw new Error("Address unavailable");
  const component = (type: string): string =>
    address.addressComponents?.find((part) => part.componentType === type)?.componentName?.text ??
    "";
  const state = postal.administrativeArea ?? "";
  return {
    street: component("route"),
    number: component("street_number"),
    complement: "",
    neighborhood:
      postal.sublocality || component("sublocality_level_1") || component("neighborhood"),
    city: postal.locality || component("administrative_area_level_2") || component("locality"),
    state: /^[A-Z]{2}$/u.test(state) ? state : "",
    postalCode: (postal.postalCode ?? "").replace(/^(\d{5})(\d{3})$/u, "$1-$2"),
  };
}

export async function validateGoogleAddress(label: string): Promise<ResolvedAddress> {
  if (!label) throw new Error("Missing selected address");
  const response = await request<{ result?: { address?: ValidatedAddress } }>(
    "https://addressvalidation.googleapis.com/v1:validateAddress",
    {
      fields: "result.address.postalAddress,result.address.addressComponents",
      data: { address: { regionCode: "BR", addressLines: [label] } },
    },
  );
  return googleAddress(response.result?.address ?? {});
}

interface SchoolPlace {
  location?: { latitude?: number; longitude?: number };
  addressComponents?: { types?: string[]; shortText?: string }[];
}

export async function googleMapCenter(
  placeId: string,
): Promise<{ latitude: number; longitude: number; label: string; previewOnly: true }> {
  if (!/^[a-zA-Z0-9_-]+$/u.test(placeId)) throw new Error("Invalid place ID");
  const result = await request<SchoolPlace>(
    places + "/" + placeId + "?languageCode=pt-BR&regionCode=BR",
    { fields: "location,addressComponents" },
  );
  const { latitude, longitude } = result.location ?? {};
  const country = result.addressComponents?.find((item) => item.types?.includes("country"));
  if (country?.shortText !== "BR" || typeof latitude !== "number" || typeof longitude !== "number")
    throw new Error("Address coordinates unavailable");
  return { latitude, longitude, label: "", previewOnly: true as const };
}
