import {
  googleSuggestions,
  validateGoogleAddress,
  googleMapCenter,
} from "./address-search/google.js";
export { googleMapsEnabled, googleBrowserKey } from "./address-search/env.js";
import {
  AutocompleteCommand,
  GetPlaceCommand,
  GeoPlacesClient,
  type GetPlaceCommandOutput,
} from "@aws-sdk/client-geo-places";
import { googleMapsEnabled, readAddressSearchRegion } from "./address-search/env.js";

const ADDRESS_SEARCH_TIMEOUT_MS = 5000;
const MAX_LATITUDE = 90;
const MAX_LONGITUDE = 180;

export interface AddressSuggestion {
  provider?: "google";
  id: string;
  label: string;
}

export interface ResolvedAddress {
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  postalCode: string;
}

let client: GeoPlacesClient | undefined;
function places(): GeoPlacesClient {
  client ??= new GeoPlacesClient({
    region: readAddressSearchRegion(),
    maxAttempts: 1,
  });
  return client;
}

export async function searchAddresses(query: string): Promise<AddressSuggestion[]> {
  if (googleMapsEnabled()) return googleSuggestions(query);
  const result = await places().send(
    new AutocompleteCommand({
      QueryText: query,
      Filter: { IncludeCountries: ["BRA"] },
      Language: "pt-BR",
      MaxResults: 5,
    }),
    { abortSignal: AbortSignal.timeout(ADDRESS_SEARCH_TIMEOUT_MS) },
  );
  return (result.ResultItems ?? []).flatMap((item) =>
    item.PlaceId && item.Address?.Label ? [{ id: item.PlaceId, label: item.Address.Label }] : [],
  );
}

/** Suggestions are transient. Return editable address fields for staff review. */
export async function resolveAddress(placeId: string, label?: string): Promise<ResolvedAddress> {
  if (googleMapsEnabled()) return validateGoogleAddress(label ?? "");
  const result = await storedPlace(placeId);
  return toResolvedAddress(result.Address);
}

export async function resolveAddressLocation(placeId: string): Promise<{
  label: string;
  latitude: number;
  longitude: number;
  previewOnly?: boolean;
}> {
  if (googleMapsEnabled()) return googleMapCenter(placeId);
  const result = await storedPlace(placeId);
  const [longitude, latitude] = result.Position ?? [];
  if (
    latitude === undefined ||
    longitude === undefined ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > MAX_LATITUDE ||
    Math.abs(longitude) > MAX_LONGITUDE
  )
    throw new Error("Address coordinates unavailable");
  return { label: result.Address.Label ?? "", latitude, longitude };
}

async function storedPlace(
  placeId: string,
): Promise<GetPlaceCommandOutput & { Address: NonNullable<GetPlaceCommandOutput["Address"]> }> {
  const result = await places().send(
    new GetPlaceCommand({
      PlaceId: placeId,
      Language: "pt-BR",
      IntendedUse: "Storage",
    }),
    { abortSignal: AbortSignal.timeout(ADDRESS_SEARCH_TIMEOUT_MS) },
  );
  const address = result.Address;
  if (!address || address.Country?.Code3 !== "BRA") throw new Error("Address unavailable");
  return { ...result, Address: address };
}

function toResolvedAddress(
  address: NonNullable<GetPlaceCommandOutput["Address"]>,
): ResolvedAddress {
  return {
    street: address.Street ?? "",
    number: address.AddressNumber ?? "",
    complement: "",
    neighborhood: address.District ?? address.SubDistrict ?? "",
    city: address.Locality ?? "",
    state: address.Region?.Code ?? "",
    postalCode: address.PostalCode ?? "",
  };
}
