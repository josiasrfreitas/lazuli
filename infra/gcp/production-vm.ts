import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

interface Inputs {
  environment: string;
  project: string;
  region: string;
  subnet: gcp.compute.Subnetwork;
  repo: gcp.artifactregistry.Repository;
  app: gcp.serviceaccount.Account;
  consumer: gcp.serviceaccount.Account;
}

// Provision the host only. Deployment and consumer activation are separate operations.
const prepareHost = `#!/bin/bash
set -euo pipefail
# Apply on every boot, even when the host has already been provisioned.
# Avoid catch-up upgrades during school hours after a stopped VM boots.
schedule_apt() {
  install -d -m 0755 "/etc/systemd/system/$1.timer.d"
  cat >"/etc/systemd/system/$1.timer.d/lazuli.conf" <<EOF
[Timer]
OnCalendar=
OnCalendar=*-*-* $2:00 America/Sao_Paulo
RandomizedDelaySec=0
AccuracySec=1min
Persistent=false
EOF
}
schedule_apt apt-daily 04:00
schedule_apt apt-daily-upgrade 04:30
systemctl daemon-reload
systemctl restart apt-daily.timer apt-daily-upgrade.timer
test ! -f /var/lib/lazuli/host-ready || exit 0
export DEBIAN_FRONTEND=noninteractive
apt-get -o Acquire::Retries=3 update
apt-get -o DPkg::Lock::Timeout=180 install -y docker.io docker-compose-v2 python3 iptables curl jq
systemctl enable --now docker
docker compose version
install -d -m 0755 /var/lib/lazuli
touch /var/lib/lazuli/host-ready
`;

export function applicationVm({
  environment,
  project,
  region,
  subnet,
  repo,
  app,
  consumer,
}: Inputs) {
  const config = new pulumi.Config();
  const workerOnly = config.getBoolean("stagingWorkerVm") ?? false;
  if (workerOnly && (environment !== "staging" || config.getBoolean("productionVm")))
    throw new Error("stagingWorkerVm requires the staging stack without productionVm.");
  if (!workerOnly && !config.getBoolean("productionVm")) return;
  if (!workerOnly && environment !== "prod")
    throw new Error("productionVm requires the prod stack.");
  const appUrl = config.require("appUrl");
  if (
    appUrl !==
    (workerOnly ? "https://staging.lazuli.fisklagarto.com.br" : "https://lazuli.fisklagarto.com.br")
  )
    throw new Error("Unexpected VM origin.");

  const domain = new URL(appUrl).hostname;
  const channel = config.get("notificationChannel");
  if (channel) monitorVm(project, domain, channel, workerOnly);

  const name = "lazuli-" + environment + "-vm";
  const host = new gcp.serviceaccount.Account("vm-host", { accountId: name });
  const token = new gcp.projects.IAMCustomRole("vm-token", {
    project,
    roleId: "lazuli_" + environment + "_vm_token",
    title: (workerOnly ? "Lazuli staging" : "Lazuli production") + " VM access token",
    permissions: ["iam.serviceAccounts.getAccessToken"],
  });
  const logWriter = new gcp.projects.IAMCustomRole("vm-logs", {
    project,
    roleId: "lazuli_" + environment + "_vm_logs",
    title: (workerOnly ? "Lazuli staging" : "Lazuli production") + " VM write logs",
    permissions: ["logging.logEntries.create"],
  });
  const permissions = [
    new gcp.projects.IAMMember("vm-logs", {
      project,
      member: host.member,
      role: logWriter.name,
    }),
    new gcp.artifactregistry.RepositoryIamMember("vm-pull", {
      repository: repo.repositoryId,
      location: region,
      member: host.member,
      role: "roles/artifactregistry.reader",
    }),
    ...Object.entries(workerOnly ? { worker: consumer } : { web: app, worker: consumer }).map(
      ([role, account]) =>
        new gcp.serviceaccount.IAMMember("vm-token-" + role, {
          serviceAccountId: account.name,
          role: token.name,
          member: host.member,
        }),
    ),
  ];
  const target = { network: subnet.network, targetServiceAccounts: [host.email] };
  // Promote the existing ephemeral IP in place before changing DNS.
  const directIp = config.get("directHttpsIp");
  const address = directIp
    ? new gcp.compute.Address(
        "vm-direct",
        { name: name + "-direct", region, address: directIp },
        { protect: true },
      )
    : undefined;
  const firewall = [
    ...(address
      ? [
          new gcp.compute.Firewall("vm-direct", {
            ...target,
            name: name + "-direct",
            priority: 900,
            sourceRanges: ["0.0.0.0/0"],
            allows: [{ protocol: "tcp", ports: ["80", "443"] }],
          }),
        ]
      : []),
    new gcp.compute.Firewall("vm-iap", {
      ...target,
      name: name + "-iap",
      priority: 900,
      sourceRanges: ["35.235.240.0/20"],
      allows: [{ protocol: "tcp", ports: ["22"] }],
    }),
    ...(workerOnly
      ? []
      : [
          new gcp.compute.Firewall("vm-web", {
            ...target,
            name: name + "-web",
            priority: 900,
            sourceRanges: ["35.191.0.0/16", "130.211.0.0/22"],
            allows: [{ protocol: "tcp", ports: ["8181"] }],
          }),
        ]),
    new gcp.compute.Firewall("vm-deny", {
      ...target,
      name: name + "-deny",
      priority: 901,
      sourceRanges: ["0.0.0.0/0"],
      denies: [{ protocol: "all" }],
    }),
  ];
  const vm = new gcp.compute.Instance(
    "vm",
    {
      name,
      zone: region + "-a",
      machineType: workerOnly ? "e2-micro" : "e2-medium",
      deletionProtection: true,
      bootDisk: {
        initializeParams: {
          image: "ubuntu-os-cloud/ubuntu-2404-lts-amd64",
          type: workerOnly ? "pd-standard" : "pd-balanced",
          size: 30,
        },
      },
      shieldedInstanceConfig: {
        enableSecureBoot: true,
        enableVtpm: true,
        enableIntegrityMonitoring: true,
      },
      networkInterfaces: [
        { subnetwork: subnet.id, accessConfigs: [address ? { natIp: address.address } : {}] },
      ],
      serviceAccount: { email: host.email, scopes: ["cloud-platform"] },
      metadata: {
        "enable-oslogin": "TRUE",
        "block-project-ssh-keys": "TRUE",
        "serial-port-enable": "FALSE",
        "startup-script": prepareHost,
      },
    },
    { protect: true, dependsOn: [...permissions, ...firewall] },
  );
  const outputs = {
    name: vm.name,
    zone: vm.zone,
    appUrl,
    emailFrom: config.require("emailFrom"),
    optionalSecrets: config.getObject<string[]>("optionalSecrets") ?? [],
    legacyBuckets: config.get("legacyBuckets") ?? "",
  };
  if (workerOnly) return { ...outputs, backend: undefined };
  const group = new gcp.compute.InstanceGroup("vm", {
    name,
    zone: vm.zone,
    instances: [vm.selfLink],
    namedPorts: [{ name: "http", port: 8181 }],
  });
  const health = new gcp.compute.HealthCheck("vm", {
    name,
    checkIntervalSec: 30,
    httpHealthCheck: {
      host: domain,
      port: 8181,
      requestPath: "/login",
    },
  });
  const backend = new gcp.compute.BackendService("vm", {
    name,
    loadBalancingScheme: "EXTERNAL_MANAGED",
    protocol: "HTTP",
    portName: "http",
    timeoutSec: 600,
    enableCdn: false,
    backends: [{ group: group.selfLink }],
    healthChecks: health.id,
  });
  return { ...outputs, backend: backend.id };
}

