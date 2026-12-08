#!/usr/bin/env python3
"""Renders the App Store screenshots: a caption over the brand background, with a real capture below.

    python3 ios/AppStore/screenshots/render.py

Reads the captures from input/<lang>/<id>.png (portrait or landscape; landscape ones are turned on
their side) and the captions from shots.json, and writes output/<lang>/<n>-<id>.png at the size App
Store Connect requires. A language without its own capture of a shot uses the English one.
input/ and output/ aren't committed: the captures show the family's own home.
Needs Google Chrome (it lays out the HTML) and the repo's npm packages (the brand fonts).
"""

import html
import json
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
FONTS = ROOT / "node_modules" / "@fontsource-variable"
LANGS = ["en", "es"]


def png_size(path: Path) -> tuple[int, int]:
    with path.open("rb") as f:
        header = f.read(24)
    return struct.unpack(">II", header[16:24])


def page(title: str, subtitle: str, capture: Path, width: int, height: int, lang: str) -> str:
    cw, ch = png_size(capture)
    landscape = cw > ch
    # The capture's width on the canvas, once upright.
    shown = 900
    if landscape:
        # Turned a quarter clockwise: its height becomes the width on the canvas.
        img_w, img_h = round(shown * cw / ch), shown
        device = (
            f'<div class="device landscape" style="width:{shown}px;height:{img_w}px">'
            f'<img src="{capture.as_uri()}" style="width:{img_w}px;height:{img_h}px"></div>'
        )
    else:
        img_h = round(shown * ch / cw)
        device = (
            f'<div class="device" style="width:{shown}px;height:{img_h}px">'
            f'<img src="{capture.as_uri()}" style="width:{shown}px;height:{img_h}px"></div>'
        )
    return f"""<!doctype html>
<html lang="{lang}"><head><meta charset="utf-8"><style>
@font-face {{ font-family: Fraunces; font-weight: 100 900;
  src: url("{(FONTS / 'fraunces/files/fraunces-latin-wght-normal.woff2').as_uri()}") format("woff2"); }}
@font-face {{ font-family: Figtree; font-weight: 300 900;
  src: url("{(FONTS / 'figtree/files/figtree-latin-wght-normal.woff2').as_uri()}") format("woff2"); }}
html, body {{ margin: 0; width: {width}px; height: {height}px; overflow: hidden; }}
body {{
  background:
    radial-gradient(1100px 900px at 50% 1500px, rgb(244 181 106 / 0.16), transparent 70%),
    linear-gradient(#1d1926, #16131d 60%);
  color: #f6eee2; font-family: Figtree, sans-serif;
  display: flex; flex-direction: column; align-items: center;
}}
.caption {{ padding: 190px 96px 0; text-align: center; }}
h1 {{ font-family: Fraunces, serif; font-weight: 600; letter-spacing: -0.01em; line-height: 1.1;
  font-size: 104px; margin: 0; text-wrap: balance; }}
p {{ font-size: 50px; line-height: 1.3; color: #a9a0b3; margin: 40px 0 0; text-wrap: balance; font-weight: 500; }}
.device {{ position: absolute; left: 50%; bottom: -60px; transform: translateX(-50%);
  border-radius: 84px; overflow: hidden; outline: 14px solid #2f2839;
  box-shadow: 0 40px 120px rgb(0 0 0 / 0.6), 0 0 0 16px rgb(246 238 226 / 0.06); }}
.device img {{ display: block; }}
.device.landscape img {{ transform-origin: top left; transform: translateX({shown}px) rotate(90deg); }}
</style></head><body>
<div class="caption"><h1>{html.escape(title)}</h1><p>{html.escape(subtitle)}</p></div>
{device}
</body></html>"""


MARK = """<svg viewBox="0 0 64 64" width="{s}" height="{s}"><defs>
<radialGradient id="glow" cx="0.45" cy="0.55" r="0.5"><stop offset="0.35" stop-color="#f4b56a" stop-opacity="0.5"/>
<stop offset="1" stop-color="#f4b56a" stop-opacity="0"/></radialGradient>
<mask id="cut"><rect width="64" height="64" fill="#fff"/><ellipse cx="38.3" cy="27" rx="16.7" ry="18" fill="#000"/></mask>
</defs><g mask="url(#cut)"><circle cx="31" cy="33" r="27" fill="url(#glow)"/><circle cx="31" cy="33" r="18" fill="#f4b56a"/></g></svg>"""


