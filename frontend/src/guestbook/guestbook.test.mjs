import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createOperatorClient, OperatorError } from "../operator/operatorClient.mjs";
import { createLiveConnection } from "../live/liveEvents.mjs";
import { D4_APPROACH, D4_DOOR, ENTRANCE_MS, entrancePath, entranceFrame, liftedView } from "./entrance.mjs";
import { normalizeStudentId, validateVisitor } from "./visitorForm.mjs";
import { VISITOR_CHARACTERS, VISITOR_SKIN_TONE, moveSkinUvs, pickVisitorCharacter, visitorSkinColumn } from "./visitorCharacters.mjs";
import { entranceQueue } from "./entranceQueue.mjs";
import { createVisitorClient } from "./visitorClient.mjs";
import { createVisitorFormStore } from "./visitorFormStore.mjs";
import { createRemoteCommandRegistry } from "../live/remoteCommands.mjs";

const json = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("the operator client signs every request with the operator key", async () => {
  const calls = [];
  const client = createOperatorClient({
    apiBase: "http://server.test", operatorKey: "k-123",
    fetchImpl: async (url, init) => { calls.push({ url, ...init }); return url.endsWith("/guestbook") && init.method === "GET" ? json(200, { entries: [] }) : json(200, { ok: true }); },
  });
  await client.list();
  await client.openForm();
  await client.cancelForm();
  await client.ping();
  await client.status();
  assert.deepEqual(calls.map((c) => [c.method, c.url]), [
    ["GET", "http://server.test/guestbook"], ["POST", "http://server.test/guestbook/form"], ["DELETE", "http://server.test/guestbook/form"],
    ["POST", "http://server.test/live/ping"], ["GET", "http://server.test/live/status"],
  ]);
  assert.ok(calls.every((c) => c.headers["X-Operator-Key"] === "k-123"));
  // the operator only opens the form; it has no way to write a visitor itself
  assert.equal(client.add, undefined);
});

test("server refusals keep their code and Korean message; an unreachable server says so", async () => {
  const refused = createOperatorClient({ apiBase: "http://s", operatorKey: "k", fetchImpl: async () => json(404, { detail: { code: "form_closed", message_ko: "열려 있는 작성 창이 없습니다" } }) });
  await assert.rejects(refused.cancelForm(), (error) => error instanceof OperatorError && error.code === "form_closed" && error.message === "열려 있는 작성 창이 없습니다");
  const down = createOperatorClient({ apiBase: "http://s", operatorKey: "k", fetchImpl: async () => { throw new TypeError("Failed to fetch"); } });
  await assert.rejects(down.status(), (error) => error.code === "unreachable" && /서버에 연결할 수 없습니다/.test(error.message));
  const removed = createOperatorClient({ apiBase: "http://s", operatorKey: "k", fetchImpl: async (url, init) => { assert.equal(init.method, "DELETE"); assert.equal(url, "http://s/guestbook/7"); return new Response(null, { status: 204 }); } });
  assert.equal(await removed.remove(7), undefined);
});

class FakeEventSource {
  static last = null;
  constructor(url) { this.url = url; this.listeners = {}; this.closed = false; FakeEventSource.last = this; }
  addEventListener(type, handler) { this.listeners[type] = handler; }
  emit(type, data) { this.listeners[type]?.({ data: JSON.stringify(data) }); }
  close() { this.closed = true; }
}

test("the live connection acknowledges pings and plays each entrance once", async () => {
  const acks = [];
  const entered = [];
  const states = [];
  const live = createLiveConnection({
    apiBase: "http://server.test", clientId: "viewer-abc", EventSourceImpl: FakeEventSource,
    fetchImpl: async (url, init) => { acks.push({ url, body: JSON.parse(init.body) }); return new Response(null, { status: 204 }); },
    onEnter: (event) => entered.push(event.entry_id), onState: (state) => states.push(state),
  });
  const source = FakeEventSource.last;
  assert.equal(source.url, "http://server.test/live/events?client_id=viewer-abc");
  source.listeners.open?.();
  source.emit("hello", { client_id: "viewer-abc", viewers: 1 });
  source.emit("ping", { ping_id: "p1" });
  await Promise.resolve();
  assert.deepEqual(acks, [{ url: "http://server.test/live/ack", body: { ping_id: "p1", client_id: "viewer-abc" } }]);
  const enter = { event_id: "e1", entry_id: 4, name: "김순천", gender: "female", seed: 9 };
  source.emit("guestbook.enter", enter);
  source.emit("guestbook.enter", enter);
  assert.deepEqual(entered, [4]);
  assert.equal(states.at(-1), "open");
  live.close();
  assert.equal(source.closed, true);
});

