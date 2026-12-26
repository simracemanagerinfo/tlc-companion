/**
 * Experimental optional JSON event adapter. No producer is certified.
 * Only validates/organizes observations; never mutates a persisted Snapshot,
 * connects to the game, computes coverage, or produces a confirmed relation.
 */
export const LIMITS = Object.freeze({
  bytes: 4 * 1024 * 1024,
  depth: 12,
  eventsPerEnvelope: 1000,
  sessions: 16,
  eventsPerSession: 10000,
  eventsTotal: 20000,
});

export const CAPABILITIES = [
  "position-player", "position-ship", "poi-transition", "quest-status",
  "task-progress", "relation-reported",
] as const;
export type Capability = typeof CAPABILITIES[number];
type TimeBasis = "game-observed" | "capture";
type Actor = "player" | "ship";
type QuestStatus = "notStarted" | "inProgress" | "completed" | "failed" | "unknown";
type Role = "activation" | "action" | "turnIn" | "observation";
type CommonEvent = { readonly seq: number; readonly observedAt: string; readonly timeBasis: TimeBasis };
export type AdapterEvent = CommonEvent & (
  | { readonly type: "position"; readonly payload: Readonly<{ actor: Actor; x: number; y: number; z: number; unit: "m" | "cm"; frame: string; uncertaintyM: number | null }> }
  | { readonly type: "poi-transition"; readonly payload: Readonly<{ poiId: string; actor: "player"; transition: "enter" | "exit" }> }
  | { readonly type: "quest-status"; readonly payload: Readonly<{ questId: string; status: QuestStatus }> }
  | { readonly type: "task-progress"; readonly payload: Readonly<{ questId: string; taskKey: string; value: number }> }
  | { readonly type: "relation-reported"; readonly payload: Readonly<{ questId: string; poiId: string; taskKey?: string; role: Role }> }
);
export type Envelope = Readonly<{
  schemaVersion: 1;
  producerId: string;
  producerVersion: string;
  gameBuild: string;
  sessionId: string;
  worldKey: string | null;
  capabilities: readonly Capability[];
  events: readonly AdapterEvent[];
}>;
export type ValidationCode =
  "oversize" | "encoding" | "invalid_json" | "duplicate_key" | "depth" |
  "schema" | "unsupported_version" | "timestamp" | "capability";

export class AdapterValidationError extends Error {
  readonly code: ValidationCode;
  constructor(code: ValidationCode) {
    // Redacted: no JSON contents, IDs, paths, or parser exception text.
    super("Event adapter rejected input (" + code + ")");
    this.name = "AdapterValidationError";
    this.code = code;
  }
}
function reject(code: ValidationCode): never {
  throw new AdapterValidationError(code);
}

/** Preflight JSON grammar with bounded recursion and semantic duplicate-key detection.
 * JSON.parse alone silently keeps the last duplicate property.
 */
function checkJson(source: string): void {
  let index = 0;
  const numberPattern = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
  const ws = () => {
    while (index < source.length && /[ \t\r\n]/.test(source[index])) index++;
  };
  function quoted(): string {
    if (source[index] !== '"') reject("invalid_json");
    const start = index++;
    while (index < source.length) {
      const current = source[index++];
      if (current === "\\") {
        if (index >= source.length) reject("invalid_json");
        index++;
      } else if (current === '"') {
        return source.slice(start, index);
      }
    }
    return reject("invalid_json");
  }
  function value(depth: number): void {
    ws();
    const c = source[index];
    if (c === "{" || c === "[") {
      if (depth >= LIMITS.depth) reject("depth");
      index++;
      ws();
      const close = c === "{" ? "}" : "]";
      if (source[index] === close) { index++; return; }
      const keys = new Set<string>();
      while (true) {
        if (c === "{") {
          ws();
          let key: string;
          try { key = JSON.parse(quoted()) as string; }
          catch (error) {
            if (error instanceof AdapterValidationError) throw error;
            return reject("invalid_json");
          }
          if (keys.has(key)) reject("duplicate_key");
          keys.add(key);
          ws();
          if (source[index++] !== ":") reject("invalid_json");
        }
        value(depth + 1);
        ws();
        const separator = source[index++];
        if (separator === close) return;
        if (separator !== ",") reject("invalid_json");
      }
    }
    if (c === '"') { quoted(); return; }
    for (const token of ["true", "false", "null"]) {
      if (source.startsWith(token, index)) { index += token.length; return; }
    }
    numberPattern.lastIndex = index;
    if (numberPattern.test(source)) { index = numberPattern.lastIndex; return; }
    reject("invalid_json");
  }
  value(0);
  ws();
  if (index !== source.length) reject("invalid_json");
}

