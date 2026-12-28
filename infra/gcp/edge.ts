import * as gcp from "@pulumi/gcp";
import * as pulumi from "@pulumi/pulumi";

const domains = {
  staging: "staging.lazuli.fisklagarto.com.br",
  prod: "lazuli.fisklagarto.com.br",
};

// Let Caddy complete HTTP-01 while DNS still points at the Google load balancer.
function acmeBackend(env: string, domain: string, region: string) {
  const name = `lazuli-${env}-acme`;
  const zone = region + "-a";
  const project = new pulumi.Config("gcp").require("project");
  const instance = `lazuli-${env}-vm`;
  const vm = gcp.compute.getInstanceOutput({ name: instance, zone });
  const group = new gcp.compute.NetworkEndpointGroup(name, {
    name,
    zone,
    networkEndpointType: "GCE_VM_IP_PORT",
    network: `projects/${project}/global/networks/lazuli-private`,
    subnetwork: `projects/${project}/regions/${region}/subnetworks/lazuli-${env}`,
  });
  const endpoint = new gcp.compute.NetworkEndpoint(name, {
    zone,
    networkEndpointGroup: group.name,
    instance,
    ipAddress: vm.networkInterfaces.apply(([nic]) => {
      if (!nic?.networkIp) throw new Error("Missing internal IP for " + instance);
      return nic.networkIp;
    }),
    port: 80,
  });
  const health = new gcp.compute.HealthCheck(name, {
    name,
    httpHealthCheck: { host: domain, port: 80, requestPath: "/healthz" },
  });
  return new gcp.compute.BackendService(
    name,
    {
      name,
      protocol: "HTTP",
      loadBalancingScheme: "EXTERNAL_MANAGED",
      enableCdn: false,
      healthChecks: health.id,
      backends: [{ group: group.selfLink, balancingMode: "RATE", maxRatePerEndpoint: 10 }],
    },
    { dependsOn: [endpoint] },
  ).id;
}

export function edge(region: string) {
  const config = new pulumi.Config();
  const certificates = config.getObject<string[]>("certificates") ?? [];
  const routes = config.getObject<string[]>("routes") ?? [];
  if (
    certificates.some((key) => !Object.hasOwn(domains, key)) ||
    routes.some((key) => !certificates.includes(key))
  ) {
    throw new Error("Each route requires a certificate for the corresponding environment.");
  }
  const prepareDirectHttps = config.getBoolean("prepareDirectHttps") ?? false;
  const productionVm = config.getBoolean("routeProductionVm") ?? false;
  if (productionVm && !routes.includes("prod")) {
    throw new Error("The VM requires the production HTTPS route.");
  }
  const backends = [];
  const entries = [];
  const map = routes.length
    ? new gcp.certificatemanager.CertificateMap("web", { name: "lazuli-web" })
    : undefined;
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
    if (!certificates.includes(env)) continue;
    const name = "lazuli-" + env;
    const certificate = new gcp.certificatemanager.Certificate(
      env,
      {
        location: "global",
        name,
        managed: { domains: [domain], dnsAuthorizations: [auth.id] },
      },
      { protect: true },
    );
    if (!map || !routes.includes(env)) continue;
    entries.push(
      new gcp.certificatemanager.CertificateMapEntry(env, {
        name,
        map: map.name,
        hostname: domain,
        certificates: [certificate.id],
      }),
    );
    const stack = new pulumi.StackReference("organization/lazuli-gcp/" + env);
    const service = stack.requireOutput("webService").apply((value) => {
      if (value !== name + "-web") throw new Error("Missing Cloud Run service for " + env);
      return String(value);
    });
    const neg = new gcp.compute.RegionNetworkEndpointGroup(env, {
      name,
      region,
      networkEndpointType: "SERVERLESS",
      cloudRun: { service },
    });
    const backend = new gcp.compute.BackendService(env, {
      name,
      protocol: "HTTP",
      loadBalancingScheme: "EXTERNAL_MANAGED",
      enableCdn: false,
      backends: [{ group: neg.id }],
    });
    // Keep the serverless NEG and backend intact for a URL-map-only rollback.
    const target =
      env === "prod" && productionVm
        ? stack.requireOutput("productionVmBackend").apply((id) => {
            const project = new pulumi.Config("gcp").require("project");
            if (id !== `projects/${project}/global/backendServices/lazuli-prod-vm`)
              throw new Error("Expected the production VM backend from the prod stack.");
            return String(id);
          })
        : backend.id;
    backends.push({ env, domain, target });
  }
  if (map && backends.length) {
    const address = new gcp.compute.GlobalAddress(
      "https",
      { name: "lazuli-web", ipVersion: "IPV4" },
      { protect: true },
    );
    const fallback = routes.includes("prod") ? domains.prod : domains.staging;
    const urls = new gcp.compute.URLMap("web", {
      name: "lazuli-web",
      defaultUrlRedirect: { hostRedirect: fallback, pathRedirect: "/", stripQuery: true },
      hostRules: backends.map(({ env, domain }) => ({ hosts: [domain], pathMatcher: env })),
      pathMatchers: backends.map(({ env, target }) => ({ name: env, defaultService: target })),
    });
    const https = new gcp.compute.TargetHttpsProxy(
      "https",
      {
        name: "lazuli-web",
        urlMap: urls.id,
        certificateMap: pulumi.interpolate`//certificatemanager.googleapis.com/${map.id}`,
      },
      { dependsOn: entries },
    );
    const redirect = new gcp.compute.URLMap("redirect", {
      name: "lazuli-redirect",
      defaultUrlRedirect: {
        httpsRedirect: true,
        hostRedirect: fallback,
        pathRedirect: "/",
        stripQuery: true,
      },
      hostRules: backends.map(({ env, domain }) => ({ hosts: [domain], pathMatcher: env })),
      pathMatchers: backends.map(({ env, domain }) => ({
        name: env,
        defaultUrlRedirect: { httpsRedirect: true, stripQuery: false },
        pathRules: prepareDirectHttps
          ? [
              {
                paths: ["/.well-known/acme-challenge/*"],
                service: acmeBackend(env, domain, region),
              },
            ]
          : undefined,
      })),
    });
    const http = new gcp.compute.TargetHttpProxy("http", {
      name: "lazuli-redirect",
      urlMap: redirect.id,
    });
    for (const [port, target] of [
      ["80", http.id],
      ["443", https.id],
    ] as const) {
      new gcp.compute.GlobalForwardingRule("web-" + port, {
        name: "lazuli-web-" + port,
        ipAddress: address.address,
        target,
        portRange: port,
        loadBalancingScheme: "EXTERNAL_MANAGED",
      });
    }
  }
  return records;
}
