"""Verify actual Chromium PDFs with Poppler. No network or paid dependencies."""
import pathlib
import re
import subprocess
import zipfile

root = pathlib.Path("test-results")
def artifact(name):
    matches=list(root.rglob(name))
    assert len(matches)==1, (name, matches)
    return matches[0]
def output(*args):
    return subprocess.check_output(args, text=True)
def text(name):
    return output("pdftotext", str(artifact(name)), "-")
def pages(name):
    info=output("pdfinfo",str(artifact(name)))
    return int(re.search(r"^Pages:\s+(\d+)$",info,re.M).group(1))
line=text("v2-line-pagination.pdf")
assert pages("v2-line-pagination.pdf")>=2
assert "START Word 1" in line
assert re.findall(r"\bWord\s+(\d+)\b",line)==[str(i) for i in range(1,261)], "Paragraph text missing, duplicated or reordered"
row=text("v2-row-pagination.pdf")
assert pages("v2-row-pagination.pdf")>=2
assert len(re.findall(r"\bHeading\b",row))>=2, "Table header must repeat"
assert re.findall(r"\bRow\s+(\d+)\b",row)==[str(i) for i in range(1,46)], "Table rows missing, duplicated or reordered"
section=artifact("v2-section-layout.pdf")
assert pages(section.name)==2, "Expected exactly two named pages"
info=output("pdfinfo","-f","1","-l","2",str(section))
sizes=re.findall(r"Page\s+(\d+)\s+size:\s+([\d.]+)\s+x\s+([\d.]+)",info)
assert len(sizes)==2, info
assert abs(float(sizes[0][1])-595.28)<3 and abs(float(sizes[0][2])-841.89)<3, sizes
assert abs(float(sizes[1][1])-792)<3 and abs(float(sizes[1][2])-612)<3, sizes
p1=output("pdftotext","-f","1","-l","1",str(section),"-")
p2=output("pdftotext","-f","2","-l","2",str(section),"-")
assert "SECTION ONE" in p1 and "SECTION TWO" not in p1
assert "SECTION TWO" in p2 and "SECTION TWO HEADER" in p2 and "SECOND FOOTER" in p2
print("PASS: actual paragraph text, repeated table headers, row order and mixed A4/Letter PDF geometry")

for stem in ("v2-line-pagination", "v2-row-pagination"):
    baseline = stem + "-zoom-100.pdf"
    for zoom in (75, 125):
        variant = f"{stem}-zoom-{zoom}.pdf"
        assert pages(variant) == pages(baseline), (variant, "physical page count changed")
        assert re.sub(r"\s+", " ", text(variant)).strip() == re.sub(r"\s+", " ", text(baseline)).strip(), (variant, "text changed")
        def sizes(name):
            info = output("pdfinfo", "-f", "1", "-l", str(pages(name)), str(artifact(name)))
            return re.findall(r"Page\s+\d+\s+size:\s+([\d.]+)\s+x\s+([\d.]+)", info)
        assert sizes(variant) and sizes(variant) == sizes(baseline), (variant, "page geometry changed")
print("PASS: actual multipage paragraph/table PDF text, page counts and physical geometry are invariant at 75%, 100% and 125% zoom")

for stem in ("v2-line-pagination", "v2-row-pagination"):
    with zipfile.ZipFile(artifact(stem + "-zoom-100.docx")) as reference:
        for zoom in (75, 125):
            with zipfile.ZipFile(artifact(f"{stem}-zoom-{zoom}.docx")) as variant:
                names = sorted(reference.namelist())
                assert sorted(variant.namelist()) == names
                for name in names:
                    assert reference.read(name) == variant.read(name), (stem, zoom, name)
print("PASS: Word export package parts invariant at 75%, 100% and 125% view zoom")
