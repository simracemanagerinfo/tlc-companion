"""Build an unsigned development MSIX from an already-tested unpacked Windows candidate.

No registration, signing, Store submission or deployment. Use actual Partner Center
identity and publisher values for a future Store candidate, never the dev identity.
"""
from __future__ import annotations

import argparse
import os
import pathlib
import re
import shutil
import struct
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from urllib.parse import unquote
import zlib

BASE = "http://schemas.microsoft.com/appx/manifest/foundation/windows10"
UAP = "http://schemas.microsoft.com/appx/manifest/uap/windows10"
UAP10 = UAP + "/10"
RESCAP = "http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
OID = "OID.2.25.311729368913984317654407730594956997722=1"
for prefix, uri in [("", BASE), ("uap", UAP), ("uap10", UAP10), ("rescap", RESCAP)]:
    ET.register_namespace(prefix, uri)

def tag(ns: str, element: str) -> str:
    return f"{{{ns}}}{element}"

def logo(path: pathlib.Path, n: int) -> None:
    # Original neutral test artwork, not the game's or Store's branding.
    def pixel(x: int, y: int) -> bytes:
        xx, yy = x / n, y / n
        dark = (19, 32, 45, 255)
        teal = (73, 203, 184, 255)
        if 0.18 < xx < 0.81 and 0.18 < yy < 0.81 and (
            abs(yy - (xx + .13)) < .055 and xx < .45
            or abs(yy - (.97 - xx)) < .055 and xx >= .41
        ):
            return bytes(teal)
        return bytes(dark)
    def chunk(name: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data) & 0xFFFFFFFF)
    rows = b"".join(b"\x00" + b"".join(pixel(x, y) for x in range(n)) for y in range(n))
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", n, n, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))

def stage(source: pathlib.Path, target: pathlib.Path, identity: str, publisher: str, display: str, version: str) -> None:
    if not (source / "TLC Companion.exe").is_file():
        raise ValueError("unpacked application executable missing")
    if target.exists():
        raise ValueError("staging directory must not exist")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.-]{2,49}", identity):
        raise ValueError("invalid MSIX identity name")
    if not re.fullmatch(r"\d+(?:\.\d+){3}", version) or any(int(v) > 65535 for v in version.split(".")):
        raise ValueError("invalid four-part MSIX version")
    for item in source.rglob("*"):
        if item.is_symlink():
            raise ValueError("unexpected symlink in unpacked application")
    shutil.copytree(source, target)
    assets = target / "TlcPackageAssets"
    assets.mkdir()
    for name, n in [("StoreLogo.png",50), ("Square44x44Logo.png",44), ("Square150x150Logo.png",150)]:
        logo(assets / name, n)
    pkg = ET.Element(tag(BASE, "Package"), {"IgnorableNamespaces":"uap uap10 rescap"})
    ET.SubElement(pkg, tag(BASE,"Identity"), Name=identity, Publisher=publisher, Version=version, ProcessorArchitecture="x64")
    props = ET.SubElement(pkg, tag(BASE,"Properties"))
    for name, value in [("DisplayName","TLC Companion"),("PublisherDisplayName",display),("Description","Independent offline progress companion"),("Logo","TlcPackageAssets\\StoreLogo.png")]:
        ET.SubElement(props, tag(BASE,name)).text=value
    resources = ET.SubElement(pkg, tag(BASE,"Resources"))
    # Default language declaration; IT/EN are app-level settings, no PRI resources.
    ET.SubElement(resources, tag(BASE,"Resource"), Language="en-us")
    deps = ET.SubElement(pkg, tag(BASE,"Dependencies"))
    ET.SubElement(deps, tag(BASE,"TargetDeviceFamily"), Name="Windows.Desktop", MinVersion="10.0.22000.0", MaxVersionTested="10.0.26100.0")
    apps = ET.SubElement(pkg, tag(BASE,"Applications"))
    app = ET.SubElement(apps, tag(BASE,"Application"), {"Id":"App","Executable":"TLC Companion.exe",tag(UAP10,"RuntimeBehavior"):"packagedClassicApp",tag(UAP10,"TrustLevel"):"mediumIL"})
    ET.SubElement(app, tag(UAP,"VisualElements"), DisplayName="TLC Companion", Description="Offline progress companion", Square150x150Logo="TlcPackageAssets\\Square150x150Logo.png", Square44x44Logo="TlcPackageAssets\\Square44x44Logo.png", BackgroundColor="#13202D")
    caps = ET.SubElement(pkg, tag(BASE,"Capabilities"))
    ET.SubElement(caps,tag(RESCAP,"Capability"),Name="runFullTrust")
    manifest = target/"AppxManifest.xml"
    if manifest.exists():
        raise ValueError("unexpected existing manifest")
    ET.indent(pkg)
    ET.ElementTree(pkg).write(manifest,encoding="utf-8",xml_declaration=True)

def find_makeappx() -> pathlib.Path:
    tool = shutil.which("makeappx.exe")
    if tool:
        return pathlib.Path(tool)
    kits = pathlib.Path(os.environ.get("ProgramFiles(x86)",r"C:\Program Files (x86)")) / "Windows Kits" / "10" / "bin"
    options = sorted(kits.glob("*/x64/makeappx.exe"), key=lambda p:p.parent.parent.name, reverse=True)
    if not options:
        raise FileNotFoundError("Windows SDK MakeAppx.exe not found")
    return options[0]

def check_archive(output: pathlib.Path) -> None:
    with zipfile.ZipFile(output) as z:
        names = {unquote(n.replace("\\","/"), errors="strict").lstrip("/").lower() for n in z.namelist()}
        required = {"appxmanifest.xml","appxblockmap.xml","tlc companion.exe","resources/tlc-save-reader.exe","resources/tlc-kraken-decoder.exe"}
        if missing := required - names:
            raise ValueError("MSIX missing required entries: " + ", ".join(sorted(missing)))
        if "appxsignature.p7x" in names:
            raise ValueError("unexpected signature")

def main() -> None:
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source",type=pathlib.Path,required=True)
    p.add_argument("--output",type=pathlib.Path,required=True)
    p.add_argument("--version",default="0.1.0.0")
    p.add_argument("--identity")
    p.add_argument("--publisher")
    p.add_argument("--publisher-display")
    args=p.parse_args()
    explicit=[args.identity,args.publisher,args.publisher_display]
    if any(explicit) and not all(explicit):
        p.error("provide all three Partner Center identity/publisher settings, or none for development")
    if args.publisher and OID in args.publisher:
        p.error("use the default development identity for unsigned tests")
    out=args.output.resolve()
    if out.exists() or out.suffix.lower()!=".msix":
        p.error("output must be a new .msix file")
    out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="tlc-msix-") as tmp:
        target=pathlib.Path(tmp)/"stage"
        stage(args.source.resolve(),target,args.identity or "GameFacility.TLCCompanion.Dev",
              args.publisher or "CN=TLCCompanionDevelopment, "+OID,
              args.publisher_display or "TLC Companion Development",args.version)
        subprocess.run([str(find_makeappx()),"pack","/d",str(target),"/p",str(out)],check=True,timeout=300)
    check_archive(out)
    print("Unsigned MSIX built and archive entries verified. No installation or Store submission.")

if __name__=="__main__":
    main()
