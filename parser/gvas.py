"""Bounded parser for the UE5 tagged property profile observed in TLC formats 30/31.

Only the structures needed for the companion are interpreted. Unknown property
bodies are skipped within their checked declared bounds, never scanned for strings.
No property is interpreted as mission completion unless its quest Status says so.
"""
from __future__ import annotations

import datetime as dt
import struct
from dataclasses import dataclass

MAX_STRING_BYTES = 64 * 1024
MAX_CONTAINER_COUNT = 100_000
MAX_PROPERTY_COUNT = 10_000
MAX_TYPE_NODES = 128
MAX_TYPE_DEPTH = 16
MAX_ASSET_RECORDS = 4096
MAX_TASK_PAIRS = 32768
MAX_ASSET_ID_CHARS = 512


class SaveError(Exception):
    """Safe, non-sensitive parse or decode error with a stable diagnostic code."""

    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


class Reader:
    def __init__(self, data: memoryview, pos: int = 0, end: int | None = None):
        self.data = data
        self.pos = pos
        self.end = len(data) if end is None else end
        if not 0 <= self.pos <= self.end <= len(data):
            raise SaveError("BOUNDS")

    def take(self, n: int) -> memoryview:
        if n < 0 or n > self.end - self.pos:
            raise SaveError("TRUNCATED_VALUE")
        start = self.pos
        self.pos += n
        return self.data[start:self.pos]

    def skip(self, n: int) -> None:
        self.take(n)

    def number(self, kind: str) -> int:
        n = struct.calcsize("<" + kind)
        return struct.unpack("<" + kind, self.take(n))[0]

    def u8(self) -> int:
        return self.number("B")

    def u32(self) -> int:
        return self.number("I")

    def i32(self) -> int:
        return self.number("i")

    def i64(self) -> int:
        return self.number("q")

    def fstring(self) -> str:
        count = self.i32()
        if count == 0:
            return ""
        size = count if count > 0 else -count * 2
        if size > MAX_STRING_BYTES:
            raise SaveError("STRING_TOO_LARGE")
        raw = bytes(self.take(size))
        try:
            if count > 0:
                if raw[-1:] != b"\0" or b"\0" in raw[:-1]:
                    raise SaveError("STRING_TERMINATOR")
                return raw[:-1].decode("utf-8", "strict")
            if raw[-2:] != b"\0\0":
                raise SaveError("STRING_TERMINATOR")
            decoded = raw[:-2].decode("utf-16-le", "strict")
            if "\0" in decoded:
                raise SaveError("STRING_TERMINATOR")
            return decoded
        except UnicodeDecodeError as exc:
            raise SaveError("STRING_ENCODING") from exc

    def child(self, n: int) -> "Reader":
        start = self.pos
        self.skip(n)
        return Reader(self.data, start, self.pos)

    def require_end(self) -> None:
        if self.pos != self.end:
            raise SaveError("SIZE_MISMATCH")

    def count(self, limit: int = MAX_CONTAINER_COUNT) -> int:
        n = self.u32()
        if n > limit:
            raise SaveError("COUNT_LIMIT")
        return n

    def map_count(self, limit: int = MAX_CONTAINER_COUNT) -> int:
        if self.u32() != 0:
            # Delta/tombstone semantics are not verified for TLC saves.
            raise SaveError("UNSUPPORTED_MAP_DELTA")
        return self.count(limit)


@dataclass(frozen=True)
class TypeName:
    name: str
    children: tuple["TypeName", ...]

    def matches(self, name: str, *children: str) -> bool:
        return self.name == name and tuple(x.name for x in self.children) == children


def type_name(r: Reader, budget: list[int], depth: int = 0) -> TypeName:
    if depth >= MAX_TYPE_DEPTH or budget[0] <= 0:
        raise SaveError("TYPE_LIMIT")
    budget[0] -= 1
    name = r.fstring()
    if not name or len(name) > 1024:
        raise SaveError("TYPE_NAME")
    n = r.count(MAX_TYPE_NODES)
    return TypeName(name, tuple(type_name(r, budget, depth + 1) for _ in range(n)))