function dict(v: unknown): Record<string, unknown> {
  if (v === null || typeof v !== "object" || Array.isArray(v)) reject("schema");
  // Only JSON-like plain objects accepted, even when applyEnvelope gets a direct object.
  if (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) reject("schema");
  return v as Record<string, unknown>;
}
function shape(v: unknown, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  const r = dict(v);
  for (const key of required) if (!Object.hasOwn(r, key)) reject("schema");
  for (const key of Object.keys(r)) if (!required.includes(key) && !optional.includes(key)) reject("schema");
  return r;
}
function token(v: unknown): string {
  if (typeof v !== "string" || !/^[A-Za-z0-9._-]{1,64}$/.test(v)) reject("schema");
  return v;
}
function id(v: unknown): string {
  if (typeof v !== "string" || v.length === 0 || v.length > 256 || v !== v.trim() ||
      /[\p{Cc}\p{Cf}\p{Cs}]/u.test(v) || /^(?:[\\/]|[A-Za-z]:[\\/])/.test(v)) reject("schema");
  return v;
}
function oneOf<const T extends readonly string[]>(value: unknown, values: T): T[number] {
  if (typeof value !== "string" || !values.includes(value)) reject("schema");
  return value as T[number];
}
function finite(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) reject("schema");
  return v;
}
function integer(v: unknown, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < min || v > max) reject("schema");
  return v;
}
function timestamp(v: unknown): string {
  if (typeof v !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(v)) reject("timestamp");
  const expected = v.includes(".") ? v : v.slice(0, -1) + ".000Z";
  const time = new Date(v);
  if (!Number.isFinite(time.getTime()) || time.toISOString() !== expected) reject("timestamp");
  return expected; // Normalize equivalent valid representations before dedup.
}
function sessionId(v: unknown): string {
  if (typeof v !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v)) reject("schema");
  return v.toLowerCase();
}

function validateEvent(v: unknown, caps: ReadonlySet<Capability>): AdapterEvent {
  const r = shape(v, ["seq", "observedAt", "timeBasis", "type", "payload"]);
  const common = {
    seq: integer(r.seq, 1, Number.MAX_SAFE_INTEGER),
    observedAt: timestamp(r.observedAt),
    timeBasis: oneOf(r.timeBasis, ["game-observed", "capture"] as const),
  };
  const requireCap = (cap: Capability) => {
    if (!caps.has(cap)) reject("capability");
  };
  switch (r.type) {
    case "position": {
      const p = shape(r.payload, ["actor", "x", "y", "z", "unit", "frame", "uncertaintyM"]);
      const actor = oneOf(p.actor, ["player", "ship"] as const);
      requireCap(actor === "player" ? "position-player" : "position-ship");
      const uncertainty = p.uncertaintyM === null ? null : finite(p.uncertaintyM);
      if (uncertainty !== null && uncertainty < 0) reject("schema");
      return Object.freeze({...common, type: "position", payload: Object.freeze({
        actor, x: finite(p.x), y: finite(p.y), z: finite(p.z),
        unit: oneOf(p.unit, ["m", "cm"] as const), frame: token(p.frame), uncertaintyM: uncertainty,
      })});
    }
    case "poi-transition": {
      requireCap("poi-transition");
      const p = shape(r.payload, ["poiId", "actor", "transition"]);
      if (p.actor !== "player") reject("schema");
      return Object.freeze({...common, type: "poi-transition", payload: Object.freeze({
        poiId: id(p.poiId), actor: "player", transition: oneOf(p.transition, ["enter", "exit"] as const),
      })});
    }
    case "quest-status": {
      requireCap("quest-status");
      const p = shape(r.payload, ["questId", "status"]);
      return Object.freeze({...common, type: "quest-status", payload: Object.freeze({
        questId: id(p.questId),
        status: oneOf(p.status, ["notStarted", "inProgress", "completed", "failed", "unknown"] as const),
      })});
    }
    case "task-progress": {
      requireCap("task-progress");
      const p = shape(r.payload, ["questId", "taskKey", "value"]);
      return Object.freeze({...common, type: "task-progress", payload: Object.freeze({
        questId: id(p.questId), taskKey: id(p.taskKey), value: integer(p.value, 0, 0xffffffff),
      })});
    }
    case "relation-reported": {
      requireCap("relation-reported");
      const p = shape(r.payload, ["questId", "poiId", "role"], ["taskKey"]);
      return Object.freeze({...common, type: "relation-reported", payload: Object.freeze({
        questId: id(p.questId), poiId: id(p.poiId),
        ...(Object.hasOwn(p, "taskKey") ? {taskKey: id(p.taskKey)} : {}),
        role: oneOf(p.role, ["activation", "action", "turnIn", "observation"] as const),
      })});
    }
    default: return reject("schema");
  }
}

