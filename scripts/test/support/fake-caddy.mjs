import http from "node:http";

const serverName = "lazuli_storybook_proxy_v1";

function routes() {
  return configuration.apps.http.servers[serverName].routes;
}

const admin = http.createServer(async (request, response) => {
  if (request.headers.origin !== `http://127.0.0.1:${adminPort}`) {
    response.writeHead(403).end('{"error":"client is not allowed to access from origin \'\'"}');
    return;
  }
  if (request.method === "GET" && request.url === "/config/") {
    response.writeHead(200).end(JSON.stringify(configuration));
    return;
  }
  if (request.method === "POST" && request.url === `/config/apps/http/servers/${serverName}`) {
    let body = "";
    for await (const chunk of request) body += chunk;
    configuration.apps.http.servers[serverName] = JSON.parse(body);
    response.writeHead(200).end();
    return;
  }
  if (request.method === "POST" && request.url === "/config/apps/http/servers/unrelated") {
    let body = "";
    for await (const chunk of request) body += chunk;
    configuration.apps.http.servers.unrelated = JSON.parse(body);
    response.writeHead(200).end();
    return;
  }
  response.writeHead(404).end();
});

function proxyRequest(request, response) {
  const hostname = request.headers.host?.split(":")[0];
  const route = routes().find((candidate) => candidate.match?.[0]?.host?.includes(hostname));
  if (route === undefined) {
    response.writeHead(404).end();
    return;
  }
  const [, port] = route.handle[0].upstreams[0].dial.split(":");
  const upstream = http.request(
    { host: "127.0.0.1", port: Number(port), path: request.url, method: request.method },
    (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode, upstreamResponse.headers);
      upstreamResponse.pipe(response);
    },
  );
  upstream.on("error", () => response.writeHead(502).end());
  request.pipe(upstream);
}

const proxy = http.createServer(proxyRequest);
const proxyIpv6 = http.createServer(proxyRequest);

await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
const httpPort = proxy.address().port;
await new Promise((resolve) => proxyIpv6.listen(httpPort, "::1", resolve));
await new Promise((resolve) => admin.listen(0, "127.0.0.1", resolve));
const adminPort = admin.address().port;
const configuration = {
  apps: {
    http: {
      servers: {
        [serverName]: {
          listen: [`127.0.0.1:${httpPort}`, `[::1]:${httpPort}`],
          routes: [{ "@id": "lazuli-storybook-proxy-v1-marker" }],
        },
      },
    },
  },
};
process.once("disconnect", stop);
process.send({ adminPort, httpPort });

function stop() {
  admin.closeAllConnections();
  proxy.closeAllConnections();
  proxyIpv6.closeAllConnections();
  admin.close();
  proxy.close(() => {
    proxyIpv6.close(() => {
      process.exitCode = 0;
    });
  });
}