@dataclass
class Property:
    type: TypeName
    flags: int
    array_index: int
    value: Reader

    def expect(self, name: str, *children: str, allow_native: bool = False) -> Reader:
        if not self.type.matches(name, *children):
            raise SaveError("UNSUPPORTED_PROPERTY_TYPE")
        if self.array_index or self.flags & 0x30 or (self.flags & 0x08 and not allow_native):
            raise SaveError("UNSUPPORTED_PROPERTY_ENCODING")
        return self.value


def properties(r: Reader) -> dict[str, Property]:
    result: dict[str, Property] = {}
    for _ in range(MAX_PROPERTY_COUNT):
        name = r.fstring()
        if name == "None":
            return result
        if not name or len(name) > 1024:
            raise SaveError("PROPERTY_NAME")
        t = type_name(r, [MAX_TYPE_NODES])
        size = r.u32()
        flags = r.u8()
        # FPropertyTag complete types. Bounds for unknown flag extensions are
        # not verified; fail closed rather than treating extension bytes as value.
        if flags & ~0x3B:  # allowed: index, guid, native, bool true, skipped
            raise SaveError("UNSUPPORTED_PROPERTY_FLAGS")
        array_index = r.u32() if flags & 0x01 else 0
        if flags & 0x02:
            r.skip(16)
        body = r.child(size)
        if name in result:
            raise SaveError("DUPLICATE_PROPERTY")
        result[name] = Property(t, flags, array_index, body)
    raise SaveError("PROPERTY_COUNT_LIMIT")


def required(props: dict[str, Property], name: str) -> Property:
    try:
        return props[name]
    except KeyError as exc:
        raise SaveError("MISSING_REQUIRED_PROPERTY") from exc


def name_value(prop: Property) -> str:
    r = prop.expect("NameProperty")
    value = r.fstring()
    r.require_end()
    if not value or value == "None":
        raise SaveError("MISSING_ASSET_ID")
    return value


def int32_value(prop: Property) -> int:
    r = prop.expect("IntProperty")
    value = r.i32()
    r.require_end()
    return value


def int64_value(prop: Property) -> int:
    r = prop.expect("Int64Property")
    value = r.i64()
    r.require_end()
    return value


def struct_members(prop: Property, struct_type: str) -> dict[str, Property]:
    if not prop.type.children or not prop.type.children[0].matches(struct_type, "/Script/Voyage"):
        raise SaveError("UNSUPPORTED_STRUCT_TYPE")
    r = prop.expect("StructProperty", struct_type)
    result = properties(r)
    r.require_end()
    return result


def require_primary_asset_id(t: TypeName) -> None:
    if not t.matches("StructProperty", "PrimaryAssetId"):
        raise SaveError("UNSUPPORTED_ASSET_TYPE")
    if not t.children[0].matches("PrimaryAssetId", "/Script/CoreUObject"):
        raise SaveError("UNSUPPORTED_ASSET_TYPE")


def require_struct_type(t: TypeName, type_name: str) -> None:
    if not t.matches("StructProperty", type_name) or not t.children[0].matches(type_name, "/Script/Voyage"):
        raise SaveError("UNSUPPORTED_STRUCT_TYPE")


def asset_id(r: Reader) -> tuple[str, str]:
    p = properties(r)
    t = required(p, "PrimaryAssetType")
    if not t.type.matches("StructProperty", "PrimaryAssetType") or not t.type.children[0].matches("PrimaryAssetType", "/Script/CoreUObject"):
        raise SaveError("UNSUPPORTED_ASSET_TYPE")
    body = t.expect("StructProperty", "PrimaryAssetType")
    tp = name_value(required(properties(body), "Name"))
    body.require_end()
    name = name_value(required(p, "PrimaryAssetName"))
    if max(len(tp), len(name)) > MAX_ASSET_ID_CHARS:
        raise SaveError("ASSET_ID_TOO_LARGE")
    if ":" in tp or ":" in name:
        raise SaveError("AMBIGUOUS_ASSET_ID")
    return tp, f"{tp}:{name}"


