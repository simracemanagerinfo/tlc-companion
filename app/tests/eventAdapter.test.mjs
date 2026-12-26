import test from "node:test";
import assert from "node:assert/strict";
import {
  LIMITS, AdapterValidationError, parseEnvelope, applyEnvelope,
  createAdapterState, acceptEnvelope,
} from "../src/integration/eventAdapter.ts";

const SESSION = "a0b1c2d3-e4f5-4a67-b890-0123456789ab";
const OTHER_SESSION = "a0b1c2d3-e4f5-4a67-b890-0123456789ac";
const AT = "2026-01-01T10:00:00Z";
const status = (seq, s = "inProgress", time = AT, questId = "synthetic-quest") => ({
  seq, observedAt: time, timeBasis: "game-observed", type: "quest-status",
  payload: {questId, status: s},
});
const envelope = (events = [], extra = {}) => ({
  schemaVersion: 1, producerId: "synthetic.test", producerVersion: "0.1",
  gameBuild: "synthetic-build", sessionId: SESSION, worldKey: null,
  capabilities: ["quest-status"], events, ...extra,
});
const send = (state, events, extra = {}) => acceptEnvelope(state, JSON.stringify(envelope(events, extra)));
const failure = (input, code) => assert.throws(() => parseEnvelope(input), err =>
  err instanceof AdapterValidationError && err.code === code && err.message === "Event adapter rejected input (" + code + ")");
const current = (state, session = SESSION) => state.sessions.get(session);
const json = JSON.stringify;