test("a public screen submits the visitor with the form's request id and no operator key", async () => {
  const calls = [];
  const visitor = { student_id: "20239901", grade: 3, name: "김순천", gender: "female" };
  const client = createVisitorClient({ apiBase: "http://server.test", fetchImpl: async (url, init) => { calls.push({ url, ...init }); return json(201, { id: 1 }); } });
  await client.submit("req-1", visitor);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].url, "http://server.test/guestbook/visitors");
  assert.equal(calls[0].headers["X-Operator-Key"], undefined);
  assert.deepEqual(JSON.parse(calls[0].body), { ...visitor, request_id: "req-1" });
  for (const [status, code] of [[409, "duplicate_student"], [410, "form_closed"]]) {
    const refused = createVisitorClient({ apiBase: "http://s", fetchImpl: async () => json(status, { detail: { code, message_ko: "거절" } }) });
    await assert.rejects(refused.submit("req-1", visitor), (error) => error.code === code && error.message === "거절");
  }
});

test("the live connection hands the form open and close events over", () => {
  const forms = [];
  createLiveConnection({ apiBase: "http://s", clientId: "v", EventSourceImpl: FakeEventSource, fetchImpl: async () => new Response(null), onForm: (event) => forms.push(event) });
  const source = FakeEventSource.last;
  source.emit("guestbook.form.open", { request_id: "r1", ttl_s: 300 });
  source.emit("guestbook.form.close", { request_id: "r1", reason: "submitted" });
  assert.deepEqual(forms, [{ type: "open", request_id: "r1", ttl_s: 300 }, { type: "close", request_id: "r1", reason: "submitted" }]);
});

test("the form store shows the latest request until it closes or its time runs out", () => {
  let now = 1000;
  const store = createVisitorFormStore(() => now);
  store.apply({ type: "open", request_id: "r1", ttl_s: 300 });
  assert.deepEqual(store.current(), { request_id: "r1", deadline: 1000 + 300000 });
  // a close for another request leaves this one open
  store.apply({ type: "close", request_id: "r0", reason: "replaced" });
  assert.equal(store.current().request_id, "r1");
  store.apply({ type: "open", request_id: "r2", ttl_s: 10 });
  assert.equal(store.current().request_id, "r2");
  store.apply({ type: "close", request_id: "r2", reason: "submitted" });
  assert.equal(store.current(), null);
  store.apply({ type: "open", request_id: "r3", ttl_s: 0 });
  assert.equal(store.current(), null);
  store.apply({ type: "open", request_id: "r4", ttl_s: 5 });
  store.dismiss("r4");
  assert.equal(store.current(), null);
});

test("the entrance walks along the walkway to the door in five seconds and then disappears", () => {
  // The user placed the entrance at the centre of the lab wing face across the passage from the faculty-wing door
  // ENT_D4_E1 (16.83, 19.62). data/building-forms.json BLD_D4 masses[0] has that face from (-11.67, 5.95) to
  // (13.97, -0.9) in simulation coordinates: midpoint (1.15, 2.53), outward (passage-side) normal (0.258, 0.966).
  assert.deepEqual(D4_DOOR, { x: 1.15, z: 2.53 });
  const out = { x: D4_APPROACH.x - D4_DOOR.x, z: D4_APPROACH.z - D4_DOOR.z };
  const length = Math.hypot(out.x, out.z);
  assert.ok(Math.abs(out.x / length - 0.258) < 0.005 && Math.abs(out.z / length - 0.966) < 0.005);
  const path = entrancePath(D4_DOOR, D4_APPROACH, 11);
  assert.ok(Math.abs(Math.hypot(path.start.x - path.door.x, path.start.z - path.door.z) - 11) < 1e-9);
  // the start lies in the passage north of the face, short of the faculty wing, and the walker ends a step inside
  assert.ok(path.start.z < 19);
  assert.ok(path.start.z > path.door.z && path.inside.z < path.door.z);
  assert.equal(ENTRANCE_MS, 5000);
  const first = entranceFrame(path, 0);
  const middle = entranceFrame(path, 2000);
  const last = entranceFrame(path, ENTRANCE_MS);
  assert.deepEqual([first.x, first.z], [path.start.x, path.start.z]);
  assert.ok(Math.hypot(middle.x - path.door.x, middle.z - path.door.z) < Math.hypot(first.x - path.door.x, first.z - path.door.z));
  assert.equal(first.opacity, 1);
  assert.equal(last.opacity, 0);
  assert.equal(last.done, true);
  assert.equal(entranceFrame(path, 4000).done, false);
  // the walker faces the door the whole way
  assert.ok(Math.abs(first.heading - middle.heading) < 1e-9);
});

