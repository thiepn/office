"""Independent Poppler inspection of the three isolated compiler outputs."""
import pathlib, re, subprocess, sys
root = pathlib.Path(sys.argv[1])
def run(*args):
    return subprocess.check_output(args, text=True)
for browser in ("chromium", "firefox", "webkit"):
    path = root / (browser + ".pdf")
    info = run("pdfinfo", "-f", "1", "-l", "2", str(path))
    assert re.search(r"^Pages:\s+2$", info, re.M), (browser, info)
    dims = re.findall(r"^Page\s+\d+ size:\s+([\d.]+) x ([\d.]+) pts", info, re.M)
    assert len(dims) == 2, (browser, dims)
    for (w, h), (expected_w, expected_h) in zip(dims, ((595.28, 841.89), (792, 612))):
        assert abs(float(w)-expected_w) < 1 and abs(float(h)-expected_h) < 1, (browser,w,h)
    first = run("pdftotext", "-f", "1", "-l", "1", str(path), "-")
    second = run("pdftotext", "-f", "2", "-l", "2", str(path), "-")
    for marker in ("OfficeV3Latin", "Universität Köln", "OfficeV3Korean", "수학", "OfficeV3Footnote", "OfficeV3Row", "OfficeV3Reference"):
        assert marker in first, (browser, marker, first)
    assert "OfficeV3Landscape" in second and "OfficeV3Footnote" not in second, (browser,second)
    subprocess.run(["pdftoppm", "-r", "90", "-png", str(path), str(root / browser)], check=True)
    (root / (browser + "-pdfinfo.txt")).write_text(info)
    print("PASS:", browser, "selectable multilingual text, footnote placement, two physical page geometries")
