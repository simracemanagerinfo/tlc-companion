"""Generate synthetic (not game-exported) TLC-like GVAS for read-only CI.

The synthetic asset IDs are invented and intentionally unrelated to real quests,
locations, users, Steam identifiers or game lore.
"""
from __future__ import annotations

import argparse
import pathlib
import struct


def u32(v):
    return struct.pack("<I", v)


def fs(s):
    v = s.encode("utf-8") + b"\0"
    return u32(len(v)) + v


def td(name, *children):
    return fs(name) + u32(len(children)) + b"".join(children)


def native_type(name, module):
    return td("StructProperty", td(name, td(module)))


def voyage(name):
    return native_type(name, "/Script/Voyage")


def enum(name):
    return td("EnumProperty", td(name, td("/Script/Voyage")), td("ByteProperty"))


def prop(name, typ, value, flags=0):
    return fs(name) + typ + u32(len(value)) + bytes([flags]) + value


def members(*fields):
    return b"".join(fields) + fs("None")


PRIMARY_ASSET = native_type("PrimaryAssetId", "/Script/CoreUObject")
PRIMARY_TYPE = native_type("PrimaryAssetType", "/Script/CoreUObject")


def pid(typ, ident):
    return members(
        prop("PrimaryAssetType", PRIMARY_TYPE, members(prop("Name", td("NameProperty"), fs(typ)))),
        prop("PrimaryAssetName", td("NameProperty"), fs(ident)),
    )


def map_payload(*pairs):
    return u32(0) + u32(len(pairs)) + b"".join(key + val for key, val in pairs)


def quest(ident, status, tasks):
    return pid("SyntheticQuest", ident), members(
        prop("Status", enum("FVoyageQuestStatus"), fs(status)),
        prop("TaskProgress", td("MapProperty", td("ByteProperty"), td("UInt32Property")),
             map_payload(*[(bytes([key]), u32(value)) for key, value in tasks])),
        # Ignored unknown body includes a string that resembles a property name;
        # a bounded reader must not accidentally pick it up.
        prop("SyntheticUnrelated", td("StrProperty"), fs("Completed")),
    )


def group(group_name, *assets):
    return fs("EVoyageDiscoveryGroup::" + group_name), members(
        prop("DataAssets", td("ArrayProperty", PRIMARY_ASSET), u32(len(assets)) + b"".join(pid(t, n) for t, n in assets))
    )


def fixture(version=31, unknown_status=False, duplicate_quest=False, duplicate_task=False, duplicate_location=False):
    first = quest("Example-A", "FVoyageQuestStatus::Completed", [(0, 5)])
    second = quest("Example-A" if duplicate_quest else "Example-B",
                   "FVoyageQuestStatus::FutureEnum" if unknown_status else "FVoyageQuestStatus::InProgress",
                   [(1, 3), (1 if duplicate_task else 2, 0)])
    qstate = prop("QuestState", td("MapProperty", PRIMARY_ASSET, voyage("VoyageQuestData")), map_payload(first, second))
    world = members(
        prop("Quests", voyage("VoyagePlayerQuestData"), members(qstate)),
        # A skipped unrelated blob. Its bytes need not parse as tagged properties.
        prop("PersistentActors", td("ArrayProperty", td("ByteProperty")), b"opaque fake data"),
        prop("Discovered", td("MapProperty", enum("EVoyageDiscoveryGroup"), voyage("VoyageDiscoveryData")),
             map_payload(
                 group("Location", ("SyntheticPOI", "Dock-A"), ("SyntheticPOI", "Dock-A" if duplicate_location else "Dock-B")),
                 group("Item", ("SyntheticItem", "Tool-A")),
                 group("Profession"),
                 group("GameVersion"),
             )),
        prop("Scanned", td("MapProperty", PRIMARY_ASSET, voyage("VoyageScanData")),
             map_payload((pid("SyntheticItem", "Tool-A"), members()))),
        prop("LastUpdateTime", td("Int64Property"), struct.pack("<q", 1735689600)),
    )
    header = (
        b"GVAS" + u32(3) + u32(522) + u32(1018)
        + struct.pack("<HHHI", 5, 8, 2, 0) + fs("UE5")
        + u32(3) + u32(0) + fs("/Script/Voyage.VoyageSaveGame") + b"\0"
    )
    return header + members(
        prop("GameProgress", td("MapProperty", td("StrProperty"), voyage("GameProgress")),
             map_payload((fs("SyntheticWorld"), world))),
        prop("Version", td("IntProperty"), u32(version)),
        # Not a real build; intended to remain compatible with format tests.
        prop("GameBuildLastUpdate", td("IntProperty"), u32(900001)),
    ) + u32(0)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=pathlib.Path)
    parser.add_argument("--version", type=int, choices=(30,31), default=31)
    args = parser.parse_args()
    args.out.parent.mkdir(parents=True, exist_ok=True)
    # This can never overwrite an existing file or save in-place.
    with args.out.open("xb") as f:
        f.write(fixture(version=args.version))


if __name__ == "__main__":
    main()