test("the visitor character follows only the gender, and the seed picks the same one on every screen", () => {
  assert.equal(VISITOR_CHARACTERS.male.length, 7);
  assert.equal(VISITOR_CHARACTERS.female.length, 5);
  for (let seed = 0; seed < 40; seed += 1) {
    assert.ok(VISITOR_CHARACTERS.male.includes(pickVisitorCharacter("male", seed)));
    assert.ok(VISITOR_CHARACTERS.female.includes(pickVisitorCharacter("female", seed)));
    assert.equal(pickVisitorCharacter("female", seed), pickVisitorCharacter("female", seed));
  }
  const used = new Set(Array.from({ length: 60 }, (_, seed) => pickVisitorCharacter("male", seed * 7919)));
  assert.equal(used.size, 7, "every male character can appear");
  assert.match(pickVisitorCharacter("female", 3), /^\/characters\/character-female-[b-f]\.glb$/);
});

// Minimal GLB reader: the visitor skin table must match the shipped character assets.
function readCharacterMesh(file) {
  const buffer = readFileSync(new URL(`../../public/characters/${file}`, import.meta.url));
  const jsonLength = buffer.readUInt32LE(12);
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString());
  const bin = buffer.subarray(28 + jsonLength);
  const accessor = (index) => {
    const a = json.accessors[index];
    const view = json.bufferViews[a.bufferView];
    const size = { VEC2: 2, VEC4: 4 }[a.type];
    const Type = { 5126: Float32Array, 5121: Uint8Array, 5123: Uint16Array }[a.componentType];
    const stride = view.byteStride || size * Type.BYTES_PER_ELEMENT;
    const start = bin.byteOffset + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return (i) => Array.from(new Type(bin.buffer.slice(start + i * stride, start + i * stride + size * Type.BYTES_PER_ELEMENT)));
  };
  const boneNames = json.skins[0].joints.map((node) => json.nodes[node].name);
  return json.meshes.map((mesh) => {
    const { attributes } = mesh.primitives[0];
    const uvs = Array.from({ length: json.accessors[attributes.TEXCOORD_0].count }, (_, i) => accessor(attributes.TEXCOORD_0)(i));
    return { name: mesh.name, uvs, count: uvs.length, uv: (i) => uvs[i], setUv: (i, u, v) => { uvs[i] = [u, v]; },
      joints: accessor(attributes.JOINTS_0), weights: accessor(attributes.WEIGHTS_0), boneNames };
  });
}

test("every visitor shows the one skin tone: the face and hands move to the painted atlas cell", () => {
  assert.match(VISITOR_SKIN_TONE, /^#[0-9a-f]{6}$/);
  const files = [...VISITOR_CHARACTERS.male, ...VISITOR_CHARACTERS.female].map((url) => url.split("/").pop());
  for (const file of files) {
    const column = visitorSkinColumn(`/characters/${file}`);
    assert.ok(Number.isInteger(column), file);
    const meshes = Object.fromEntries(readCharacterMesh(file).map((mesh) => [mesh.name, mesh]));
    const before = meshes["head-mesh"].uvs.map(([u, v]) => [u, v]);
    // every Kenney head shares one 220-vertex face block (the only head vertices in the listed cell), and the
    // hands are 64 vertices per arm; characters with gloves or long sleeves move none on the body
    assert.equal(moveSkinUvs(meshes["head-mesh"], column), 220, file);
    assert.ok([0, 128].includes(moveSkinUvs(meshes["body-mesh"], column)), file);
    meshes["head-mesh"].uvs.forEach(([u, v], i) => {
      const [u0, v0] = before[i];
      if (u === u0) return assert.ok(!(Math.floor(u0 * 16) === column && Math.floor(v0 * 4) === 2), file);
      // a moved vertex keeps its shading height one row up, in the painted cell (row 1, column 11)
      assert.equal(Math.floor(u * 16), 11);
      assert.ok(Math.abs(v - (v0 - 0.25)) < 1e-9);
    });
  }
});

test("an operator request that never answers ends as a timeout instead of hanging", async () => {
  const hung = createOperatorClient({ apiBase: "http://s", operatorKey: "k", timeoutMs: 5, fetchImpl: (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(init.signal.reason));
  }) });
  await assert.rejects(hung.openForm(), (error) => error instanceof OperatorError && error.code === "timeout");
});

