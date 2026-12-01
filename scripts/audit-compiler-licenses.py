"""Collect conservative, source-derived notices for the pinned upstream WASM.

Run on the locked upstream Cargo metadata, not on an inferred npm tree.
Does not execute Cargo build scripts or compile/replace the existing WASM.
An inventory is not proof of the contents of the prebuilt binary.
"""
import argparse, hashlib, json, pathlib, re
UPSTREAM = "0501ced21131dccc68d12c5602cdb20909a52541"
FEATURES = ["web", "misc"]
def sha(data):
    return hashlib.sha256(data).hexdigest()
def collect(meta, source, out):
    packages = {p["id"]: p for p in meta["packages"]}
    nodes = {n["id"]: n for n in meta["resolve"]["nodes"]}
    root = [p for p in packages.values() if p["name"] == "typst-ts-web-compiler"
            and p["version"] == "0.7.0" and pathlib.Path(p["manifest_path"]).parent == source / "packages/compiler"]
    if len(root) != 1:
        raise ValueError("Pinned compiler package not found")
    root_id = root[0]["id"]
    if not set(FEATURES).issubset(nodes[root_id]["features"]):
        raise ValueError("Compiler feature selection mismatch")
    seen, pending = set(), [root_id]
    while pending:
        ident = pending.pop()
        if ident in seen:
            continue
        seen.add(ident)
        for dep in nodes[ident]["deps"]:
            if any(k["kind"] in (None, "build") for k in dep["dep_kinds"]):
                pending.append(dep["pkg"])
    out.mkdir(parents=True, exist_ok=False)
    notices = out / "notices"
    notices.mkdir()
    entries, review = [], []
    for ident in sorted(seen):
        p = packages[ident]
        base = pathlib.Path(p["manifest_path"]).parent.resolve()
        texts = set()
        explicit = p.get("license_file")
        if explicit:
            f = (base / explicit).resolve()
            if f.is_file():
                texts.add(f)
        # Registry packages normally distribute notices at the crate root.
        # Workspace crates may inherit the exact repository's root license.
        candidates = [base]
        if p.get("source") is None or str(p.get("source")).startswith("git+"):
            for parent in base.parents:
                if parent == source or (parent / ".git").exists():
                    candidates.append(parent)
                    break
        for directory in candidates:
            for f in directory.iterdir():
                if f.is_file() and re.match(r"^(licen[cs]e|notice|copying|copyright|unlicense)([_.-].*)?$", f.name, re.I):
                    texts.add(f.resolve())
        records = []
        for f in sorted(texts):
            data = f.read_bytes()
            if len(data) > 2_000_000:
                raise ValueError("Unreasonably large notice: " + p["name"])
            digest = sha(data)
            target = notices / (digest + ".txt")
            if not target.exists():
                target.write_bytes(data)
            records.append({"name": f.name, "sha256": digest, "bytes": len(data)})
        item = {"name": p["name"], "version": p["version"], "source": p.get("source"),
                "repository": p.get("repository"), "license": p.get("license"),
                "features": sorted(nodes[ident]["features"]), "notices": records}
        entries.append(item)
        if not item["license"] or not records:
            review.append({"name": p["name"], "version": p["version"], "reason": "Missing license expression or packaged notice"})
        elif re.search(r"GPL|MPL|EUPL|CDDL|AGPL|LGPL|LicenseRef|BUSL|SSPL", item["license"], re.I):
            review.append({"name": p["name"], "version": p["version"], "reason": "Review license alternatives and source obligations: " + item["license"]})
    report = {"schemaVersion": 1, "upstreamCommit": UPSTREAM, "target": "wasm32-unknown-unknown",
              "requestedFeatures": FEATURES, "cargoLockSha256": sha((source / "Cargo.lock").read_bytes()),
              "scope": "Conservative source graph including normal and build dependencies; not binary attestation",
              "packages": entries, "manualReview": review}
    (out / "inventory.json").write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    (out / "README.txt").write_text("Source-derived compiler dependency license inventory.\n"
        "Review every license expression and any flagged obligations before redistributing.\n"
        "Notices are deduplicated by SHA-256; inventory records their exact correspondence.\n"
        "The stripped prebuilt WASM has no independently verified build SBOM.\n")
    print("Compiler source inventory:", len(entries), "packages;", len(list(notices.iterdir())), "unique notices;", len(review), "manual review flags.")
    for item in review:
        print("REVIEW:", item["name"], item["version"], item["reason"])
if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("metadata", type=pathlib.Path)
    p.add_argument("source", type=pathlib.Path)
    p.add_argument("output", type=pathlib.Path)
    a = p.parse_args()
    collect(json.loads(a.metadata.read_text()), a.source.resolve(strict=True), a.output)