function validateEnvelope(v: unknown): Envelope {
  const r = shape(v, ["schemaVersion", "producerId", "producerVersion", "gameBuild",
    "sessionId", "worldKey", "capabilities", "events"]);
  if (r.schemaVersion !== 1) reject("unsupported_version");
  if (!Array.isArray(r.capabilities) || r.capabilities.length > CAPABILITIES.length) reject("schema");
  const caps = new Set<Capability>();
  for (const value of r.capabilities) {
    const cap = oneOf(value, CAPABILITIES);
    if (caps.has(cap)) reject("schema");
    caps.add(cap);
  }
  if (!Array.isArray(r.events) || r.events.length > LIMITS.eventsPerEnvelope) reject("schema");
  const events = Array.from(r.events, e => validateEvent(e, caps));
  return Object.freeze({
    schemaVersion: 1, producerId: token(r.producerId), producerVersion: token(r.producerVersion),
    gameBuild: token(r.gameBuild), sessionId: sessionId(r.sessionId),
    worldKey: r.worldKey === null ? null : id(r.worldKey),
    capabilities: Object.freeze(Array.from(caps).sort()),
    events: Object.freeze(events),
  });
}

/** Decode bounded UTF-8/JSON and reject duplicate properties. Not schema validation. */
export function parseBoundedJson(input: Uint8Array | string): unknown {
  let source: string;
  if (typeof input === "string") {
    if (input.length > LIMITS.bytes || new TextEncoder().encode(input).byteLength > LIMITS.bytes) reject("oversize");
    source = input;
  } else {
    if (!(input instanceof Uint8Array)) reject("encoding");
    if (input.byteLength > LIMITS.bytes) reject("oversize");
    try { source = new TextDecoder("utf-8", {fatal: true, ignoreBOM: true}).decode(input); }
    catch { return reject("encoding"); }
  }
  try {
    checkJson(source);
    return JSON.parse(source) as unknown;
  } catch (error) {
    if (error instanceof AdapterValidationError) throw error;
    return reject("invalid_json");
  }
}

/** Validate the full event envelope, atomically. No filesystem/network work. */
export function parseEnvelope(input: Uint8Array | string): Envelope {
  return validateEnvelope(parseBoundedJson(input));
}

type SessionIdentity = Pick<Envelope, "producerId" | "producerVersion" | "gameBuild" |
  "sessionId" | "worldKey" | "capabilities">;
export type Gap = readonly [from: number, to: number];
export type SessionState = Readonly<{
  identity: SessionIdentity;
  events: ReadonlyMap<number, AdapterEvent>;
  highWater: number;
  gaps: readonly Gap[];
  clockOrderUncertain: boolean;
  quarantined: boolean;
}>;
export type AdapterState = Readonly<{ sessions: ReadonlyMap<string, SessionState> }>;
export type ApplyResult = Readonly<{
  state: AdapterState;
  status: "accepted" | "duplicate" | "conflict" | "quarantined" | "limitExceeded";
  accepted: number;
  duplicates: number;
  late: number;
}>;

