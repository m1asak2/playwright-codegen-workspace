const assert = require("node:assert/strict");
const test = require("node:test");
const http = require("node:http");
const net = require("node:net");
const crypto = require("node:crypto");
const { once } = require("node:events");
const { createGate, vncConnected } = require("../playwright-gate.cjs");

async function listen(server, port = 0) {
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

function upgrade(port, extra = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request({
      host: "127.0.0.1", port, path: "/?test=1",
      headers: {
        Connection: "Upgrade", Upgrade: "websocket",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": crypto.randomBytes(16).toString("base64"),
        "x-playwright-browser": "chromium",
        ...extra
      }
    });
    request.on("upgrade", (res, socket, head) => resolve({ code: res.statusCode, socket, head }));
    request.on("response", (res) => {
      res.resume();
      resolve({ code: res.statusCode });
    });
    request.on("error", reject);
    request.end();
  });
}

async function waitUntilAvailable(port) {
  // Socket destruction and the peer close event are asynchronous.
  for (let i = 0; i < 50; i++) {
    const result = await upgrade(port);
    if (result.code === 101) return result;
    assert.equal(result.code, 503);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error("slot not released");
}

test("handshake passthrough, mutual exclusion, health probe and release", async (t) => {
  let vncBusy = false;
  let upgrades = 0;
  let backendSocket;
  const sockets = new Set();
  const backend = http.createServer();
  backend.on("upgrade", (req, socket, head) => {
    upgrades++;
    backendSocket = socket;
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    assert.equal(req.url, "/?test=1");
    assert.equal(req.headers["x-playwright-browser"], "chromium");
    const accept = crypto.createHash("sha1")
      .update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
      .digest("base64");
    socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
    // Echo opaque payload to check the bidirectional transport.
    if (head.length) socket.write(head);
    socket.on("data", data => socket.write(data));
  });
  const upstreamPort = await listen(backend);
  const gate = createGate({ upstreamPort, isVncConnected: () => vncBusy });
  const gatePort = await listen(gate);
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    gate.close();
    backend.close();
  });

  vncBusy = true;
  assert.equal((await upgrade(gatePort)).code, 503);
  assert.equal(upgrades, 0);
  vncBusy = false;

  const simultaneous = await Promise.all([upgrade(gatePort), upgrade(gatePort)]);
  assert.deepEqual(simultaneous.map(r => r.code).sort(), [101, 503]);
  const first = simultaneous.find(r => r.code === 101);
  t.after(() => first.socket.destroy());
  assert.equal(upgrades, 1);

  const echo = once(first.socket, "data");
  first.socket.write("test-payload");
  assert.equal((await echo)[0].toString(), "test-payload");

  const response = await fetch(`http://127.0.0.1:${gatePort}/`);
  assert.equal(await response.text(), "Running");
  assert.equal(upgrades, 1);
  assert.equal((await upgrade(gatePort)).code, 503);

  // An existing connection is unaffected by a VNC client arriving later.
  vncBusy = true;
  const secondEcho = once(first.socket, "data");
  first.socket.write("still-connected");
  assert.equal((await secondEcho)[0].toString(), "still-connected");
  first.socket.destroy();
  assert.equal((await upgrade(gatePort)).code, 503);
  vncBusy = false;

  const second = await waitUntilAvailable(gatePort);
  t.after(() => second.socket.destroy());
  assert.equal(upgrades, 2);

  // Backend-initiated disconnect also releases the reservation.
  const disconnected = once(second.socket, "close");
  backendSocket.destroy();
  await disconnected;
  const third = await waitUntilAvailable(gatePort);
  third.socket.destroy();
  assert.equal(upgrades, 3);
});

test("backend failure and status failure return 503 without leaking reservations", async (t) => {
  const probe = net.createServer();
  const upstreamPort = await listen(probe);
  await new Promise(resolve => probe.close(resolve));
  let failStatus = true;
  const gate = createGate({
    upstreamPort,
    isVncConnected: () => {
      if (failStatus) throw Error("cannot read /proc");
      return false;
    }
  });
  const gatePort = await listen(gate);
  t.after(() => gate.close());
  assert.equal((await upgrade(gatePort)).code, 503);
  failStatus = false;
  assert.equal((await upgrade(gatePort)).code, 503);
  const backend = http.createServer();
  backend.on("upgrade", (_req, socket) => {
    socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
  });
  await listen(backend, upstreamPort);
  t.after(() => backend.close());
  // A different status proves the gate tried the backend again.
  assert.equal((await upgrade(gatePort)).code, 403);
  assert.equal((await upgrade(gatePort)).code, 403);
});

test("real VNC TCP detection", async (t) => {
  const server = net.createServer();
  try {
    await listen(server, 5900);
  } catch (error) {
    if (error.code === "EADDRINUSE") return t.skip("Port 5900 is already in use");
    throw error;
  }
  t.after(() => server.close());
  assert.equal(vncConnected(), false);
  const connection = once(server, "connection");
  const client = net.connect(5900, "127.0.0.1");
  const [peer] = await connection;
  t.after(() => { client.destroy(); peer.destroy(); });
  assert.equal(vncConnected(), true);
  const closed = once(peer, "close");
  client.destroy();
  peer.destroy();
  await closed;
  assert.equal(vncConnected(), false);
});