def header(text: dict, left: Path, right: Path, width: int, height: int, lang: str) -> str:
    """The wide image at the top of the product page: the brand in the middle (the part every device
    keeps) and two phones at the sides."""

    def phone(capture: Path, side: str) -> str:
        cw, ch = png_size(capture)
        w = 760
        return (f'<div class="device {side}" style="width:{w}px;height:{round(w * ch / cw)}px">'
                f'<img src="{capture.as_uri()}" style="width:{w}px"></div>')

    return f"""<!doctype html>
<html lang="{lang}"><head><meta charset="utf-8"><style>
@font-face {{ font-family: Fraunces; font-weight: 100 900;
  src: url("{(FONTS / 'fraunces/files/fraunces-latin-wght-normal.woff2').as_uri()}") format("woff2"); }}
@font-face {{ font-family: Figtree; font-weight: 300 900;
  src: url("{(FONTS / 'figtree/files/figtree-latin-wght-normal.woff2').as_uri()}") format("woff2"); }}
html, body {{ margin: 0; width: {width}px; height: {height}px; overflow: hidden; }}
body {{
  background:
    radial-gradient(1500px 1000px at 50% 55%, rgb(244 181 106 / 0.18), transparent 70%),
    linear-gradient(#1d1926, #16131d);
  color: #f6eee2; font-family: Figtree, sans-serif;
  display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center;
}}
h1 {{ font-family: Fraunces, serif; font-weight: 600; letter-spacing: -0.01em; line-height: 1;
  font-size: 280px; margin: 10px 0 0; }}
p {{ font-size: 92px; color: #f6eee2; margin: 40px 0 0; font-weight: 500; }}
small {{ display: block; font-size: 62px; color: #a9a0b3; margin-top: 36px; font-weight: 500; }}
.device {{ position: absolute; top: 330px; border-radius: 72px; overflow: hidden; outline: 12px solid #2f2839;
  box-shadow: 0 40px 120px rgb(0 0 0 / 0.6); }}
.device img {{ display: block; }}
.device.left {{ left: 170px; transform: rotate(-8deg); }}
.device.right {{ right: 170px; transform: rotate(8deg); }}
</style></head><body>
{phone(left, 'left')}{phone(right, 'right')}
{MARK.format(s=260)}
<h1>Nana</h1>
<p>{html.escape(text['title'])}</p>
<small>{html.escape(text['subtitle'])}</small>
</body></html>"""


def shoot(doc_html: str, doc: Path, target: Path, width: int, height: int) -> None:
    doc.write_text(doc_html)
    subprocess.run(
        [CHROME, "--headless=new", "--hide-scrollbars", "--force-device-scale-factor=1",
         "--allow-file-access-from-files", f"--window-size={width},{height}",
         f"--screenshot={target}", doc.as_uri()],
        check=True, capture_output=True,
    )
    print(target.relative_to(ROOT))


def capture_for(lang: str, shot_id: str) -> Path:
    capture = HERE / "input" / lang / f"{shot_id}.png"
    return capture if capture.exists() else HERE / "input" / "en" / f"{shot_id}.png"


def main() -> None:
    config = json.loads((HERE / "shots.json").read_text())
    width, height = config["size"]
    only = set(sys.argv[1:])
    with tempfile.TemporaryDirectory() as tmp:
        for lang in LANGS:
            out = HERE / "output" / lang
            out.mkdir(parents=True, exist_ok=True)
            if not only or "header" in only:
                hw, hh = config["header"]["size"]
                shoot(header(config["header"][lang], capture_for(lang, "qr"), capture_for(lang, "lock"), hw, hh, lang),
                      Path(tmp) / f"{lang}-header.html", out / "header.png", hw, hh)
            for n, shot in enumerate(config["shots"], 1):
                if only and shot["id"] not in only:
                    continue
                text = shot[lang]
                shoot(page(text["title"], text["subtitle"], capture_for(lang, shot["id"]), width, height, lang),
                      Path(tmp) / f"{lang}-{shot['id']}.html", out / f"{n}-{shot['id']}.png", width, height)


if __name__ == "__main__":
    main()
