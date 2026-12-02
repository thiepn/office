"""Package source-derived original notice bytes without claiming binary attestation."""
import hashlib, json, pathlib, re, sys
LOCK = "4fc60dd9870345092d77720da8d1b767d1370e9c180771e46de30c02004dcd46"
REV = "0501ced21131dccc68d12c5602cdb20909a52541"
def digest(data):
    return hashlib.sha256(data).hexdigest()
def bundle(root):
    inventory = json.loads((root / "inventory.json").read_text())
    if (inventory["upstreamCommit"], inventory["cargoLockSha256"], inventory["target"],
        inventory["requestedFeatures"]) != (REV, LOCK, "wasm32-unknown-unknown", ["web", "misc"]):
        raise ValueError("Unexpected compiler source inventory")
    if len(inventory["packages"]) != 414:
        raise ValueError("Source dependency graph differs from audited baseline")
    records = {}
    for package in inventory["packages"]:
        for record in package["notices"] + package.get("supplementalEvidence", []):
            checksum = record["sha256"]
            if not re.fullmatch("[a-f0-9]{64}", checksum):
                raise ValueError("Invalid notice digest")
            data = (root / "notices" / (checksum + ".txt")).read_bytes()
            if digest(data) != checksum or len(data) != record["bytes"]:
                raise ValueError("Notice integrity failure: " + checksum)
            records[checksum] = data
    if len(records) < 234:
        raise ValueError("Known recovered notice evidence is missing")
    header = ("Office compiler third-party notices\n"
              "Conservative locked source graph, not an attested binary SBOM.\n"
              "Original notice bytes, published declarations and explicitly identified supplemental notices follow the package inventory.\n"
              "Unresolved manual-review flags are retained below; this is not redistribution clearance.\n\n")
    output = [header.encode(), json.dumps(inventory, ensure_ascii=False, sort_keys=True, indent=2).encode(), b"\n"]
    for checksum, data in sorted(records.items()):
        output.extend([("\n===== SHA256 " + checksum + " =====\n").encode(), data, b"\n"])
    return b"".join(output)
if __name__ == "__main__":
    root, dest = map(pathlib.Path, sys.argv[1:])
    data = bundle(root)
    if not data or len(data) > 25 * 1024 * 1024:
        raise ValueError("Invalid notice bundle size")
    with dest.open("xb") as f:
        f.write(data)
    print("Packaged source-derived notices:", len(data), digest(data))
