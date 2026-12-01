"""Independent inspection of actual downloaded PDFs, not only compiler probes."""
import pathlib, re, subprocess, sys
root = pathlib.Path(sys.argv[1])
def run(*args):
    return subprocess.check_output(args, text=True)
office = list(root.rglob("v3-direct-office.pdf"))
manuscripts = list(root.rglob("v3-direct-manuscript.pdf"))
print_ready = list(root.rglob("v3-direct-print-ready.pdf"))
assert len(office) == len(manuscripts) == len(print_ready) == 3, (office, manuscripts, print_ready)
for path in office + manuscripts + print_ready:
    count = 4 if path.name.endswith("manuscript.pdf") else 2
    info = run("pdfinfo", "-f", "1", "-l", str(count), str(path))
    assert re.search(r"^Pages:\s+" + str(count) + "$", info, re.M), info
    dims = re.findall(r"^Page\s+\d+ size:\s+([\d.]+) x ([\d.]+) pts", info, re.M)
    assert len(dims) == count
    for i, (w,h) in enumerate(dims):
        ew,eh = (595.28,841.89) if i%2==0 else (792,612)
        assert abs(float(w)-ew)<1 and abs(float(h)-eh)<1, (path,i,w,h)
    for i in range(count):
        page_text = run('pdftotext','-f',str(i+1),'-l',str(i+1),'-layout',str(path),'-')
        for marker in ('OfficeV3PortraitHeader','OfficeV3PortraitFooter'):
            assert (marker in page_text) == (i % 2 == 0), (path,i,marker,page_text)
        assert ('OfficeV3Footnote' in page_text) == (i % 2 == 0), (path,i,'footnote reference page')
    text = run("pdftotext","-layout",str(path),"-")
    for marker in ("Universität Köln","수학","OfficeV3Footnote","OfficeV3Row","OfficeV3Theorem","OfficeV3Landscape","OfficeV3Bibliography","OfficeV3Matrix","OfficeV3Cases","OfficeV3Roots"):
        assert marker in text,(path,marker)
    if count==4:
        assert "Theorem 2" in text and "citation [2]" in text
        assert "OfficeV3CrossChapter: Theorem 1" in text, (path, "cross-chapter target not resolved to first chapter", text)
    else:
        assert "OfficeV3CrossChapter" not in text, (path, "source chapter unexpectedly changed")
    fonts = run("pdffonts",str(path))
    for family in ("DejaVuSerif-Bold","DejaVuSerif-Italic","DejaVuSans","DejaVuSansMono","LatinModernMath"):
        assert family in fonts,(path,family)
    (path.with_suffix(".txt")).write_text(info+"\n"+fonts+"\n"+text)
    subprocess.run(["pdftoppm","-r","90","-png",str(path),str(path.with_suffix(""))],check=True)
    print("PASS:",path,"physical pages, embedded fonts, academic content, selectable multilingual text")
