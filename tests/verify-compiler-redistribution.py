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
additional = [["fxhash","0.2.1","c31b6d751ae2c7f11320402d34e41349dd1016f8d5d45e48c4312bc8625af50c"],["glidesort","0.1.2","f2e102e6eb644d3e0b186fc161e4460417880a0a0b87d235f2e5b8fb30f2e9e0"],["seahash","4.1.0","1c107b6f4780854c8b126e228ea8869f4d7b71260f962fefb57b996b8959ba6b"],["krilla","0.6.0","a0ddfec86fec13d068075e14f22a7e217c281f3ed69ddcb427bf3f5d504fd674"],["krilla-svg","0.3.0","f485e1a850201a01dcd8d73e7cf09f2cd4c4cc85c2cd296359094d49336d8ef7"]]
for crate, version, expected in additional:
    archive_name = f"source-{crate}-{version}.crate"
    check(runtime / archive_name, expected)
    with tarfile.open(runtime / archive_name, "r:gz") as archive:
        members = archive.getmembers()
        assert 0 < len(members) < 20000 and all(m.isfile() or m.isdir() for m in members)
        prefix = f"{crate}-{version}/"
        assert all(m.name.startswith(prefix) and ".." not in pathlib.PurePosixPath(m.name).parts for m in members)
        assert any(m.name.endswith("/Cargo.toml") for m in members)
        assert any(m.isfile() and m.name.endswith(".rs") for m in members)
notice = check(runtime / "license-typst-compiler.txt")
assert all(f"source-{crate}-{version}.crate".encode() in notice for crate,version,_ in additional)
assert name.encode() in notice and b"MPL-2.0" in notice
bundle = check(runtime / "license-rust-dependencies.txt")
inventory = json.loads((inventory_dir / "inventory.json").read_text())
for package in inventory["packages"]:
    for entry in package["notices"] + package.get("supplementalEvidence", []):
        checksum = entry["sha256"]
        data = (inventory_dir / "notices" / (checksum + ".txt")).read_bytes()
        assert hashlib.sha256(data).hexdigest() == checksum
        assert b"===== SHA256 " + checksum.encode() + b" =====\n" + data + b"\n" in bundle
assert b"not an attested binary SBOM" in bundle and b"manualReview" in bundle
for decision in inventory['reviewedDispositions']:
    if 'source' in decision:
        check(runtime / decision['source'])
    assert all(digest.encode() in bundle for digest in decision['hashes'])
# The previous Seahash gap is addressed by a supplemental notice, not by
# mislabelling reconstructed attribution as an original upstream license.
assert inventory['remainingNoticeGap'] == []
seahash = [p for p in inventory['packages'] if (p['name'],p['version']) == ('seahash','4.1.0')]
assert len(seahash) == 1 and seahash[0]['license'] == 'MIT'
reviewed = [d for d in inventory['reviewedDispositions'] if (d['name'],d['version']) == ('seahash','4.1.0')]
assert len(reviewed) == 1 and reviewed[0]['declared'] == reviewed[0]['selected'] == 'MIT'
derived = reviewed[0]['derivedNotice']
assert derived == {"file":"seahash-4.1.0-notice.txt","bytes":2388,"sha256":"a7afe04c6230a78ac7456c7e0355fe6a1e73ddae4cc2b2517ff09ca626162e78","scope":"Supplemental redistribution notice from published MIT declaration and exact-version Debian attribution; not original upstream notice","sourceRevision":"94b632aeac099031c373599313d5b5f0acbbaec0"}
assert set(reviewed[0]['hashes']) == {'dd213de338ca98b7ef7a2562bcf4e4214d215d1a8277750a6a72b4e809c8d0dd',derived['sha256']}
assert any(e == {'name':derived['file'],'bytes':derived['bytes'],'sha256':derived['sha256'],'scope':derived['scope']} for e in seahash[0]['supplementalEvidence'])
assert any(e['name']=='Cargo.toml.orig' and e['sha256']=='dd213de338ca98b7ef7a2562bcf4e4214d215d1a8277750a6a72b4e809c8d0dd' for e in seahash[0]['supplementalEvidence'])
assert any((x['name'],x['version']) == ('seahash','4.1.0') for x in inventory['manualReview'])
assert inventory['unresolvedEvidence']['noticeStatus'] == 'supplemental-notice-included'
assert inventory['unresolvedEvidence']['sourceRevision'] == derived['sourceRevision']
assert inventory['unresolvedEvidence']['supplementalNoticeSha256'] == derived['sha256']
assert inventory['unresolvedEvidence']['sourceSha256'] == '1c107b6f4780854c8b126e228ea8869f4d7b71260f962fefb57b996b8959ba6b'
with tarfile.open(runtime / 'source-seahash-4.1.0.crate','r:gz') as archive:
    original = archive.extractfile('seahash-4.1.0/Cargo.toml.orig').read()
    vcs = json.loads(archive.extractfile('seahash-4.1.0/.cargo_vcs_info.json').read())
    assert hashlib.sha256(original).hexdigest() == 'dd213de338ca98b7ef7a2562bcf4e4214d215d1a8277750a6a72b4e809c8d0dd'
    assert b'license = "MIT"' in original and b'ticki <ticki@users.noreply.github.com>' in original and b'Tom Almeida <tom@tommoa.me>' in original
    assert vcs['git']['sha1'] == derived['sourceRevision']
supplemental = (inventory_dir / 'notices' / (derived['sha256']+'.txt')).read_bytes()
assert len(supplemental) == derived['bytes'] and hashlib.sha256(supplemental).hexdigest() == derived['sha256']
assert b'not a recovered original upstream copyright or permission notice' in supplemental
assert b'The above copyright notice and this permission notice shall be included in all' in supplemental
assert b'2019-2021 ticki' in supplemental and b'2019-2021 Tom Almeida' in supplemental
assert inventory['redistributionClearance'] is False
for item in inventory["manualReview"]:
    assert item["name"].encode() in bundle
print("PASS: actual packaged MPL source archive, manifest, original license text and dependency notices inspected.")
