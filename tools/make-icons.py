"""Makes the app icons from the logo (assets/logo/echosign-logo.png).

    python tools/make-icons.py

Writes into assets/icons/:
  icon-192.png, icon-512.png                    the mark on white, small margin ("any")
  icon-maskable-192.png, icon-maskable-512.png  the mark inside the safe circle ("maskable":
                                                phones crop these to a circle or squircle)
  apple-touch-icon.png                          180 px for iPhone and iPad home screens
Developer tool only (needs Pillow). Rerun bash tools/list-assets.sh afterwards.
"""
from pathlib import Path
from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parent.parent
LOGO = ROOT / 'assets/logo/echosign-logo.png'
OUT = ROOT / 'assets/icons'
WHITE = (255, 255, 255)

logo = Image.open(LOGO).convert('RGB')
# The mark (hand, arcs and frame) is the left part of the logo; find its exact edges.
left = logo.crop((0, 0, logo.height + 8, logo.height))  # stops before the E of ECHO
box = ImageChops.difference(left, Image.new('RGB', left.size, WHITE)).point(lambda v: 255 if v > 24 else 0).getbbox()
mark = left.crop(box)


def icon(size, fill):
    """The mark centred on white, its longer side `fill` of the icon."""
    canvas = Image.new('RGB', (size, size), WHITE)
    scale = size * fill / max(mark.size)
    m = mark.resize((round(mark.width * scale), round(mark.height * scale)), Image.LANCZOS)
    canvas.paste(m, ((size - m.width) // 2, (size - m.height) // 2))
    return canvas


for name, size, fill in [
    ('icon-192.png', 192, 0.84),
    ('icon-512.png', 512, 0.84),
    ('icon-maskable-192.png', 192, 0.6),  # safe zone is the centre circle, 80% across
    ('icon-maskable-512.png', 512, 0.6),
    ('apple-touch-icon.png', 180, 0.8),
]:
    icon(size, fill).save(OUT / name, optimize=True)
    print('wrote', name)
