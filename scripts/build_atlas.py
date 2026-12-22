"""Builds assets/atlas.json: the few glyphs the chart needs, pre-rendered from Inter.

The Worker has no font engine, so the chart copies these bitmaps instead.

    pip install pillow
    python scripts/build_atlas.py path/to/inter/otf/folder

Inter: https://rsms.me/inter (SIL Open Font License 1.1)
"""

import base64
import json
import sys
import zlib
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

LEVELS = 15  # 4-bit anti-aliasing

# style: (Inter weight, size, single characters, whole phrases)
STYLES = {
    "title": ("Bold", 46, "", ["Сьогодні"]),
    "date": ("Medium", 28, "черганьдпвтсб0123456789.· ", []),
    "label": ("SemiBold", 25, "", ["ГРАФІК ДТЕК", "ФАКТ", "ЗАВТРА"]),
    "time": ("SemiBold", 30, "0123456789:", []),
    "badge": ("Bold", 26, "", ["зараз"]),
    "body": ("Medium", 27, "", ["є світло", "немає", "графік ще не опубліковано"]),
}


def build(fonts_dir: Path) -> dict:
    styles: dict = {}
    pixels = bytearray()
    for style, (weight, size, characters, phrases) in STYLES.items():
        font = ImageFont.truetype(fonts_dir / f"Inter-{weight}.otf", size)
        glyphs = styles[style] = {}
        for text in [*characters, *phrases]:
            advance = round(font.getlength(text), 2)
            if not text.strip():
                glyphs[text] = [0, 0, 0, 0, advance, 0]
                continue
            left, top, right, bottom = font.getbbox(text, anchor="ls")
            image = Image.new("L", (right - left, bottom - top), 0)
            ImageDraw.Draw(image).text((-left, -top), text, font=font, fill=255, anchor="ls")
            glyphs[text] = [*image.size, left, top, advance, len(pixels)]
            pixels += bytes(round(value * LEVELS / 255) for value in image.tobytes())
    return {
        "styles": styles,
        "pixels": base64.b64encode(zlib.compress(bytes(pixels), 9)).decode(),
    }


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    target = Path(__file__).parent.parent / "assets" / "atlas.json"
    atlas = json.dumps(build(Path(sys.argv[1])), ensure_ascii=False, separators=(",", ":"))
    target.write_text(atlas + "\n", encoding="utf-8")
    print(f"{target.name}: {len(atlas)} characters")
