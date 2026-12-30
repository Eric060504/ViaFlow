"""Optional postflight for Windows Edge output from tests/phase4.mjs (PyMuPDF)."""
from pathlib import Path

import fitz

root = Path(__file__).resolve().parents[1] / "dist" / "check"
sizes = {"A4": (210, 297), "A3": (297, 420), "A2": (420, 594), "A1": (594, 841)}
cases = {
    "map": (420, 297), "raster": (420, 297),
    "junction": (420, 297), "junction-portrait": (297, 420),
    "dense": (297, 210), "dense-portrait": (210, 297),
}
for key, dims in sizes.items():
    cases[key + "-portrait"] = dims
    cases[key + "-landscape"] = dims[::-1]


def mm(values):
    return tuple(v * 25.4 / 72 for v in values)


def check(name, expected):
    with fitz.open(root / (name + ".pdf")) as doc:
        assert len(doc) == 1
        page = doc[0]
        dims = mm((page.rect.width, page.rect.height))
        assert max(abs(a - b) for a, b in zip(dims, expected)) < .5
        text = page.get_text()
        assert all(t in text for t in ("项目名称", "数据来源", "设计范围"))
        assert not any(t in text for t in ("学号", "姓名", "保存版式", "打印 / PDF", "返回画布"))
        font = ("MicrosoftYaHei" if name == "raster" else
                "SimSun" if name.startswith("A") else "FangSong")
        assert any(font in f[3] and doc.extract_font(f[0])[-1] for f in page.get_fonts())
        assert len(page.get_images()) == int(name == "raster")
        paths = page.get_drawings()
        if name.startswith(("junction", "dense")):
            assert "北直行、北右转" in text and "东西左转" in text
            assert ("周期 416 s" if name.startswith("dense") else "周期 104 s") in text
            if name.startswith("dense"):
                assert "16 东西左转" in text
        else:
            assert "滨江路" in text and "江南大道" in text
            curves = [p for p in paths if p["color"] and min(p["color"]) < .95
                      and any(item[0] == "c" for item in p["items"])]
            assert len(curves) >= 7
        if name == "map":
            assert "道路饱和度分级图" in text and "无数据" in text
            rects = [mm(p["rect"]) for p in paths if p["type"] == "s" and p["items"][0][0] == "re"]
            for target in [(10, 5, 333.35, 270), (338.35, 5, 415, 270),
                           (10, 270, 415, 281.75), (10, 282.75, 415, 292)]:
                assert any(max(abs(a - b) for a, b in zip(r, target)) < .5 for r in rects)
            assert any(span["text"] == "道路饱和度分级图" and abs(span["size"] - 18) < .1
                       for b in page.get_text("dict")["blocks"]
                       for line in b.get("lines", []) for span in line["spans"])
        print(name, tuple(round(x, 2) for x in dims), font, len(paths), "paths")


if __name__ == "__main__":
    for name, expected in cases.items():
        check(name, expected)
