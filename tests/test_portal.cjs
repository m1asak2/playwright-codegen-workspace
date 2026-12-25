const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "../portal/index.html"), "utf8");
const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const context = vm.createContext({
  window: { PORTAL_CONFIG: { workspaceCount: 0 } },
  document: { getElementById: () => ({}) },
  setTimeout: () => {},
});
vm.runInContext(script, context);

for (const [vnc, remote, label, enabled, action] of [
  [false, false, "空き", true, "接続する"],
  [true, false, "Codegen利用中", false, "接続する"],
  [false, true, "リモート実行中", true, "閲覧する"],
  [true, true, "リモート実行中・閲覧中", false, "閲覧する"],
]) {
  const busy = vnc || remote;
  const result = context.workspaceState({
    busy, status: busy ? "busy" : "available",
    vnc_connected: vnc, remote_connected: remote,
  });
  assert.equal(result.label, label);
  assert.equal(result.enabled, enabled);
  assert.equal(result.action, action);
}

for (const invalid of [
  null,
  { status: "unknown", busy: null },
  { status: "available", busy: false }, // old backend
  { status: "available", busy: false, vnc_connected: true, remote_connected: false },
]) {
  const result = context.workspaceState(invalid);
  assert.equal(result.enabled, false);
  assert.equal(result.label, "状態取得不可");
}
console.log("8 portal state checks passed");
