import * as pulumi from "@pulumi/pulumi";
import { edge } from "./edge.ts";
import { billing } from "./billing.ts";
import { environmentBase } from "./environment.ts";
import { monitoring, notificationChannel } from "./monitoring.ts";
import { shared } from "./shared.ts";

export const environment = pulumi.getStack();
export const project = new pulumi.Config("gcp").require("project");
export const region = new pulumi.Config("gcp").require("region");
if (
  project !== "united-bebop-515312-q5" ||
  region !== "us-central1" ||
  !["edge", "notifications", "billing", "shared", "staging", "prod"].includes(environment)
) {
  throw new Error("Unexpected project, region or stack.");
}
if (environment === "notifications") notificationChannel(project);
if (environment === "billing") billing(project);
if (["shared", "staging", "prod"].includes(environment)) monitoring(project, environment, region);
const base = environment === "shared" ? shared(region) : undefined;
export const network = base?.network ?? "";
export const sqlInstance = base?.sqlInstance ?? "";
export const sqlIp = base?.sqlIp ?? "";
export const serverCa = base?.serverCa ?? "";

const deployed = ["shared", "billing", "edge", "notifications"].includes(environment)
  ? undefined
  : environmentBase(environment, project, region);
export const registry = deployed?.registry ?? "";
export const bucket = deployed?.bucket ?? "";
export const runtimeAccount = deployed?.runtimeAccount ?? "";
export const migrationAccount = deployed?.migrationAccount ?? "";
export const currentImage = deployed?.currentImage ?? "";
export const currentMigrationImage = deployed?.currentMigrationImage ?? "";
export const migrationJob = deployed?.migrationJob ?? "";
export const webService = deployed?.webService ?? "";
export const workerPool = deployed?.workerPool ?? "";
export const workerAccount = deployed?.workerAccount ?? "";
export const dnsRecords = environment === "edge" ? edge(region) : {};
export const stagingWorkerVm =
  environment === "staging" && deployed?.vm
    ? {
        name: deployed.vm.name,
        zone: deployed.vm.zone,
        active: new pulumi.Config().getNumber("workerCount") === 0,
      }
    : "";
export const productionVmName = environment === "prod" ? (deployed?.vm?.name ?? "") : "";
export const productionVmZone = environment === "prod" ? (deployed?.vm?.zone ?? "") : "";
export const productionVmBackend = deployed?.vm?.backend ?? "";
export const appUrl = deployed?.vm?.appUrl ?? "";
export const emailFrom = deployed?.vm?.emailFrom ?? "";
export const optionalSecrets = deployed?.vm?.optionalSecrets ?? [];
export const legacyBuckets = deployed?.vm?.legacyBuckets ?? "";
