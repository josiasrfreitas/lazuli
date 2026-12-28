import { z } from "zod";

const addressSearchEnvironmentSchema = z.object({
  AWS_LOCATION_REGION: z.string().min(1).optional(),
  AWS_REGION: z.string().min(1).optional(),
});

export function readAddressSearchRegion(): string {
  const environment = addressSearchEnvironmentSchema.parse(process.env);
  return environment.AWS_LOCATION_REGION ?? environment.AWS_REGION ?? "us-east-2";
}

export function googleMapsEnabled(): boolean {
  return (
    process.env.STORAGE_PROVIDER === "gcs" ||
    (process.env.LAZULI_ENV === "local" && Boolean(process.env.GOOGLE_MAPS_BROWSER_KEY))
  );
}

export function googleBrowserKey(): string {
  return process.env.GOOGLE_MAPS_BROWSER_KEY ?? "";
}
export function quotaProject(): string {
  const project = process.env.GOOGLE_CLOUD_QUOTA_PROJECT;
  if (!project) throw new Error("Missing quota project");
  return project;
}