test("finishing an entrance twice never skips the next visitor, and hidden tabs queue nothing", () => {
  entranceQueue.reset();
  assert.equal(entranceQueue.push({ event_id: "a" }, false), false);
  entranceQueue.push({ event_id: "a" }, true);
  entranceQueue.push({ event_id: "b" }, true);
  entranceQueue.finish("a");
  entranceQueue.finish("a");
  assert.equal(entranceQueue.current().event_id, "b");
  entranceQueue.finish("b");
  assert.equal(entranceQueue.current(), null);
});

test("the camera rises before it travels when leaving the building and descends last when arriving", () => {
  const low = { position: [0, 10, 0], target: [0, 0, 0] };
  const high = { position: [100, 200, 100], target: [0, 0, 0] };
  const leaving = liftedView(low, high, 0.25);
  const arriving = liftedView(high, low, 0.75);
  const share = (view, from, to, axis) => (view.position[axis] - from.position[axis]) / (to.position[axis] - from.position[axis]);
  // leaving: height is ahead of the horizontal move; arriving: height lags behind it
  assert.ok(share(leaving, low, high, 1) > share(leaving, low, high, 0) + 0.2);
  assert.ok(share(arriving, high, low, 1) < share(arriving, high, low, 0) - 0.2);
  assert.deepEqual(liftedView(low, high, 0), low);
  assert.deepEqual(liftedView(low, high, 1), high);
});

test("visitor input is normalised like the server and every field is checked", () => {
  assert.equal(normalizeStudentId(" ２０２３-9901 "), "20239901");
  const ok = validateVisitor({ student_id: "2023 9901", grade: "3", name: "  김  순천 ", gender: "female" });
  assert.deepEqual(ok, { ok: true, value: { student_id: "20239901", grade: 3, name: "김 순천", gender: "female" } });
  const bad = validateVisitor({ student_id: "12ab", grade: "", name: "", gender: "" });
  assert.equal(bad.ok, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), ["gender", "grade", "name", "student_id"]);
});


test("remote commands run the handler registered for their kind, and an unknown or failing one reports why", () => {
  const registry = createRemoteCommandRegistry();
  const seen = [];
  const off = registry.register("assistant.ask", (args) => seen.push(args.text));
  assert.deepEqual(registry.run({ kind: "assistant.ask", args: { text: "안녕" } }), { ok: true });
  assert.deepEqual(seen, ["안녕"]);
  assert.deepEqual(registry.run({ kind: "camera.preset", args: {} }), { ok: false, reason: "unhandled" });
  registry.register("panel.tab", () => { throw new Error("no such tab"); });
  assert.deepEqual(registry.run({ kind: "panel.tab", args: { tab: "x" } }), { ok: false, reason: "no such tab" });
  off();
  assert.equal(registry.run({ kind: "assistant.ask", args: {} }).reason, "unhandled");
});

test("the live connection hands each remote command over once", () => {
  const commands = [];
  createLiveConnection({ apiBase: "http://s", clientId: "v", EventSourceImpl: FakeEventSource, fetchImpl: async () => new Response(null), onCommand: (command) => commands.push(command.kind) });
  const source = FakeEventSource.last;
  const command = { command_id: "c1", kind: "assistant.open", args: {} };
  source.emit("ui.command", command);
  source.emit("ui.command", command);
  source.emit("ui.command", { command_id: "c2", kind: "panel.tab", args: { tab: "energy" } });
  assert.deepEqual(commands, ["assistant.open", "panel.tab"]);
});

test("the operator client sends remote commands with the operator key", async () => {
  const calls = [];
  const client = createOperatorClient({ apiBase: "http://s", operatorKey: "k", fetchImpl: async (url, init) => { calls.push({ url, ...init }); return json(200, { command_id: "c", viewers: 1 }); } });
  await client.command("assistant.ask", { text: "날씨" });
  assert.equal(calls[0].url, "http://s/live/command");
  assert.equal(calls[0].headers["X-Operator-Key"], "k");
  assert.deepEqual(JSON.parse(calls[0].body), { kind: "assistant.ask", args: { text: "날씨" } });
});
