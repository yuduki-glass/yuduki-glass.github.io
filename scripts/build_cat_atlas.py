#!/usr/bin/env python3
"""Build the 10-cat presentation atlas from the repository's original 3-cat atlas."""
from __future__ import annotations

import argparse
import hashlib
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops

CELL = (128, 100)
COLUMNS = 13
LEGACY_SIZE = (1664, 300)
SIZE = (1664, 1000)
ROOT = Path(__file__).resolve().parents[1]
LEGACY = ROOT / 'site/cat/art/cats.webp'
EXTENDED = ROOT / 'site/cat/art/cats-10.webp'

# Stable display art, not a model attribute. No changes to IDs or animal data.
# Each tuple: ID, origin row, shadows, midtones, highlights, optional accent rule.
PALETTES = (
    ('04', 2, (32, 37, 45), (102, 111, 120), (209, 210, 201), 'neutral'),
    ('05', 1, (57, 42, 43), (195, 161, 133), (241, 222, 192), 'sepia'),
    ('06', 0, (61, 37, 29), (194, 145, 93), (247, 221, 176), 'ginger'),
    ('07', 2, (36, 24, 19), (118, 75, 49), (205, 158, 112), 'neutral'),
    ('08', 0, (23, 24, 27), (66, 66, 70), (231, 231, 219), 'pied'),
    ('09', 1, (67, 80, 90), (195, 207, 212), (245, 249, 245), 'frost'),
    ('10', 0, (33, 26, 27), (91, 69, 57), (148, 123, 101), 'tortie'),
)


def recolor(origin: Image.Image, palette: tuple) -> Image.Image:
    code, row, dark, mid, light, accent = palette
    pixels = np.array(origin.crop((0, row*100, 1664, (row+1)*100)))
    rgb = pixels[..., :3].astype(np.float32)
    r, g, b = np.moveaxis(rgb, -1, 0)
    lum = .23*r + .63*g + .14*b
    spread = r - b
    # The dark original has a lower tonal range; use distinct knots for it.
    knots = ((0, 49, 140, 255) if row == 1 else (0, 107, 205, 255))
    new = np.stack([
        np.interp(lum, knots, (max(0, lo-17), lo, middle, hi))
        for lo, middle, hi in zip(dark, mid, light)
    ], axis=-1)
    if row == 1:
        # All 13 poses share authored fur boundaries; use color, not coordinates,
        # to recognize warmth already drawn into the highlights.
        blush = np.clip((spread-27)/70, 0, .5)[..., None]
        tint = (17, 9, 0) if accent == 'sepia' else (1, 5, 9)
        # Lift dark-coated base into taupe or white while retaining shade detail.
        alt_mid = tuple(x-14 if accent == 'sepia' else x-4 for x in mid)
        new = np.stack([
            np.interp(lum, (0, 16, 52, 116, 255),
                      (lo, (lo+middle)/2, middle, hi-14, hi))
            for lo, middle, hi in zip(dark, alt_mid, light)
        ], axis=-1) + blush*np.asarray(tint)
    elif accent in ('ginger', 'pied', 'tortie'):
        # Existing patch and shading masks move with the original frames.
        warm = np.clip((spread-26)/51, 0, 1) * np.clip((r-g-8)/33, 0, 1)
        delta = {'ginger':(27, 8, -9), 'pied':(-34,-32,-29), 'tortie':(52,24,4)}[accent]
        new += warm[..., None]*np.asarray(delta)
        if accent == 'ginger':
            # Lift the dark calico marks to dilute, muted cream-brown.
            soot = np.clip((120-lum)/100, 0, 1)[..., None]
            new += soot*np.array((43, 31, 21))
    # Modest RGB quantization on derived rows only for a smaller lossless atlas.
    # Existing source alpha is never changed.
    pixels[..., :3] = np.minimum(255, 4*np.rint(np.clip(new, 0, 255)/4)).astype(np.uint8)
    pixels[pixels[..., 3] == 0, :3] = 0
    return Image.fromarray(pixels, 'RGBA')


def build(legacy: Image.Image) -> Image.Image:
    legacy = legacy.convert('RGBA')
    if legacy.size != LEGACY_SIZE:
        raise ValueError(f'Unexpected legacy atlas dimensions: {legacy.size}')
    atlas = Image.new('RGBA', SIZE)
    atlas.paste(legacy)
    for i, palette in enumerate(PALETTES, start=3):
        atlas.paste(recolor(legacy, palette), (0, i*CELL[1]))
    return atlas


def verify(legacy: Image.Image, atlas: Image.Image) -> None:
    atlas = atlas.convert('RGBA')
    legacy = legacy.convert('RGBA')
    assert atlas.size == SIZE
    assert atlas.crop((0, 0, *LEGACY_SIZE)).tobytes() == legacy.tobytes(), 'legacy RGBA changed'
    fingerprints = set()
    for row in range(10):
        band = atlas.crop((0, row*100, 1664, (row+1)*100))
        fingerprint = hashlib.sha256(band.tobytes()).digest()
        assert fingerprint not in fingerprints, f'duplicate art row {row+1:02d}'
        fingerprints.add(fingerprint)
        for pose in range(COLUMNS):
            alpha = band.crop((pose*128, 0, (pose+1)*128, 100)).getchannel('A')
            bbox = alpha.getbbox()
            assert bbox is not None and alpha.getextrema() == (0, 255), (row, pose, 'empty/opaque frame')
            if row >= 3:
                origin = PALETTES[row-3][1]
                old_alpha = legacy.crop((pose*128, origin*100, (pose+1)*128, (origin+1)*100)).getchannel('A')
                assert ImageChops.difference(old_alpha, alpha).getbbox() is None, (row, pose, 'silhouette changed')


def encode(atlas: Image.Image) -> bytes:
    out = BytesIO()
    atlas.save(out, 'WEBP', lossless=True, method=6, quality=100, exact=True)
    return out.getvalue()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--legacy', type=Path, default=LEGACY)
    parser.add_argument('--output', type=Path, default=EXTENDED)
    parser.add_argument('--check', action='store_true', help='verify committed output and reproduce decoded pixels')
    args = parser.parse_args()
    legacy = Image.open(args.legacy).convert('RGBA')
    if args.check:
        rendered = Image.open(args.output).convert('RGBA')
        verify(legacy, rendered)
        assert build(legacy).tobytes() == rendered.tobytes(), 'non-reproducible atlas pixels'
        size_bytes = args.output.stat().st_size
    else:
        data = encode(build(legacy))
        verify(legacy, Image.open(BytesIO(data)))
        args.output.write_bytes(data)
        size_bytes = len(data)
    print(f'Atlas OK: 10 identities × 13 poses; legacy pixels exact; {size_bytes:,} bytes')


if __name__ == '__main__':
    main()
