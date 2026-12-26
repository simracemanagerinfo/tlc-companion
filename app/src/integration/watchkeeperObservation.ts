/**
 * Experimental reader for the documented/exported Watchkeeper beta 12
 * snapshot shape. This is an independent interoperability reader only.
 * No Watchkeeper code, bundled mod or catalog. No I/O, event synthesis,
 * world/session join, relation generation, or update of persisted progress.
 */
import { AdapterValidationError, parseBoundedJson } from "./eventAdapter.ts";

const MAX_QUESTS = 2048;
const MAX_TASKS_PER_QUEST = 256;
const MAX_TASKS_TOTAL = 25000;
const MIN_EPOCH_SECONDS = 946684800;  // 2000-01-01
const MAX_EPOCH_SECONDS = 4102444800; // 2100-01-01

export type RawPosition = Readonly<{x: number; y: number; z: number}>;
export type UnverifiedQuestObservation = Readonly<{
  id: string;
  // Do not infer completion from an unverified bridge's enum fallback.
  status: "unknown";
  rawStatus: string;
  tasks: readonly Readonly<{key: string; value: number}>[];
}>;
export type WatchkeeperObservation = Readonly<{
  source: "watchkeeper-export";
  contract: "0.1.0-beta.12";
  sourceSession: string;
  sourceSeq: number;
  exportedAt: string;
  // These are NOT in the format. Never fill them from a selected save,
  // nearby location, or the packet wall-clock time.
  gameBuild: null;
  worldKey: null;
  questSampleAt: null;
  verification: "unverified";
  coverage: "unknown";
  positionFrame: "unverified";
  playerPosition: RawPosition | null;
  shipPosition: RawPosition | null;
  quests: readonly UnverifiedQuestObservation[] | null;
}>;

function fail(): never {
  throw new AdapterValidationError("schema"); // Redacted; no packet data.
}
function object(v: unknown): Record<string, unknown> {
  if (v === null || typeof v !== "object" || Array.isArray(v)) fail();
  return v as Record<string, unknown>;
}
function shape(v: unknown, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  const r = object(v);
  for (const key of required) if (!Object.hasOwn(r, key)) fail();
  for (const key of Object.keys(r)) if (!required.includes(key) && !optional.includes(key)) fail();
  return r;
}
function whole(v: unknown, low: number, high: number): number {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < low || v > high) fail();
  return v;
}
function finite(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) fail();
  return v;
}
function session(v: unknown): string {
  // Producer session is wall-clock seconds encoded as a string, NOT a UUID.
  if (typeof v !== "string" || !/^[0-9]{1,16}$/.test(v) || !Number.isSafeInteger(Number(v))) fail();
  return v;
}
function pos(v: unknown): RawPosition {
  const r = shape(v, ["x", "y", "z"], ["yaw"]);
  // Validate but discard orientation (not used by the companion).
  if (Object.hasOwn(r, "yaw")) finite(r.yaw);
  return Object.freeze({x: finite(r.x), y: finite(r.y), z: finite(r.z)});
}
function questId(v: unknown): string {
  if (typeof v !== "string" || v.length > 209 || !/^DA_Quest_[A-Za-z0-9_]+$/.test(v)) fail();
  return v;
}
function rawStatus(v: unknown): string {
  if (typeof v !== "string" || !/^[A-Za-z_][A-Za-z0-9_]{0,59}$/.test(v)) fail();
  return v;
}

function readQuests(v: unknown): readonly UnverifiedQuestObservation[] | null {
  if (v === undefined || v === null) return null;
  if (!Array.isArray(v) || v.length > MAX_QUESTS) fail();
  // Absence/empty can mean transition, unavailable or unsupported; not zero quests.
  if (v.length === 0) return null;
  const seenQuests = new Set<string>();
  let total = 0;
  const rows: UnverifiedQuestObservation[] = [];
  for (const candidate of v) {
    const r = shape(candidate, ["id", "status", "tasks"]);
    const id = questId(r.id);
    if (seenQuests.has(id)) fail();
    seenQuests.add(id);
    if (!Array.isArray(r.tasks) || r.tasks.length > MAX_TASKS_PER_QUEST) fail();
    total += r.tasks.length;
    if (total > MAX_TASKS_TOTAL) fail();
    const seenTasks = new Set<number>();
    const tasks = [];
    for (const candidateTask of r.tasks) {
      const t = shape(candidateTask, ["index", "value"]);
      const index = whole(t.index, 0, 255);
      if (seenTasks.has(index)) fail();
      seenTasks.add(index);
      tasks.push(Object.freeze({key: String(index), value: whole(t.value, 0, 0xffffffff)}));
    }
    tasks.sort((a, b) => Number(a.key) - Number(b.key));
    rows.push(Object.freeze({id, status: "unknown", rawStatus: rawStatus(r.status), tasks: Object.freeze(tasks)}));
  }
  rows.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return Object.freeze(rows);
}

/**
 * Parses a selected JSON snapshot into an unverified observation. Do not equate
 * sourceSeq to a per-quest event sequence or exportedAt to a task's occurrence
 * time; quest sampling can be cached and attached to newer pose writes.
 * A caller must first observe stable file size/mtime before passing it here.
 */
export function parseWatchkeeperObservation(input: Uint8Array | string): WatchkeeperObservation {
  const r = shape(parseBoundedJson(input), ["at", "seq", "session", "player"],
    ["boat", "runner", "vessel", "quests"]);
  const sourceAt = whole(r.at, MIN_EPOCH_SECONDS, MAX_EPOCH_SECONDS);
  const sourceSeq = whole(r.seq, 1, Number.MAX_SAFE_INTEGER);
  const sourceSession = session(r.session);
  const p = pos(r.player);
  const shipPosition = Object.hasOwn(r, "boat") ? pos(r.boat) : null;
  const rows = readQuests(r.quests);
  // A zero pawn without boat can appear when gameplay isn't available.
  // Never treat this as a visit at world origin or an empty quest catalog.
  const possibleIdle = shipPosition === null && p.x === 0 && p.y === 0 && p.z === 0;
  return Object.freeze({
    source: "watchkeeper-export",
    contract: "0.1.0-beta.12",
    sourceSession, sourceSeq, exportedAt: new Date(sourceAt * 1000).toISOString(),
    gameBuild: null, worldKey: null, questSampleAt: null,
    verification: "unverified", coverage: "unknown", positionFrame: "unverified",
    playerPosition: possibleIdle ? null : p, shipPosition,
    quests: possibleIdle ? null : rows,
  });
}