def quests_from_world(world: dict[str, Property]) -> list[dict]:
    qstate = required(struct_members(required(world, "Quests"), "VoyagePlayerQuestData"), "QuestState")
    r = qstate.expect("MapProperty", "StructProperty", "StructProperty")
    require_primary_asset_id(qstate.type.children[0])
    require_struct_type(qstate.type.children[1], "VoyageQuestData")
    count = r.map_count(MAX_ASSET_RECORDS)
    task_pairs = 0
    result = []
    seen = set()
    for _ in range(count):
        tp, ident = asset_id(r)
        if ident in seen:
            raise SaveError("DUPLICATE_ASSET_ID")
        seen.add(ident)
        p = properties(r)
        raw_status = ""
        status = "unknown"
        if "Status" in p:
            prop = p["Status"]
            status_reader = prop.expect("EnumProperty", "FVoyageQuestStatus", "ByteProperty")
            if not prop.type.children[0].matches("FVoyageQuestStatus", "/Script/Voyage"):
                raise SaveError("UNSUPPORTED_STATUS_ENUM")
            raw_status = status_reader.fstring()
            if len(raw_status) > 256:
                raise SaveError("STATUS_TOO_LARGE")
            status_reader.require_end()
            status = {
                "FVoyageQuestStatus::Completed": "completed",
                "FVoyageQuestStatus::InProgress": "inProgress",
            }.get(raw_status, "unknown")
        tasks: list[dict] = []
        if "TaskProgress" in p:
            tr = p["TaskProgress"].expect("MapProperty", "ByteProperty", "UInt32Property")
            total = tr.map_count(256)
            task_pairs += total
            if task_pairs > MAX_TASK_PAIRS:
                raise SaveError("TASK_PAIR_LIMIT")
            keys = set()
            for _ in range(total):
                key = str(tr.u8())
                if key in keys:
                    raise SaveError("DUPLICATE_TASK_KEY")
                keys.add(key)
                tasks.append({"key": key, "value": tr.u32()})
            tr.require_end()
            tasks.sort(key=lambda t: int(t["key"]))
        result.append({"id": ident, "assetType": tp, "status": status, "rawStatus": raw_status, "tasks": tasks})
    r.require_end()
    return sorted(result, key=lambda x: x["id"])


def discoveries_from_world(world: dict[str, Property]) -> dict[str, list[str]]:
    prop = required(world, "Discovered")
    r = prop.expect("MapProperty", "EnumProperty", "StructProperty")
    enum = prop.type.children[0]
    if not enum.matches("EnumProperty", "EVoyageDiscoveryGroup", "ByteProperty"):
        raise SaveError("UNSUPPORTED_DISCOVERY_ENUM")
    if not enum.children[0].matches("EVoyageDiscoveryGroup", "/Script/Voyage"):
        raise SaveError("UNSUPPORTED_DISCOVERY_ENUM")
    require_struct_type(prop.type.children[1], "VoyageDiscoveryData")
    names = {
        "EVoyageDiscoveryGroup::Location": "locations",
        "EVoyageDiscoveryGroup::Item": "items",
        "EVoyageDiscoveryGroup::Profession": "professions",
        "EVoyageDiscoveryGroup::GameVersion": "gameVersions",
    }
    result: dict[str, list[str]] = {key: [] for key in names.values()}
    seen = set()
    for _ in range(r.map_count(128)):
        group = r.fstring()
        if group in seen:
            raise SaveError("DUPLICATE_DISCOVERY_GROUP")
        seen.add(group)
        p = properties(r)
        data = required(p, "DataAssets")
        dr = data.expect("ArrayProperty", "StructProperty")
        require_primary_asset_id(data.type.children[0])
        assets = [asset_id(dr)[1] for _ in range(dr.count(MAX_ASSET_RECORDS))]
        dr.require_end()
        if len(assets) != len(set(assets)):
            raise SaveError("DUPLICATE_ASSET_ID")
        if group in names:
            result[names[group]] = sorted(assets)
    r.require_end()
    return result


