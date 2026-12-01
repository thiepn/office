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

    office = root / (browser + "-office.pdf")
    oi = run("pdfinfo", "-f", "1", "-l", "2", str(office))
    assert re.search(r"^Pages:\s+2$", oi, re.M), (browser, oi)
    odims = re.findall(r"^Page\s+\d+ size:\s+([\d.]+) x ([\d.]+) pts", oi, re.M)
    assert len(odims)==2 and abs(float(odims[0][0])-595.28)<1 and abs(float(odims[1][0])-792)<1
    ofirst = run("pdftotext","-f","1","-l","1",str(office),"-")
    osecond = run("pdftotext","-f","2","-l","2",str(office),"-")
    for marker in ("OfficeV3Source","Universität Köln","수학","OfficeV3Footnote","OfficeV3Row","OfficeV3Reference","OfficeV3Theorem","never.typ"):
        assert marker in ofirst, (browser,marker,ofirst)
    assert "OfficeV3Landscape" in osecond and "OfficeV3Bibliography" in osecond
    subprocess.run(["pdftoppm","-r","90","-png",str(office),str(root/(browser+"-office"))],check=True)
    (root/(browser+"-office-pdfinfo.txt")).write_text(oi)
    print("PASS:",browser,"actual Office document projection")

    fonts = run("pdffonts",str(office))
    for family in ("DejaVuSerif-Bold","DejaVuSerif-Italic","DejaVuSans","DejaVuSansMono","LatinModernMath"):
        assert family in fonts, (browser,family,fonts)
    combined=root/(browser+"-manuscript.pdf")
    ci=run("pdfinfo","-f","1","-l","4",str(combined))
    assert re.search(r"^Pages:\s+4$",ci,re.M), (browser,ci)
    ctext=run("pdftotext","-layout",str(combined),"-")
    for marker in ("Combined manuscript","Theorem 1","Theorem 2","citation [1]","citation [2]","OfficeV3Bibliography"):
        assert marker in ctext,(browser,marker,ctext)
    assert ctext.count("OfficeV3Bibliography")==2
    subprocess.run(["pdftoppm","-r","90","-png",str(combined),str(root/(browser+"-manuscript"))],check=True)
    (root/(browser+"-manuscript-pdfinfo.txt")).write_text(ci)
    print("PASS:",browser,"font variants and combined four-page manuscript with global references")
