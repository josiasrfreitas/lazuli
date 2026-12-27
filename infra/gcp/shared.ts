import * as gcp from "@pulumi/gcp";

export function shared(region: string) {
  const network = new gcp.compute.Network(
    "network",
    {
      name: "lazuli-private",
      autoCreateSubnetworks: false,
    },
    { protect: true },
  );
  const range = new gcp.compute.GlobalAddress(
    "sql-range",
    {
      name: "lazuli-sql-range",
      purpose: "VPC_PEERING",
      addressType: "INTERNAL",
      prefixLength: 16,
      network: network.id,
    },
    { protect: true },
  );
  const connection = new gcp.servicenetworking.Connection(
    "sql-connection",
    {
      network: network.id,
      service: "servicenetworking.googleapis.com",
      reservedPeeringRanges: [range.name],
    },
    { protect: true },
  );
  const sql = new gcp.sql.DatabaseInstance(
    "postgres",
    {
      name: "lazuli-postgres",
      region,
      databaseVersion: "POSTGRES_16",
      deletionProtection: true,
      settings: {
        edition: "ENTERPRISE",
        tier: "db-f1-micro",
        availabilityType: "ZONAL",
        diskSize: 10,
        diskType: "PD_SSD",
        diskAutoresize: true,
        deletionProtectionEnabled: true,
        ipConfiguration: {
          ipv4Enabled: false,
          privateNetwork: network.id,
          sslMode: "ENCRYPTED_ONLY",
          serverCaMode: "GOOGLE_MANAGED_INTERNAL_CA",
        },
        backupConfiguration: {
          enabled: true,
          pointInTimeRecoveryEnabled: true,
          transactionLogRetentionDays: 7,
          backupRetentionSettings: { retainedBackups: 7, retentionUnit: "COUNT" },
        },
      },
    },
    { protect: true, dependsOn: [connection] },
  );
  return {
    network: network.id,
    sqlInstance: sql.name,
    sqlIp: sql.privateIpAddress,
    serverCa: sql.serverCaCerts.apply(([ca]) => {
      if (!ca) throw new Error("Missing Cloud SQL server CA.");
      return ca.cert;
    }),
  };
}
