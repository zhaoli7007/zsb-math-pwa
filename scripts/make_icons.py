"""生成 PWA 图标（SVG / PNG）。运行：python scripts/make_icons.py"""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "public" / "icons"
ICONS.mkdir(parents=True, exist_ok=True)

SIZE = 1024
FONT_PATH = next(
    p
    for p in [
        "C:/Windows/Fonts/georgiab.ttf",
        "C:/Windows/Fonts/timesbd.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
    ]
    if Path(p).exists()
)


def background(size: int) -> Image.Image:
    """松石绿到深松绿的斜向渐变，加一点柔和光晕。"""
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    t = ((xx / (size - 1)) * 0.48 + (yy / (size - 1)) * 0.52).clip(0, 1)
    c0 = np.array([27, 117, 103], dtype=np.float32)  # 亮一些的松石绿（左上）
    c1 = np.array([12, 53, 47], dtype=np.float32)  # 深松绿（右下）
    arr = c0[None, None, :] * (1 - t[..., None]) + c1[None, None, :] * t[..., None]

    # 左上柔光
    glow = np.exp(-(((xx - 160) ** 2 + (yy - 120) ** 2) / (2 * 300**2)))
    arr += glow[..., None] * np.array([28, 26, 14], dtype=np.float32)
    # 右下赤陶暖光
    warm = np.exp(-(((xx - size * 0.92) ** 2 + (yy - size * 0.97) ** 2) / (2 * 250**2)))
    arr += warm[..., None] * np.array([32, 8, -10], dtype=np.float32)

    arr = np.clip(arr, 0, 255).astype(np.uint8)
    alpha = np.full((size, size, 1), 255, dtype=np.uint8)
    return Image.fromarray(np.concatenate([arr, alpha], axis=2), "RGBA")


def draw_icon(maskable: bool = False) -> Image.Image:
    image = background(SIZE)
    draw = ImageDraw.Draw(image, "RGBA")

    # 细点阵纹理（相对克制）
    for y in range(84, SIZE, 72):
        for x in range(70, SIZE, 72):
            draw.ellipse((x, y, x + 3, y + 3), fill=(255, 247, 226, 18))

    if not maskable:
        # 外围金色弧线
        draw.arc((318, -110, 1010, 582), start=156, end=302, fill=(232, 183, 95, 185), width=26)
        draw.arc((-150, 490, 470, 1110), start=-25, end=115, fill=(232, 183, 95, 95), width=20)
        sigma_size = 660
        sigma_center = (512, 520)
        dot = (792, 245, 35)
    else:
        # maskable 的可见主体收在安全区（中心约 80% 范围）
        draw.arc((360, 112, 962, 714), start=186, end=330, fill=(232, 183, 95, 165), width=23)
        sigma_size = 560
        sigma_center = (512, 512)
        dot = (767, 310, 29)

    font = ImageFont.truetype(FONT_PATH, sigma_size)
    draw.text(sigma_center, "∑", font=font, fill=(255, 247, 229, 255), anchor="mm")

    # 赤陶色小圆点，像一次被点亮的进步
    cx, cy, r = dot
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(242, 161, 117, 255))
    draw.ellipse((cx - r * 0.42, cy - r * 0.42, cx + r * 0.42, cy + r * 0.42), fill=(255, 226, 196, 170))

    if not maskable:
        # 细微内描边
        draw.rounded_rectangle((3, 3, SIZE - 4, SIZE - 4), radius=224, outline=(255, 248, 232, 34), width=6)
        mask = Image.new("L", (SIZE, SIZE), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, SIZE - 1, SIZE - 1), radius=228, fill=255)
        image.putalpha(mask)
    return image


def save_svg() -> None:
    svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="数径">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1c7669"/>
      <stop offset="1" stop-color="#0c352f"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="114" fill="url(#bg)"/>
  <path d="M178 34 C302 20 448 82 479 242" fill="none" stroke="#e8b75f" stroke-width="14" stroke-linecap="round" opacity=".78"/>
  <circle cx="397" cy="124" r="17" fill="#f2a175"/>
  <circle cx="390" cy="118" r="7" fill="#ffe2c4" opacity=".7"/>
  <text x="256" y="378" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-weight="700" font-size="338" fill="#fff7e5">∑</text>
</svg>
"""
    (ICONS / "icon.svg").write_text(svg, encoding="utf-8")


if __name__ == "__main__":
    save_svg()
    regular = draw_icon(maskable=False)
    regular.resize((192, 192), Image.Resampling.LANCZOS).save(ICONS / "icon-192.png", optimize=True)
    regular.resize((512, 512), Image.Resampling.LANCZOS).save(ICONS / "icon-512.png", optimize=True)

    maskable = draw_icon(maskable=True)
    maskable.resize((512, 512), Image.Resampling.LANCZOS).save(
        ICONS / "icon-maskable-512.png", optimize=True
    )
    maskable.resize((180, 180), Image.Resampling.LANCZOS).save(
        ICONS / "apple-touch-icon.png", optimize=True
    )
    print("图标已生成到 public/icons")
