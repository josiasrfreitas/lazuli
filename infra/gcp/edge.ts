import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

const domains = {
  staging: "staging.lazuli.fisklagarto.com.br",
  prod: "lazuli.fisklagarto.com.br",
};

// Retain project-specific authorizations while their DNS records are published.
export function edge() {
  const records: Record<string, pulumi.Output<{ name: string; data: string; type: string }>> = {};
  for (const [env, domain] of Object.entries(domains)) {
    const auth = new gcp.certificatemanager.DnsAuthorization(
      env,
      {
        name: "lazuli-" + env,
        domain,
        location: "global",
        type: "PER_PROJECT_RECORD",
      },
      { protect: true },
    );
    records[env] = auth.dnsResourceRecords.apply(([record]) => {
      if (!record || record.type !== "CNAME") throw new Error("Missing DNS authorization");
      return { name: record.name, data: record.data, type: record.type };
    });
  }
  return records;
}