function monitorVm(project: string, host: string, channel: string, workerOnly: boolean) {
  const notificationChannels = [`projects/${project}/notificationChannels/${channel}`];
  const log = workerOnly ? "lazuli-staging-vm-worker" : "lazuli-vm-worker";
  const workerAlert =
    (workerOnly ? "Lazuli staging" : "Lazuli prod") +
    " · Worker da VM indisponível ou tarefa com falha";
  new gcp.monitoring.AlertPolicy("vm-worker", {
    displayName: workerAlert,
    notificationChannels,
    combiner: "OR",
    alertStrategy: { notificationRateLimit: { period: "300s" } },
    conditions: [
      {
        displayName: workerAlert,
        conditionMatchedLog: {
          filter: `resource.type="global" AND logName="projects/${project}/logs/${log}" AND severity=ERROR`,
        },
      },
    ],
  });

  // The public endpoint still points to Cloud Run during an isolated rehearsal.
  if (workerOnly || !new pulumi.Config().getBoolean("monitorProductionVmLogin")) return;
  const displayName = "Lazuli prod · Login HTTPS indisponível";
  const check = new gcp.monitoring.UptimeCheckConfig("prod-login", {
    displayName,
    monitoredResource: { type: "uptime_url", labels: { project_id: project, host } },
    selectedRegions: ["USA_IOWA", "USA_VIRGINIA", "SOUTH_AMERICA"],
    period: "300s",
    timeout: "10s",
    httpCheck: {
      path: "/login",
      port: 443,
      useSsl: true,
      validateSsl: true,
      acceptedResponseStatusCodes: [{ statusValue: 200 }],
    },
  });
  new gcp.monitoring.AlertPolicy("prod-login", {
    displayName,
    notificationChannels,
    combiner: "OR",
    conditions: [
      {
        displayName,
        conditionThreshold: {
          filter: pulumi.interpolate`resource.type="uptime_url" AND metric.type="monitoring.googleapis.com/uptime_check/check_passed" AND metric.labels.check_id="${check.uptimeCheckId}"`,
          comparison: "COMPARISON_GT",
          thresholdValue: 1,
          duration: "0s",
          aggregations: [
            {
              alignmentPeriod: "300s",
              perSeriesAligner: "ALIGN_NEXT_OLDER",
              crossSeriesReducer: "REDUCE_COUNT_FALSE",
            },
          ],
        },
      },
    ],
  });
}