def scans_from_world(world: dict[str, Property]) -> list[str]:
    prop = required(world, "Scanned")
    r = prop.expect("MapProperty", "StructProperty", "StructProperty")
    require_primary_asset_id(prop.type.children[0])
    require_struct_type(prop.type.children[1], "VoyageScanData")
    seen = set()
    for _ in range(r.map_count(MAX_ASSET_RECORDS)):
        ident = asset_id(r)[1]
        if ident in seen:
            raise SaveError("DUPLICATE_ASSET_ID")
        seen.add(ident)
        properties(r)  # timestamps/counts are not yet interpreted as completion.
    r.require_end()
    return sorted(seen)


def gvas_snapshot(data: memoryview, content_hash: str, mtime: float) -> dict:
    r = Reader(data)
    if bytes(r.take(4)) != b"GVAS":
        raise SaveError("INVALID_GVAS_MAGIC")
    if (r.u32(), r.u32(), r.u32()) != (3, 522, 1018):
        raise SaveError("UNSUPPORTED_GVAS_HEADER")
    # UE engine version: major/minor/patch, changelist, branch.
    if r.number("H") != 5:
        raise SaveError("UNSUPPORTED_ENGINE_VERSION")
    r.skip(8)
    r.fstring()
    if r.u32() != 3:
        raise SaveError("UNSUPPORTED_CUSTOM_VERSION_FORMAT")
    r.skip(20 * r.count(8192))
    if r.fstring() != "/Script/Voyage.VoyageSaveGame":
        raise SaveError("NOT_TLC_GAME_SAVE")
    if r.u8() != 0:
        raise SaveError("UNSUPPORTED_ROOT_SERIALIZATION")
    root = properties(r)
    if bytes(r.take(4)) != bytes(4):
        raise SaveError("UNSUPPORTED_ROOT_TRAILER")
    r.require_end()
    version = int32_value(required(root, "Version"))
    if version not in (30, 31):
        raise SaveError("UNSUPPORTED_SAVE_FORMAT")
    build = int32_value(required(root, "GameBuildLastUpdate"))
    if build <= 0:
        raise SaveError("INVALID_BUILD")
    gp = required(root, "GameProgress")
    wr = gp.expect("MapProperty", "StrProperty", "StructProperty")
    require_struct_type(gp.type.children[1], "GameProgress")
    if wr.map_count(32) != 1:
        raise SaveError("AMBIGUOUS_GAME_WORLD")
    wr.fstring()  # map key is not proven to identify a unique player world
    world = properties(wr)
    wr.require_end()
    quests = quests_from_world(world)
    discoveries = discoveries_from_world(world)
    scans = scans_from_world(world)
    warnings = ["WORLD_ID_UNVERIFIED", "COORDINATES_UNVERIFIED", "TASK_VALUES_RAW"]
    timestamp = mtime
    if "LastUpdateTime" in world:
        recorded = int64_value(world["LastUpdateTime"])
        if 946684800 <= recorded < 4102444800:  # 2000 to 2100 UTC
            timestamp = recorded
        else:
            warnings.append("TIMESTAMP_FROM_FILE_MTIME")
    else:
        warnings.append("TIMESTAMP_FROM_FILE_MTIME")
    try:
        saved_at = dt.datetime.fromtimestamp(timestamp, dt.UTC).isoformat().replace("+00:00", "Z")
    except (ValueError, OverflowError, OSError):
        saved_at = None
        warnings.append("TIMESTAMP_UNAVAILABLE")
    if any(q["status"] == "unknown" for q in quests):
        warnings.append("UNKNOWN_QUEST_STATUS")
    return {
        "schemaVersion": 1,
        "gameBuild": str(build),
        "formatVersion": version,
        "savedAt": saved_at,
        "source": "save",
        "contentHash": content_hash,
        "worldKey": None,
        "quests": quests,
        "discoveries": discoveries,
        "scans": scans,
        "locations": [],
        "playerPosition": None,
        "shipPosition": None,
        "warnings": warnings,
    }