test("valid synthetic position and quest observations normalize time and preserve actor", () => {
  const pos = {seq: 1, observedAt: AT, timeBasis: "capture", type: "position",
    payload: {actor:"player", x: 1, y: 2, z: 3, unit: "m", frame: "synthetic", uncertaintyM: null}};
  const parsed = parseEnvelope(new TextEncoder().encode(json(envelope([pos, status(2)], {
    capabilities:["position-player","quest-status"], sessionId: SESSION.toUpperCase(),
  }))));
  assert.equal(parsed.sessionId, SESSION);
  assert.equal(parsed.events[0].observedAt, "2026-01-01T10:00:00.000Z");
  assert.equal(parsed.events[0].payload.actor, "player");
  assert.equal(parsed.worldKey, null);
  assert(Object.isFrozen(parsed.events[0].payload));
});
test("status and related observations never assert persisted completion or coverage", () => {
  const rel = {seq: 2, observedAt: AT, timeBasis:"capture", type:"relation-reported",
    payload:{questId:"synthetic-quest", poiId:"synthetic-poi", role:"activation"}};
  const r = send(createAdapterState(), [status(1, "completed"), rel],
    {capabilities:["quest-status","relation-reported"]});
  assert.equal(r.accepted, 2);
  assert.equal(current(r.state).identity.worldKey, null);
  assert.equal(current(r.state).events.get(2).payload.role, "activation");
  assert.deepEqual(Object.keys(r.state), ["sessions"]);
  assert(!Object.hasOwn(r, "coverage"));
  assert(!Object.hasOwn(r, "confirmed"));
});
test("reject malformed UTF8, truncated JSON, trailing material and BOM", () => {
  failure(new Uint8Array([0xc3, 0x28]), "encoding");
  failure('{"x":', "invalid_json");
  failure(json(envelope()) + "{}", "invalid_json");
  failure("\ufeff" + json(envelope()), "invalid_json");
});
test("reject duplicate keys including escaped equivalent or nested key", () => {
  const e = json(envelope([status(1)]));
  failure(e.replace('"schemaVersion":1', '"schemaVersion":1,"schemaVersion":1'), "duplicate_key");
  failure(e.replace('"schemaVersion":1', '"schemaVersion":1,"schema\\u0056ersion":1'), "duplicate_key");
  failure(e.replace('"status":"inProgress"', '"status":"inProgress","status":"completed"'), "duplicate_key");
});
test("reject excessive bytes and nested JSON at bounded depth", () => {
  failure(new Uint8Array(LIMITS.bytes + 1), "oversize");
  failure("😀".repeat(Math.ceil(LIMITS.bytes / 4) + 1), "oversize");
  failure("[".repeat(LIMITS.depth+1)+"0"+"]".repeat(LIMITS.depth+1), "depth");
});
test("unknown schema version, missing field, unexpected field, pollution property", () => {
  failure(json(envelope([], {schemaVersion:2})), "unsupported_version");
  const e = envelope(); delete e.worldKey;
  failure(json(e), "schema");
  failure(json(envelope([], {origin:"official"})), "schema");
  failure(json(envelope()).replace('"worldKey":null','"worldKey":null,"__proto__":{}'), "schema");
});
test("invalid seq or timestamp, invalid calendar date, too many events", () => {
  failure(json(envelope([status(0)])), "schema");
  failure(json(envelope([status(Number.MAX_SAFE_INTEGER+1)])), "schema");
  failure(json(envelope([status(1,"inProgress","2026-02-30T10:00:00Z")])), "timestamp");
  failure(json(envelope([status(1,"completed","2026-01-01T10:00:00+00:00")])), "timestamp");
  failure(json(envelope(Array.from({length: LIMITS.eventsPerEnvelope+1}, (_,i)=>status(i+1)))), "schema");
});
test("reject unknown, duplicate or omitted capability and actor mismatch", () => {
  failure(json(envelope([status(1)], {capabilities:[]})), "capability");
  failure(json(envelope([], {capabilities:["quest-status","quest-status"]})), "schema");
  failure(json(envelope([], {capabilities:["unknown"]})), "schema");
  const pos = {seq:1, observedAt:AT, timeBasis:"capture", type:"position",
    payload:{actor:"ship", x:1,y:2,z:3,unit:"m",frame:"synthetic",uncertaintyM:0}};
  failure(json(envelope([pos], {capabilities:["position-player"]})), "capability");
  failure(json(envelope([{...pos, payload:{...pos.payload,uncertaintyM:-1}}],
    {capabilities:["position-ship"]})), "schema");
});
test("task progress raw uint32; relation reports role without implied completion", () => {
  const task = {seq: 1, observedAt: AT, timeBasis:"game-observed", type:"task-progress",
    payload:{questId:"synthetic-quest",taskKey:"synthetic-task",value:0xffffffff}};
  const rel = {seq: 2, observedAt: AT, timeBasis:"game-observed", type:"relation-reported",
    payload:{questId:"synthetic-quest",taskKey:"synthetic-task",poiId:"synthetic-poi",role:"turnIn"}};
  const caps={capabilities:["task-progress","relation-reported"]};
  const parsed = parseEnvelope(json(envelope([task,rel],caps)));
  assert.equal(parsed.events[0].payload.value, 0xffffffff);
  assert.equal(parsed.events[1].payload.role, "turnIn");
  failure(json(envelope([{...task,payload:{...task.payload,value:0x100000000}}],caps)), "schema");
});
test("reject raw ID controls, absolute paths and unexpected payload properties", () => {
  for (const id of ["bad\u0000id", "bad\u202eid", "/absolute", "C:\\absolute", "x".repeat(257), "\ud800"]) {
    failure(json(envelope([status(1,"completed",AT,id)])), "schema");
  }
  failure(json(envelope([{...status(1), payload:{...status(1).payload,poiId:"synthetic-poi"}}])), "schema");
});
test("reject finite-limit overflow parse even if JSON number lexical syntax is legal", () => {
  const pos = {seq:1, observedAt:AT, timeBasis:"capture",type:"position",
    payload:{actor:"player",x:1,y:2,z:3,unit:"m",frame:"frame",uncertaintyM:0}};
  failure(json(envelope([pos], {capabilities:["position-player"]})).replace('"x":1','"x":1e9999'), "schema");
});
test("same canonical event with reordered JSON keys and timestamp representation is duplicate", () => {
  const first = send(createAdapterState(), [status(1)]);
  const event = {type:"quest-status", payload:{status:"inProgress",questId:"synthetic-quest"},
    timeBasis:"game-observed", observedAt:"2026-01-01T10:00:00.000Z", seq:1};
  const next = send(first.state,[event]);
  assert.equal(next.status,"duplicate");
  assert.equal(next.duplicates,1);
  assert.strictEqual(next.state,first.state);
});
test("duplicate events in one envelope are deduplicated atomically", () => {
  const r=send(createAdapterState(),[status(1),status(1)]);
  assert.equal(r.accepted,1);
  assert.equal(r.duplicates,1);
  assert.equal(current(r.state).events.size,1);
});
test("out of order event fills history only; high-water is unchanged", () => {
  const first=send(createAdapterState(),[status(5,"completed","2026-01-01T10:00:05Z"),status(1)]);
  assert.deepEqual(current(first.state).gaps,[[2,4]]);
  const next=send(first.state,[status(4,"inProgress","2026-01-01T10:00:04Z"),status(2),status(3)]);
  const session=current(next.state);
  assert.equal(next.late,3);
  assert.equal(session.highWater,5);
  assert.equal(session.events.get(session.highWater).payload.status,"completed");
  assert.deepEqual(session.gaps,[]);
  assert.equal(session.clockOrderUncertain,false);
  assert.equal(current(first.state).events.size,2,"previous state untouched");
});
test("missing sequences are compressed, not materialized, including huge seq", () => {
  const n=Number.MAX_SAFE_INTEGER;
  const r=send(createAdapterState(),[status(n)]);
  assert.deepEqual(current(r.state).gaps,[[1,n-1]]);
});
test("logical sequence regression in observed clock marked uncertain", () => {
  const r=send(createAdapterState(),[
    status(1,"inProgress","2026-01-01T10:01:00Z"),
    status(2,"completed","2026-01-01T10:00:00Z"),
  ]);
  assert.equal(current(r.state).clockOrderUncertain,true);
});
test("conflicting duplicate quarantines whole session, no partial accepted packet", () => {
  const s1=send(createAdapterState(),[status(1)]).state;
  const r=send(s1,[status(2,"completed"),status(1,"completed")]);
  assert.equal(r.status,"conflict");
  assert.equal(r.accepted,0);
  assert(current(r.state).quarantined);
  assert.equal(current(r.state).events.size,1);
  assert.equal(current(r.state).events.get(1).payload.status,"inProgress");
  assert.equal(current(s1).quarantined,false);
  const later=send(r.state,[status(3)]);
  assert.equal(later.status,"quarantined");
});
test("conflict within initial packet stores no observations", () => {
  const r=send(createAdapterState(),[status(1),status(1,"completed")]);
  assert.equal(r.status,"conflict");
  assert(current(r.state).quarantined);
  assert.equal(current(r.state).events.size,0);
});
test("same session cannot silently change build, world, version, or capabilities", () => {
  const s=send(createAdapterState(),[status(1)]).state;
  for (const override of [{gameBuild:"different-build"},{worldKey:"synthetic-world"},
    {producerVersion:"0.2"},{capabilities:["quest-status","position-player"]}]) {
    const next=send(s,[status(2)],override);
    assert.equal(next.status,"conflict");
    assert.equal(current(next.state).events.size,1);
  }
  assert.equal(current(s).quarantined,false);
});
test("new session isolated even with identical quest IDs and seq", () => {
  const first=send(createAdapterState(),[status(1,"completed")]);
  const next=send(first.state,[status(1)],{sessionId:OTHER_SESSION,worldKey:"synthetic-other-world"});
  assert.equal(next.state.sessions.size,2);
  assert.equal(current(next.state).events.get(1).payload.status,"completed");
  assert.equal(current(next.state,OTHER_SESSION).events.get(1).payload.status,"inProgress");
});
test("invalid direct envelope revalidated and does not change old state", () => {
  const old=send(createAdapterState(),[status(1)]).state;
  assert.throws(()=>applyEnvelope(old,envelope([status(2), status(0)])),AdapterValidationError);
  assert.equal(current(old).events.size,1);
});
test("bounded sessions fail closed without evicting old dedup", () => {
  let state=createAdapterState();
  for(let i=0;i<LIMITS.sessions;i++){
    const sessionId=SESSION.slice(0,-2)+i.toString(16).padStart(2,"0");
    state=send(state,[status(1)],{sessionId}).state;
  }
  const rejected=send(state,[status(1)],{sessionId:OTHER_SESSION});
  assert.equal(rejected.status,"limitExceeded");
  assert.equal(rejected.state.sessions.size,LIMITS.sessions);
  assert.strictEqual(rejected.state,state);
});
test("bounded history refuses new events at limit but retains duplicates", () => {
  let state=createAdapterState();
  for(let from=1;from<=LIMITS.eventsPerSession;from+=LIMITS.eventsPerEnvelope){
    const events=Array.from({length:LIMITS.eventsPerEnvelope},(_,i)=>status(from+i));
    const r=send(state,events);
    assert.equal(r.status,"accepted");
    state=r.state;
  }
  assert.equal(current(state).events.size,LIMITS.eventsPerSession);
  const rejected=send(state,[status(LIMITS.eventsPerSession+1)]);
  assert.equal(rejected.status,"limitExceeded");
  assert.strictEqual(rejected.state,state);
  assert.equal(send(state,[status(1)]).status,"duplicate");
});
