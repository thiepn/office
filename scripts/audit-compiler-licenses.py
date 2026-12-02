"""Collect conservative, source-derived notices for the pinned upstream WASM.

Run on the locked upstream Cargo metadata, not on an inferred npm tree.
Does not execute Cargo build scripts or compile/replace the existing WASM.
An inventory is not proof of the contents of the prebuilt binary.
"""
import argparse, hashlib, json, pathlib, re, os, subprocess, tempfile
UPSTREAM = "0501ced21131dccc68d12c5602cdb20909a52541"
FEATURES = ["web", "misc"]
def sha(data):
    return hashlib.sha256(data).hexdigest()
NOTICE_PATTERN = re.compile(r"^(licen[cs]es?|notice|copying|copyright|unlicense)([_.-].*)?$", re.I)
def upstream_notices(package, base):
    """Recover missing crate notices from exact public VCS objects; no checkout.
    Recovered notices remain candidates for manual applicability review.
    """
    repo = (package.get("repository") or "").rstrip("/")
    # Cargo metadata sometimes points at a workspace subdirectory on GitHub.
    # The crate's published VCS metadata, not the floating URL, selects the revision.
    if package["name"] == "zune-core" and package["version"] == "0.4.12" and not repo:
        repo = "https://github.com/etemesi254/zune-image"
    match = re.fullmatch(r"(https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)(?:/tree/[^/]+(?:/[^?#]*)?)?", repo)
    if match:
        repo = match.group(1).removesuffix(".git")
    elif repo == "https://gitlab.redox-os.org/redox-os/seahash":
        pass
    else:
        return [], "No approved public source repository"
    try:
        info = json.loads((base / ".cargo_vcs_info.json").read_text())
        git = info["git"]
        revision = git["sha1"]
        subpath = info.get("path_in_vcs", "")
        if git.get("dirty") or not re.fullmatch(r"[a-f0-9]{40}", revision):
            return [], "No clean exact published VCS revision"
        if subpath and (not re.fullmatch(r"[A-Za-z0-9_. /-]+", subpath) or any(x in ("", ".", "..") for x in subpath.split("/"))):
            return [], "Invalid published package path"
        env = dict(os.environ, GIT_TERMINAL_PROMPT="0", GIT_CONFIG_NOSYSTEM="1")
        with tempfile.TemporaryDirectory(prefix="office-notices-") as temp:
            def run(*args):
                return subprocess.run(["git", "-c", "credential.helper=", "-c", "protocol.file.allow=never",
                    "-c", "protocol.ext.allow=never", "-c", "core.hooksPath=/dev/null", *args],
                    cwd=temp, env=env, check=True, stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE, timeout=60).stdout
            run("init", "--bare", "-q")
            run("fetch", "--depth=1", "--no-tags", "--no-recurse-submodules", repo.rstrip("/"), revision)
            if run("rev-parse", "FETCH_HEAD").decode().strip() != revision:
                raise ValueError("Unexpected fetched revision")
            candidates = []
            parents = list(pathlib.PurePosixPath(subpath).parents) if subpath else []
            folders = [subpath, *[str(p) for p in parents if str(p) != "."], ""]
            for folder in dict.fromkeys(folders):
                tree = revision + (":" + folder if folder else "")
                for entry in run("ls-tree", "-z", tree).split(b"\0"):
                    if not entry:
                        continue
                    header, name = entry.split(b"\t", 1)
                    if header.split()[1] != b"blob":
                        continue
                    name = name.decode("utf-8")
                    if not NOTICE_PATTERN.fullmatch(name):
                        continue
                    path = (folder + "/" if folder else "") + name
                    data = run("show", revision + ":" + path)
                    if not data or len(data) > 2_000_000:
                        raise ValueError("Invalid recovered notice size")
                    candidates.append((name, data, {"repository": repo, "revision": revision, "path": path}))
            return candidates, "Exact published VCS revision inspected"
    except (OSError, KeyError, TypeError, ValueError, subprocess.SubprocessError) as exc:
        return [], "Exact VCS notice recovery unavailable: " + type(exc).__name__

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
                if f.is_file() and NOTICE_PATTERN.fullmatch(f.name):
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
        recovery = None
        if not records and str(p.get("source")).startswith("registry+"):
            recovered, recovery = upstream_notices(p, base)
            for name, data, provenance in recovered:
                digest = sha(data)
                target = notices / (digest + ".txt")
                if not target.exists():
                    target.write_bytes(data)
                records.append({"name": name, "sha256": digest, "bytes": len(data), "upstream": provenance})
        # Published declarations and in-file license headers are useful exact
        # evidence, but are not automatically treated as complete notice texts.
        supplemental = []
        if not records and (p["name"], p["version"]) in {("fxhash", "0.2.1"), ("glidesort", "0.1.2"), ("seahash", "4.1.0")}:
            for rel in ("Cargo.toml.orig", "Cargo.toml", "README.md", "README", "lib.rs", "src/lib.rs"):
                f = base / rel
                if not f.is_file():
                    continue
                raw = f.read_bytes()
                if len(raw) > 2_000_000:
                    raise ValueError("Oversized source evidence")
                # Preserve published metadata/readme bytes; for source code retain
                # only the original leading header lines. No invented attribution.
                if rel.endswith(".rs"):
                    raw = b"".join(raw.splitlines(keepends=True)[:32])
                if not re.search(rb"licen[cs]e|copyright|SPDX", raw, re.I):
                    continue
                checksum = sha(raw)
                target = notices / (checksum + ".txt")
                if not target.exists():
                    target.write_bytes(raw)
                supplemental.append({"name": rel, "sha256": checksum, "bytes": len(raw), "scope": "Published declaration/header; not complete original notice"})
        item = {"name": p["name"], "version": p["version"], "source": p.get("source"),
                "repository": p.get("repository"), "license": p.get("license"),
                "features": sorted(nodes[ident]["features"]), "notices": records}
        if (p['name'], p['version']) == ('krilla', '0.6.0'):
            icc = (base / 'icc/LICENSE').read_bytes()
            checksum = sha(icc)
            if checksum != '469d87b5fa48f8aaf69e25f4fcac3a309c97dbb7d561b917638abdb640e004d9':
                raise ValueError('Unexpected ICC source license')
            (notices / (checksum + '.txt')).write_bytes(icc)
            supplemental.append({'name':'icc/LICENSE','sha256':checksum,'bytes':len(icc),'scope':'Original bundled ICC profile CC0 license'})
        entries.append(item)
        if supplemental:
            item['supplementalEvidence'] = supplemental
        if recovery:
            item["noticeRecovery"] = recovery
        if not item["license"] or not records:
            review.append({"name": p["name"], "version": p["version"], "reason": "Missing license expression or packaged notice" + ("; " + recovery if recovery else "")})
        elif p["name"] in ("krilla", "krilla-svg") and p["version"] in ("0.6.0", "0.3.0"):
            review.append({"name": p["name"], "version": p["version"], "reason": "Upstream NOTICE identifies resvg-derived MPL-covered code; exact source and applicability review required"})
        elif any("upstream" in record for record in records):
            review.append({"name": p["name"], "version": p["version"], "reason": "Exact published VCS notice candidates recovered; verify applicability: " + item["license"]})
        elif re.search(r"GPL|MPL|EUPL|CDDL|AGPL|LGPL|LicenseRef|BUSL|SSPL", item["license"], re.I):
            review.append({"name": p["name"], "version": p["version"], "reason": "Review license alternatives and source obligations: " + item["license"]})
    # Reviewed dispositions apply only to the exact observed package/version,
    # declared expression and original notice digests. Source obligations are
    # conditional on separate verification of the actual static package.
    review_file = pathlib.Path(__file__).resolve().parents[1] / 'compiler/licenses/reviewed-notices.json'
    decisions = json.loads(review_file.read_text())
    if decisions['schemaVersion'] != 1 or decisions['upstreamCommit'] != UPSTREAM:
        raise ValueError('Invalid reviewed license baseline')
    by_key = {(p['name'], p['version']):p for p in entries}
    reviewed = []
    for decision in decisions['rules']:
        key = (decision['name'], decision['version'])
        package = by_key.get(key)
        if not package or package['license'] != decision['declared']:
            raise ValueError('Reviewed license expression changed: ' + str(key))
        own = {r['sha256'] for r in package['notices'] + package.get('supplementalEvidence', [])}
        # Shared standard Apache/MPL texts may be supplied by another crate;
        # at least one original package-specific record must also match.
        expected = set(decision['hashes'])
        # Preserve the requirement for original crate-specific evidence before
        # registering the explicitly labelled, downstream-derived notice.
        if not expected.intersection(own):
            raise ValueError('Reviewed original notice evidence changed: ' + str(key))
        if 'derivedNotice' in decision:
            derived = decision['derivedNotice']
            if (key != ('seahash', '4.1.0') or decision['declared'] != 'MIT'
                    or derived != {"file":"seahash-4.1.0-notice.txt","bytes":2388,"sha256":"a7afe04c6230a78ac7456c7e0355fe6a1e73ddae4cc2b2517ff09ca626162e78","scope":"Supplemental redistribution notice from published MIT declaration and exact-version Debian attribution; not original upstream notice","sourceRevision":"94b632aeac099031c373599313d5b5f0acbbaec0"}
                    or 'dd213de338ca98b7ef7a2562bcf4e4214d215d1a8277750a6a72b4e809c8d0dd' not in own
                    or derived['sha256'] not in expected):
                raise ValueError('Unexpected supplemental notice disposition')
            data = (review_file.parent / derived['file']).read_bytes()
            if len(data) != derived['bytes'] or sha(data) != derived['sha256']:
                raise ValueError('Supplemental Seahash notice integrity mismatch')
            target = notices / (derived['sha256'] + '.txt')
            if target.exists() and target.read_bytes() != data:
                raise ValueError('Supplemental notice collision')
            target.write_bytes(data)
            package.setdefault('supplementalEvidence', []).append({
                'name': derived['file'], 'bytes': len(data), 'sha256': derived['sha256'],
                'scope': derived['scope']})
        if any(not (notices / (digest + '.txt')).is_file() for digest in expected):
            raise ValueError('Reviewed notice evidence changed: ' + str(key))
        if any(sha((notices / (digest + '.txt')).read_bytes()) != digest for digest in expected):
            raise ValueError('Reviewed notice hash mismatch: ' + str(key))
        reviewed.append(decision)
        # Keep the original flags in the evidence. A review disposition is not
        # a release authorization, especially where a source package is needed.
    report = {"schemaVersion": 1, "upstreamCommit": UPSTREAM, "target": "wasm32-unknown-unknown",
              "requestedFeatures": FEATURES, "cargoLockSha256": sha((source / "Cargo.lock").read_bytes()),
              "scope": "Conservative source graph including normal and build dependencies; not binary attestation",
              "packages": entries, "manualReview": review, "reviewedDispositions": reviewed,
              "remainingNoticeGap": [r for r in review if (r['name'],r['version']) not in {(x['name'],x['version']) for x in reviewed}],
              "unresolvedEvidence": decisions["unresolvedEvidence"], "redistributionClearance": False}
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
