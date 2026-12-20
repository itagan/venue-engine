"""Check installed SDKs and lock files against a revision's local tarballs."""
import base64
import hashlib
import json
from pathlib import Path
import sys
import tarfile

def verify(condition, label):
    if not condition:
        raise SystemExit(f"SDK mismatch: {label}")

manifest = Path(sys.argv[1]).resolve()
data = json.loads(manifest.read_text())
workspace = Path(__file__).resolve().parents[2]
for filename, digest in data["files"].items():
    archive = manifest.parent / filename
    raw = archive.read_bytes()
    verify(hashlib.sha256(raw).hexdigest() == digest, filename)
    integrity = "sha512-" + base64.b64encode(hashlib.sha512(raw).digest()).decode()
    with tarfile.open(archive) as tar:
        package = json.load(tar.extractfile("package/package.json"))
        name = package["name"]
        version = data["version"]
        verify(package["version"] == version, name)
        consumers = ["smart-seating-platform/apps/admin-web"]
        if name == "@itagan/venue-engine":
            consumers += ["smart-seating-platform/apps/h5-web", "easy-events"]
        else:
            verify(package["peerDependencies"]["@itagan/venue-engine"] == version, name)
        for consumer in consumers:
            root = workspace / consumer
            lock = json.loads((root / "package-lock.json").read_text())["packages"]
            installed = root / "node_modules" / name
            entry = lock["node_modules/" + name]
            verify(entry["integrity"] == integrity and entry["version"] == version, consumer)
            verify(json.loads((installed / "package.json").read_text())["version"] == version, installed)
            for file in tar.getnames():
                if file.startswith("package/dist/"):
                    relative = file.removeprefix("package/")
                    content = tar.extractfile(file).read()
                    verify((installed / relative).read_bytes() == content, installed / relative)
                    # Independent declaration builds can reorder TS union members.
                    # Installed declarations above must still match the tarball byte for byte.
                    if relative.endswith(".js"):
                        verify((workspace / "venue-engine/packages" / name.split("/")[-1] / relative).read_bytes() == content, relative)
            print(consumer, name, version, "OK")
