"""Inspect actual static release source archive and original notice bytes."""
import hashlib, json, pathlib, sys, tarfile, re
runtime, inventory_dir = map(pathlib.Path, sys.argv[1:])
name = "source-option-ext-0.2.0.crate"
source = runtime / name
manifest = json.loads((runtime / "runtime-manifest.json").read_text())
def check(path, expected=None):
    data = path.read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    if expected is not None:
        assert sha == expected, (path, sha)
    assert manifest["licenses"][path.name] == {"bytes": len(data), "sha256": sha}
    return data
check(source, "04744f49eae99ab78e0d5c0b603ab218f515ea8cfe5a456d7629ad883a3b6e7d")
with tarfile.open(source, "r:gz") as archive:
    members = archive.getmembers()
    assert len(members) < 100 and all(m.isfile() or m.isdir() for m in members)
    assert all(m.name.startswith("option-ext-0.2.0/") and ".." not in pathlib.PurePosixPath(m.name).parts for m in members)
    def read(rel):
        with archive.extractfile("option-ext-0.2.0/" + rel) as f:
            return f.read()
    license = read("LICENSE.txt")
    assert b"Mozilla Public License" in license and b"2.0" in license
    assert b"option-ext" in read("Cargo.toml")
    assert read("src/lib.rs").strip()
notice = check(runtime / "license-typst-compiler.txt")
assert name.encode() in notice and b"MPL-2.0" in notice
bundle = check(runtime / "license-rust-dependencies.txt")
inventory = json.loads((inventory_dir / "inventory.json").read_text())
for package in inventory["packages"]:
    for entry in package["notices"]:
        checksum = entry["sha256"]
        data = (inventory_dir / "notices" / (checksum + ".txt")).read_bytes()
        assert hashlib.sha256(data).hexdigest() == checksum
        assert b"===== SHA256 " + checksum.encode() + b" =====\n" + data + b"\n" in bundle
assert b"not an attested binary SBOM" in bundle and b"manualReview" in bundle
for item in inventory["manualReview"]:
    assert item["name"].encode() in bundle
print("PASS: actual packaged MPL source archive, manifest, original license text and dependency notices inspected.")
