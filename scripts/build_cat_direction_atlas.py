#!/usr/bin/env python3
"""Build eight real projected views, using one small pixel-art cat rig per coat.

The profile atlases are not inputs and are not modified. The per-ID coats are
visual designs, not observations. Existing 13 poses are interpreted with a
simple joint rig, not copied anatomy: gait, ear detail, grooming and curled
poses are stylized at this scale. ID 03's nick is fixed to its anatomical left
ear (positive lateral coordinate). White socks, coat patches and tail rings
use anatomical coordinates, so they do not switch sides with the view.
Columns 13 and 14 are a head swivel around the standing neck attachment,
with an otherwise unchanged pose. Both profiles are real side projections.
Requires NumPy and Pillow with lossless WebP support.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
from pathlib import Path
from io import BytesIO

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "site/cat/art/cats-directions.webp"
CELL = (128, 100)
FRAMES = 15
SIZE = (CELL[0] * FRAMES, CELL[1] * 80)
DIRECTIONS = (
    ("front", 0), ("front-right", 45), ("back-right", 135),
    ("back", 180), ("back-left", -135), ("front-left", -45),
    ("left", -90), ("right", 90),
)
RES = (64, 50)
X, Y = np.meshgrid(np.arange(RES[0], dtype=np.float32) * 2 + 1,
                   np.arange(RES[1], dtype=np.float32) * 2 + 1)


@dataclass(frozen=True)
class Coat:
    body: tuple[int, int, int]
    dark: tuple[int, int, int]
    light: tuple[int, int, int]
    patch: tuple[int, int, int]
    style: str
    tail: float = 1
    girth: float = 1
    ear_nick: bool = False
    socks: tuple[int, int, int, int] = (0, 0, 0, 0)


COATS = (
    Coat((218, 184, 151), (66, 45, 40), (247, 219, 190), (189, 108, 58), "patches", .68, .96),
    Coat((58, 43, 45), (31, 25, 29), (111, 81, 76), (129, 90, 67), "coal",
         1.02, .97, socks=(11, 7, 5, 9)),
    Coat((188, 101, 54), (103, 50, 36), (240, 164, 96), (197, 110, 55), "tabby",
         1.02, 1, True),
    Coat((102, 111, 116), (44, 51, 60), (153, 165, 173), (128, 137, 142), "tabby", .98),
    Coat((160, 135, 113), (95, 70, 64), (201, 179, 153), (148, 113, 96), "solid", 1.02),
    Coat((196, 153, 101), (116, 74, 41), (230, 189, 136), (165, 104, 59), "patches", .7),
    Coat((120, 78, 53), (59, 36, 31), (173, 120, 76), (132, 80, 51), "tabby", .98),
    Coat((129, 126, 122), (50, 47, 49), (185, 184, 181), (79, 77, 76), "patches", .69),
    Coat((195, 207, 212), (100, 113, 122), (234, 237, 236), (169, 185, 194), "solid", 1.02),
    Coat((127, 91, 64), (58, 39, 35), (171, 120, 81), (151, 92, 48), "patches", .71),
)


def vec(value) -> np.ndarray:
    return np.array(value, dtype=np.float32)


def unit(values):
    return values / np.linalg.norm(values)


SUN = unit(vec((.25, .40, .88)))


class Frame:
    def __init__(self, angle, coat):
        a, pitch = np.radians((angle, 12))
        fwd = vec((np.cos(a), -np.sin(a), 0))
        self.screen_x = vec((np.sin(a), np.cos(a), 0))
        self.screen_up = vec((0, 0, np.cos(pitch))) - fwd * np.sin(pitch)
        self.camera = fwd * np.cos(pitch) + vec((0, 0, np.sin(pitch)))
        self.origin = (X - 64)[..., None] * self.screen_x + (89 - Y)[..., None] * self.screen_up
        self.z = np.full(X.shape, -np.inf, dtype=np.float32)
        self.rgb = np.zeros(X.shape + (3,), dtype=np.uint8)
        self.coat = coat

    def color(self, p, normal, part, side=0):
        coat = self.coat
        x, y, h = np.moveaxis(p, -1, 0)
        body, dark, light, patch = map(vec, (coat.body, coat.dark, coat.light, coat.patch))
        base = np.broadcast_to(body, p.shape).copy()
        body_part = part in ("body", "head", "chest", "neck", "leg", "tail", "ear")
        if body_part and coat.style == "patches":
            m_a = (((x + 15) / 23) ** 2 + ((y - 12) / 13) ** 2 + ((h - 45) / 21) ** 2) < 1
            m_a |= (((x - 26) / 18) ** 2 + ((y + 13) / 11) ** 2 + ((h - 58) / 22) ** 2) < 1
            m_b = (((x - 4) / 24) ** 2 + ((y + 9) / 14) ** 2 + ((h - 42) / 16) ** 2) < 1
            m_b |= (((x + 24) / 17) ** 2 + ((y - 14) / 12) ** 2 + ((h - 29) / 22) ** 2) < 1
            base[m_a] = patch
            base[m_b] = dark
        if body_part and coat.style == "tabby":
            if part in ("head", "ear"):
                stripes = np.sin(y * .69 + h * .11) > .60
            elif part == "tail":
                stripes = np.cos(x * .49) > .35
            elif part == "leg":
                stripes = np.cos(h * .58) > .62
            else:
                stripes = np.sin(x * .41 + np.abs(y) * .11 - h * .18) > .50
            base[stripes] = base[stripes] * .35 + dark * .65
        if part == "tail":
            base = base * .78 + dark * .22
            tip = x < -50 * coat.tail
            base[tip] = base[tip] * .33 + dark * .67
        if part == "leg" and coat.socks[side]:
            base[h < coat.socks[side]] = (204, 192, 176)
        if part == "chest" and coat.style == "coal":
            bib = (np.abs(y + 2) < 7) & (h < 47)
            base[bib] = (151, 143, 137)
        if part == "muzzle":
            base = base * .62 + light * .38
        if part == "ear-inner":
            base[:] = dark * .62 + vec((146, 87, 72)) * .38
        if part == "eye":
            base[:] = (175, 155, 85)
        if part == "pupil":
            base[:] = (40, 32, 30)
        if part == "nose":
            base[:] = (104, 66, 61) if coat.style != "coal" else (49, 36, 39)
        shine = np.round(np.clip(normal @ SUN, -.75, .90) * 5) / 5
        grain = (np.sin(x * 1.23 + h * 3.08 + y * 1.71) > .48) - .5
        tone = 1 + shine * .25 + grain * .055
        colors = np.clip(base * tone[..., None], 0, 255)
        return (np.rint(colors / 4) * 4).clip(0, 255).astype(np.uint8)

    def ellipsoid(self, center, radii, part, axis=None, side=0):
        center = vec(center)
        if axis is None:
            basis = np.eye(3, dtype=np.float32)
        else:
            # The first ellipsoid axis follows an anatomical leg/tail joint.
            along = unit(vec(axis))
            across = unit(np.cross(along, vec((0, 1, 0))))
            basis = np.stack((along, unit(np.cross(across, along)), across))
        radii = vec(radii)
        screen_center = vec((64 + center @ self.screen_x, 89 - center @ self.screen_up))
        support_x = np.linalg.norm((basis @ self.screen_x) * radii)
        support_y = np.linalg.norm((basis @ self.screen_up) * radii)
        x0, y0 = np.floor((screen_center - [support_x + 2, support_y + 2]) / 2).astype(int)
        x1, y1 = np.ceil((screen_center + [support_x + 2, support_y + 2]) / 2).astype(int)
        sl = np.s_[max(0, y0):min(50, y1), max(0, x0):min(64, x1)]
        r = (self.origin[sl] - center) @ basis.T / radii
        d = (basis @ self.camera) / radii
        aa, bb = d @ d, r @ d
        dd = bb * bb - aa * (np.sum(r * r, axis=-1) - 1)
        depth = (-bb + np.sqrt(dd.clip(0))) / aa
        chosen = (dd > 0) & (depth > self.z[sl])
        if not np.any(chosen):
            return
        hit = self.origin[sl][chosen] + depth[chosen, None] * self.camera
        local = (hit - center) @ basis.T
        normals = (local / (radii * radii)) @ basis
        normals /= np.maximum(1e-6, np.linalg.norm(normals, axis=-1, keepdims=True))
        self.z[sl][chosen] = depth[chosen]
        self.rgb[sl][chosen] = self.color(hit, normals, part, side)

    def segment(self, start, end, width, part, side=0):
        a, b = vec(start), vec(end)
        axis = b - a
        if np.linalg.norm(axis) > .1:
            self.ellipsoid((a + b) * .5, (np.linalg.norm(axis) * .5 + width * .48, width, width),
                           part, axis, side)

    def triangle(self, points, part):
        p = vec(points)
        q = np.array([p @ self.screen_x + 64, 89 - p @ self.screen_up]).T
        a, b, c = q
        ab, ac = b - a, c - a
        det = ab[0] * ac[1] - ab[1] * ac[0]
        if abs(det) < .01:
            return
        u = ((X - a[0]) * ac[1] - (Y - a[1]) * ac[0]) / det
        v = ((Y - a[1]) * ab[0] - (X - a[0]) * ab[1]) / det
        deps = p @ self.camera
        depth = deps[0] + u * (deps[1] - deps[0]) + v * (deps[2] - deps[0])
        chosen = (u >= -.01) & (v >= -.01) & (u + v < 1.01) & (depth > self.z)
        if np.any(chosen):
            hit = p[0] + u[chosen, None] * (p[1] - p[0]) + v[chosen, None] * (p[2] - p[0])
            normal = unit(np.cross(p[1] - p[0], p[2] - p[0]))
            if normal @ self.camera < 0:
                normal = -normal
            self.z[chosen] = depth[chosen]
            self.rgb[chosen] = self.color(hit, normal, part)

    def finish(self):
        opaque = np.isfinite(self.z)
        rgba = np.dstack((self.rgb, opaque.astype(np.uint8) * 255))
        # Thin, low-contrast selective silhouette rim in the same local coat.
        # Keep edges grounded instead of a uniformly black game-icon border.
        opaque_padding = np.pad(opaque, 1)
        adjacent = (opaque_padding[:-2, 1:-1] | opaque_padding[2:, 1:-1] |
                    opaque_padding[1:-1, :-2] | opaque_padding[1:-1, 2:])
        rim = adjacent & ~opaque & ((Y > 26) | (X % 6 < 4))
        rgba[rim, :3] = np.rint(vec(self.coat.dark) * .8).astype(np.uint8)
        rgba[rim, 3] = 205
        return Image.fromarray(rgba).resize(CELL, Image.Resampling.NEAREST)


def cat_frame(degrees, coat, pose):
    f = Frame(degrees, coat)
    raised, seated, lying = pose == 12, pose in (9, 12), pose == 10
    sniffing, gait = pose == 11, pose < 8
    swing = np.sin(pose * np.pi / 4) if gait else 0
    led = 1.5 * swing if gait else 0
    body_z = 42 + led if not (seated or lying or sniffing) else 35 if seated else 17 if lying else 30
    body_x = -9 if seated else 0
    head_x = 24 if seated else 32 if not lying else 22
    head_z = 66 + led if not (lying or sniffing) else 30 if lying else 38
    head_y = -6 if raised else 7 if lying else 0
    rump_z = body_z - 3 if not seated else 26
    # Body, rump, neck and chest are separate volumes with real depth ordering.
    f.ellipsoid((body_x, 0, body_z), (30, 13 * coat.girth, 16 if not lying else 12), "body")
    f.ellipsoid((-24, 0, rump_z), (13, 13 * coat.girth, 15 if not lying else 10), "body")
    f.segment((15, 0, body_z + 1), (head_x - 7, head_y, head_z - 9), 11, "neck")
    f.ellipsoid((19, 0, body_z - 2), (12, 12, 14 if not lying else 9), "chest")

    # One tail with a continuous joint path and a fixed-length trait.
    tail = [
        (-27, 1, rump_z + 6), (-37, 3, rump_z + 8),
        (-48, 9, rump_z + (2 if gait else -1)),
        (-57, 17, max(8, rump_z - 7)), (-61, 22, max(8, rump_z - 1)),
    ]
    if seated or lying:
        tail = [(-23, 5, 20 if seated else 14),(-30, 13, 13),(-25, 22, 6),(-14, 23, 5),(-7, 24, 6)]
    elif sniffing:
        tail = [(-26, 0, 36),(-36, 3, 33),(-45, 8, 28),(-53, 13, 24),(-60, 18, 21)]
    root = vec(tail[0])
    tail = [root + (vec(p) - root) * coat.tail for p in tail]
    for n, (a, b) in enumerate(zip(tail, tail[1:])):
        f.segment(a, b, 4.4 - .69 * n, "tail")

    for front, hip in ((True, 17), (False, -23)):
        for side, y in enumerate((-9, 9) if front else (-11, 11)):
            index = (0 if front else 2) + side
            step = np.sin(pose * np.pi / 4 + (side ^ int(front)) * np.pi) if gait else 0
            paw_x = hip + 10 * step
            foot_z = 4 + max(0, np.cos(pose * np.pi / 4 + (side ^ int(front)) * np.pi)) * 8 if gait else 4
            if lying:
                f.segment((hip, y, 12), (hip + 9, y + 4, 5), 5, "leg", index)
                f.ellipsoid((hip + 11, y + 4, 5), (7, 4.7, 5), "leg", side=index)
                continue
            if seated and not front:
                f.ellipsoid((-16, y * 1.2, 13), (15, 7, 13), "leg", side=index)
                paw_x = -9
            if sniffing:
                paw_x += 5 if front else -3
            if raised and front and side == 0:
                paw_x, foot_z = head_x + 4, 51
            shoulder = (hip, y, (body_z if front else rump_z) - 2)
            elbow = (hip + (-6 if front else 6) + step * 4, y * 1.05, (shoulder[2] + foot_z) * .51)
            paw = (paw_x, y * 1.08, foot_z)
            f.segment(shoulder, elbow, 5.4 if front else 6.7, "leg", index)
            f.segment(elbow, paw, 3.2, "leg", index)
            f.ellipsoid((paw_x + 2, paw[1], max(3.5, foot_z - .6)), (6, 4, 3.8), "leg", side=index)

    head = vec((head_x, head_y, head_z))
    yaw = np.radians(22 if pose == 13 else -22 if pose == 14 else 0)
    cs, sn = np.cos(yaw), np.sin(yaw)
    rotation = vec(((cs, -sn, 0), (sn, cs, 0), (0, 0, 1)))
    head_axis = rotation[:, 0]

    def turn(p):
        return head + rotation @ (vec(p) - head)

    f.ellipsoid(head, (11, 12, 12 if not lying else 10), "head", head_axis)
    # Ear meshes face forward. The nick stays in the left ear's own mesh.
    for side in (-1, 1):
        bx, by, bz = head_x - 1, head_y + side * 7, head_z + 7
        splay = 5 if not lying else 8
        outer = (bx + 3, by + side * 5, bz - 1)
        apex = (bx - 3, by + side * splay, bz + (12 if not lying else 8))
        inner = (bx + 3, by - side * 5, bz + 1)
        center = tuple((vec(outer) + vec(apex) + vec(inner)) / 3)
        if side == 1 and coat.ear_nick:
            edge1 = tuple(.50 * vec(outer) + .50 * vec(apex))
            edge2 = tuple(.30 * vec(outer) + .70 * vec(apex))
            cut = tuple(.46 * vec(edge1) + .54 * vec(center))
            points = [outer, edge1, cut, edge2, apex, inner]
            for a, b in zip(points, points[1:] + points[:1]):
                f.triangle((turn(center), turn(a), turn(b)), "ear")
        else:
            f.triangle((turn(outer), turn(apex), turn(inner)), "ear")
        # Inner ear is only visible from the anterior camera positions.
        if f.camera @ head_axis > .25:
            inside = .46 if side == 1 and coat.ear_nick else .63
            tri = tuple(turn((1-inside) * vec(center) + inside * vec(p) + vec((.65, 0, 0)))
                        for p in (outer, apex, inner))
            f.triangle(tri, "ear-inner")
    for side in (-1, 1):
        f.ellipsoid(turn((head_x + 8, head_y + side * 5, head_z - 4.6)), (6, 5.8, 4.5), "muzzle", head_axis)
        if not lying:
            ey = head_y + side * 6.0
            f.ellipsoid(turn((head_x + 9, ey, head_z + 1.8)), (2.9, 2.9, 1.65), "eye", head_axis)
            f.ellipsoid(turn((head_x + 11.3, ey, head_z + 1.8)), (.9, .95, 1.48), "pupil", head_axis)
    f.ellipsoid(turn((head_x + 13, head_y, head_z - 3.7)), (2.1, 3.7, 1.8), "nose", head_axis)
    return f.finish()


def build():
    atlas = Image.new("RGBA", SIZE)
    for direction, (_, degrees) in enumerate(DIRECTIONS):
        for cid, coat in enumerate(COATS):
            for pose in range(FRAMES):
                atlas.paste(cat_frame(degrees, coat, pose), (pose * 128, (direction * 10 + cid) * 100))
    return atlas


def verify(image):
    atlas = image.convert("RGBA")
    assert atlas.size == SIZE
    rgba = np.asarray(atlas)
    bits = set()

    def frame_at(row, pose):
        return rgba[row * 100:(row + 1) * 100, pose * 128:(pose + 1) * 128]

    for view in range(len(DIRECTIONS)):
        for cid in range(10):
            row = view * 10 + cid
            for pose in range(FRAMES):
                frame = frame_at(row, pose)
                alpha = frame[..., 3]
                area = np.count_nonzero(alpha == 255)
                assert 300 < area < 8500, (view, cid, pose, area)
                assert np.min(alpha) == 0
                assert not np.any(alpha[98:]), (view, cid, pose, "unstable foot baseline")
                if pose in (13, 14):
                    standing = frame_at(row, 8)
                    assert np.array_equal(standing[44:], frame[44:]), (view, cid, pose, "glance affected body")
                    assert not np.array_equal(standing[:44], frame[:44]), (view, cid, pose, "missing head glance")
                if pose == 8:
                    bits.add(frame.tobytes())
    assert len(bits) == 80, "view or identity collapsed"
    for cid in range(10):
        left = frame_at(60 + cid, 8)
        right = frame_at(70 + cid, 8)
        assert not np.array_equal(left[:, ::-1], right), (cid, "mirrored side art")


def contact(image, filename):
    sheet = Image.new("RGB", (1050, 810), (128, 119, 106))
    draw = ImageDraw.Draw(sheet)
    for d, (name, _) in enumerate(DIRECTIONS):
        y = d * 100
        draw.text((4, y + 4), name, "white")
        for cid in range(10):
            row = d * 10 + cid
            frame = image.crop((8 * 128, row * 100, 9 * 128, (row + 1) * 100))
            frame = frame.resize((93, 74), Image.Resampling.NEAREST)
            sheet.paste(frame, (50 + cid * 100, y + 16), frame)
    sheet.save(filename)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", default=OUTPUT, type=Path)
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--contact", type=Path)
    args = parser.parse_args()
    if args.check:
        atlas = Image.open(args.output).convert("RGBA")
    else:
        atlas = build()
        encoded = BytesIO()
        atlas.save(encoded, "WEBP", lossless=True, method=6, quality=80, exact=True)
        args.output.write_bytes(encoded.getvalue())
        decoded = Image.open(args.output).convert("RGBA")
        assert decoded.tobytes() == atlas.tobytes(), "non-exact WebP"
    verify(atlas)
    assert args.output.stat().st_size <= 1024 * 1024, "atlas exceeds 1 MiB transfer target"
    if args.contact:
        contact(atlas, args.contact)
    print(f"Atlas verified: 10 cats × eight views × 15 poses, {args.output.stat().st_size:,} bytes.")


if __name__ == "__main__":
    main()