export function createAdapterState(): AdapterState {
  return Object.freeze({ sessions: new Map<string, SessionState>() });
}
function identity(e: Envelope): SessionIdentity {
  return Object.freeze({
    producerId: e.producerId, producerVersion: e.producerVersion, gameBuild: e.gameBuild,
    sessionId: e.sessionId, worldKey: e.worldKey, capabilities: e.capabilities,
  });
}
function sameIdentity(a: SessionIdentity, b: SessionIdentity): boolean {
  return a.producerId === b.producerId && a.producerVersion === b.producerVersion &&
    a.gameBuild === b.gameBuild && a.sessionId === b.sessionId && a.worldKey === b.worldKey &&
    a.capabilities.length === b.capabilities.length && a.capabilities.every((v, i) => v === b.capabilities[i]);
}
function result(state: AdapterState, status: ApplyResult["status"], accepted = 0, duplicates = 0, late = 0): ApplyResult {
  return Object.freeze({state, status, accepted, duplicates, late});
}
function summaries(events: ReadonlyMap<number, AdapterEvent>): Pick<SessionState, "highWater" | "gaps" | "clockOrderUncertain"> {
  // Sort by logical sequence; a gap spanning billions of sequence numbers still
  // costs a single bounded interval, not one allocated item per missing seq.
  const sorted = [...events.keys()].sort((a, b) => a - b);
  const gaps: Gap[] = [];
  let previous = 0;
  let clockOrderUncertain = false;
  const lastClock = new Map<TimeBasis, string>();
  for (const seq of sorted) {
    if (seq > previous + 1) gaps.push(Object.freeze([previous + 1, seq - 1] as const));
    previous = seq;
    const event = events.get(seq)!;
    const priorTime = lastClock.get(event.timeBasis);
    if (priorTime !== undefined && event.observedAt < priorTime) clockOrderUncertain = true;
    lastClock.set(event.timeBasis, event.observedAt);
  }
  return {highWater: previous, gaps: Object.freeze(gaps), clockOrderUncertain};
}
function insert(state: AdapterState, session: SessionState): AdapterState {
  const sessions = new Map(state.sessions);
  sessions.set(session.identity.sessionId, Object.freeze(session));
  return Object.freeze({sessions});
}
function countEvents(state: AdapterState): number {
  let count = 0;
  for (const session of state.sessions.values()) count += session.events.size;
  return count;
}

/** Pure observation reducer. Requires a parsed envelope; revalidates direct objects.
 * State is local-only; gaps, clock regressions, and quarantines are not resolved
 * automatically. No persisted progress or world joins are performed here.
 */
export function applyEnvelope(state: AdapterState, envelope: Envelope): ApplyResult {
  const e = validateEnvelope(envelope);
  const key = e.sessionId;
  const current = state.sessions.get(key);
  if (current?.quarantined) return result(state, "quarantined");
  if (!current && state.sessions.size >= LIMITS.sessions) return result(state, "limitExceeded");
  const i = identity(e);
  const initial: SessionState = current ?? {
    identity: i, events: new Map(), highWater: 0, gaps: Object.freeze([]),
    clockOrderUncertain: false, quarantined: false,
  };
  const conflict = () => result(insert(state, {...initial, quarantined: true}), "conflict");
  // Session ID must change for producer/version/build/world/capability changes.
  if (!sameIdentity(initial.identity, i)) return conflict();
  const incoming = new Map<number, AdapterEvent>();
  let duplicates = 0;
  let late = 0;
  for (const event of e.events) {
    const existing = initial.events.get(event.seq) ?? incoming.get(event.seq);
    if (existing !== undefined) {
      // Validation normalizes field ordering, timestamps, UUID and payload
      // structure, so canonical JSON comparison ignores input key order.
      if (JSON.stringify(existing) !== JSON.stringify(event)) return conflict();
      duplicates++;
    } else {
      incoming.set(event.seq, event);
      if (event.seq <= initial.highWater) late++;
    }
  }
  // Explicit back-pressure. Never evict silently and lose dedup.
  if (initial.events.size + incoming.size > LIMITS.eventsPerSession ||
      countEvents(state) + incoming.size > LIMITS.eventsTotal) return result(state, "limitExceeded");
  if (current && incoming.size === 0) return result(state, "duplicate", 0, duplicates);
  const events = new Map(initial.events);
  for (const [seq, event] of incoming) events.set(seq, event);
  const next = insert(state, {
    identity: initial.identity, events, ...summaries(events), quarantined: false,
  });
  return result(next, "accepted", incoming.size, duplicates, late);
}

/** Convenience path when consuming a newly selected JSON file. */
export function acceptEnvelope(state: AdapterState, input: Uint8Array | string): ApplyResult {
  return applyEnvelope(state, parseEnvelope(input));
}
