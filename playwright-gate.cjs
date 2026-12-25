// One remote Playwright connection per workspace. No external packages.
const http = require("node:http");
const fs = require("node:fs");

const VNC_PORT = 5900;
const GATE_PORT = 3000;
const SERVER_PORT = 3001;

function vncConnected() {
  for (const path of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    let data;
    try {
      data = fs.readFileSync(path, "utf8");
    } catch (error) {
      if (path.endsWith("tcp6") && error.code === "ENOENT") continue;
      throw error;
    }
    for (const line of data.trim().split("\n").slice(1)) {
      const fields = line.trim().split(/\s+/);
      const port = parseInt(fields[1].split(":").pop(), 16);
      if (port === VNC_PORT && fields[3] === "01") return true;
    }
  }
  return false;
}

function reply(socket, code, message) {
  const body = Buffer.from(message + "\n");
  const header = Buffer.from(
    `HTTP/1.1 ${code} ${http.STATUS_CODES[code]}\r\n` +
    "Connection: close\r\nContent-Type: text/plain; charset=utf-8\r\n" +
    `Content-Length: ${body.length}\r\n\r\n`
  );
  socket.end(Buffer.concat([header, body]));
}

function createGate({ upstreamPort = SERVER_PORT, isVncConnected = vncConnected } = {}) {
  let active = false;
  const server = http.createServer((req, res) => {
    // A plain HTTP probe must not reserve a slot or create an upstream connection.
    res.writeHead(req.method === "GET" && req.url === "/" ? 200 : 404,
      { "Content-Type": "text/plain" });
    res.end(req.method === "GET" && req.url === "/" ? "Running" : "Not found");
  });

  server.on("upgrade", (req, client, clientHead) => {
    client.on("error", () => client.destroy());
    if (req.method !== "GET" || req.headers.upgrade?.toLowerCase() !== "websocket") {
      reply(client, 400, "WebSocket upgrade required");
      return;
    }

    // The check and reservation are synchronous in this single Node process.
    try {
      if (active || isVncConnected()) {
        reply(client, 503, "Workspace busy");
        return;
      }
    } catch {
      reply(client, 503, "Workspace status unavailable");
      return;
    }
    active = true;
    client.pause();
    client.setKeepAlive(true, 30000);

    let upstreamRequest;
    let upstreamSocket;
    let finished = false;

    function finish(code, message) {
      if (finished) return;
      finished = true;
      upstreamRequest?.destroy();
      upstreamSocket?.destroy();
      if (code && !upstreamSocket && !client.destroyed) reply(client, code, message);
      else client.destroy();
      active = false;
    }

    client.once("end", () => finish());
    client.once("close", () => finish());
    client.once("error", () => finish());

    try {
      upstreamRequest = http.request({
        hostname: "127.0.0.1",
        port: upstreamPort,
        method: req.method,
        path: req.url,
        headers: { ...req.headers, host: `127.0.0.1:${upstreamPort}` },
        agent: false
      });
      upstreamRequest.setTimeout(8000, () => finish(503, "Playwright server timeout"));
      upstreamRequest.on("error", () => finish(503, "Playwright server unavailable"));
      upstreamRequest.on("response", (res) => {
        res.resume();
        const code = res.statusCode >= 400 ? res.statusCode : 502;
        finish(code, "Playwright server rejected upgrade");
      });
      upstreamRequest.on("upgrade", (res, upstream, upstreamHead) => {
        if (finished) {
          upstream.destroy();
          return;
        }
        upstreamSocket = upstream;
        upstream.setTimeout(0);
        upstream.setKeepAlive(true, 30000);
        upstream.once("error", () => finish());
        upstream.once("end", () => finish());
        upstream.once("close", () => finish());

        let response = `HTTP/1.1 ${res.statusCode} ${res.statusMessage}\r\n`;
        for (let i = 0; i < res.rawHeaders.length; i += 2) {
          response += `${res.rawHeaders[i]}: ${res.rawHeaders[i + 1]}\r\n`;
        }
        client.write(response + "\r\n", "latin1");
        if (upstreamHead.length) client.write(upstreamHead);
        if (clientHead.length) upstream.write(clientHead);
        client.pipe(upstream);
        upstream.pipe(client);
        client.resume();
      });
      upstreamRequest.end();
    } catch {
      finish(503, "Playwright server unavailable");
    }
  });
  return server;
}

if (require.main === module) {
  createGate().listen(GATE_PORT, "0.0.0.0", () => {
    console.log(`Playwright gate listening on port ${GATE_PORT}`);
  });
}
module.exports = { createGate, vncConnected };
