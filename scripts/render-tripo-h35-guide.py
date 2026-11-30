"""Bake Site Scout's look-around loop from the approved Tripo H3.5 model."""

import argparse
import importlib.util
import math
import tempfile
from pathlib import Path
from types import SimpleNamespace

import bpy
import numpy as np
from PIL import Image


FRAME_COUNT = 30
FPS = 12

# Time, head tilt, turn and nod. Brief holds let each glance register.
GLANCE_POSES = (
    (0.00, 0.00, 0.00, 0.05),
    (0.11, 0.00, 0.00, 0.05),
    (0.29, -0.44, -0.84, 0.38),
    (0.40, -0.37, -0.80, 0.34),
    (0.54, 0.00, 0.00, 0.05),
    (0.72, 0.36, 0.96, -0.38),
    (0.82, 0.30, 0.92, -0.30),
    (0.96, 0.00, 0.00, 0.05),
    (1.00, 0.00, 0.00, 0.05),
)


def smoothstep(value, lower, upper):
    t = np.clip((value - lower) / (upper - lower), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def rotation_delta(points, center, axis, degrees):
    """Return each vertex displacement about a fixed pivot in model space."""
    axis = np.asarray(axis, dtype=np.float32)
    vectors = points - center
    angle = math.radians(degrees)
    return (vectors * (math.cos(angle) - 1.0) + np.cross(axis, vectors) * math.sin(angle)
            + np.outer(vectors @ axis, axis) * (1.0 - math.cos(angle)))


def look_around(time):
    """Ease between two glances while keeping the seated body still."""
    for (start, *first), (end, *last) in zip(GLANCE_POSES, GLANCE_POSES[1:]):
        if time <= end:
            blend = smoothstep(time, start, end)
            break
    return [*(a + (b - a) * blend for a, b in zip(first, last)),
            0.57 * math.sin(math.tau * (2 * time) + 0.3)]


def controls(obj, use_tail):
    positions = np.empty(len(obj.data.vertices) * 3, dtype=np.float32)
    obj.data.vertices.foreach_get("co", positions)
    positions = positions.reshape((-1, 3))
    minimum, maximum = positions.min(axis=0), positions.max(axis=0)
    bounds = maximum - minimum
    x, y, z = ((positions - minimum) / bounds).T
    neck = positions[(z > 0.355) & (z < 0.405) & (x > 0.25) & (x < 0.67)]
    if not len(neck):
        raise ValueError("Head pivot bounds do not match this Tripo model")
    pivot = np.median(neck, axis=0)
    head_mask = smoothstep(z, 0.35, 0.46) * (1.0 - smoothstep(y, 0.78, 0.89) * (1.0 - smoothstep(z, 0.38, 0.46)))
    print(f"Mesh bounds {minimum.tolist()} to {maximum.tolist()}; head pivot {pivot.tolist()}", flush=True)
    obj.shape_key_add(name="Basis", from_mix=False)

    def add_control(name, center, axis, degrees, weight):
        key = obj.shape_key_add(name=name, from_mix=False)
        key.slider_min = -1.0
        key.slider_max = 1.0
        coords = positions + weight[:, None] * rotation_delta(positions, center, axis, degrees)
        key.data.foreach_set("co", coords.astype(np.float32).ravel())
        return key

    keys = [
        add_control("Head tilt", pivot, (0, 1, 0), 5.8, head_mask),
        add_control("Head turn", pivot, (0, 0, 1), 11.5, head_mask),
        add_control("Head nod", pivot, (1, 0, 0), 3.5, head_mask),
    ]
    if use_tail:
        tail_pivot = minimum + bounds * np.array([0.68, 0.67, 0.12], dtype=np.float32)
        tail_mask = smoothstep(x, 0.70, 0.87) * smoothstep(y, 0.63, 0.83) * smoothstep(z, 0.13, 0.23)
        tail_mask *= 1.0 - smoothstep(z, 0.34, 0.42)
        keys.append(add_control("Tail tip", tail_pivot, (0, 0, 1), 12.0, tail_mask))
    return keys


def export(frames, output):
    duration = [round(1000 * (i + 1) / FPS) - round(1000 * i / FPS) for i in range(FRAME_COUNT)]
    candidate = output.with_name(f"{output.stem}-candidate.webp")
    # On this small cutout, simplify subpixel alpha before reducing color detail.
    for quality, alpha_quality in ((78, 5), (78, 3), (76, 1), (75, 0), (64, 0), (54, 0)):
        frames[0].save(candidate, format="WEBP", save_all=True, append_images=frames[1:], duration=duration, loop=0,
                       quality=quality, alpha_quality=alpha_quality, method=6, minimize_size=True)
        size = candidate.stat().st_size
        print(f"Encoded color quality {quality}, alpha quality {alpha_quality}: {size:,} bytes", flush=True)
        if size > 160_000:
            continue
        with Image.open(candidate) as asset:
            if asset.n_frames != FRAME_COUNT:
                raise ValueError(f"Encoded animation has {asset.n_frames} frames")
        candidate.replace(output)
        return
    raise ValueError("The animation exceeded the intro byte limit")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--tail", action="store_true", help="Add a subtle sway to the unrigged tail tip.")
    parser.add_argument("--full-mesh", action="store_true", help="Bake with the full source mesh for the cleanest surface.")
    parser.add_argument("--preview", action="store_true", help="Render the front and both glances without exporting an animation.")
    args = parser.parse_args()
    output = args.output.resolve()
    source = Path(__file__).with_name("render-tripo-guide.py")
    spec = importlib.util.spec_from_file_location("guide", source)
    guide = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(guide)
    guide.check_embedded_glb(args.model)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(args.model.resolve()))
    scene = bpy.context.scene
    obj = next(obj for obj in scene.objects if obj.type == "MESH")
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if not args.full_mesh:
        decimate = obj.modifiers.new("Review mesh optimization", "DECIMATE")
        decimate.ratio = 0.023
        print(f"Reducing {len(obj.data.polygons):,} triangles", flush=True)
        bpy.ops.object.modifier_apply(modifier=decimate.name)
    print(f"Render mesh {len(obj.data.polygons):,} faces, {len(obj.data.vertices):,} vertices, {len(obj.data.uv_layers)} UV layers", flush=True)
    center, corners = guide.bounds_at_frames(bpy, [obj], [scene.frame_current])
    guide.configure_render(bpy, SimpleNamespace(width=460, height=380, samples=12, azimuth=5, elevation=5, cartoon=False), center, corners)
    scene.cycles.use_animated_seed = False
    keys = controls(obj, args.tail)
    output.parent.mkdir(parents=True, exist_ok=True)
    frames = []
    with tempfile.TemporaryDirectory(prefix="scout-frames-", dir=output.parent) as scratch:
        scene.render.filepath = str(Path(scratch) / "frame.png")
        for index in (0, 9, 22) if args.preview else range(FRAME_COUNT):
            for key, value in zip(keys, look_around(index / FRAME_COUNT)):
                key.value = value
            bpy.ops.render.render(write_still=True)
            with Image.open(scene.render.filepath) as image:
                frame = image.convert("RGBA")
            if args.preview:
                frame.save(output.with_name(f"{output.stem}-pose-{index}.png"))
            else:
                frames.append(frame)
            print(f"Rendered frame {index + 1} / {FRAME_COUNT}", flush=True)
    if frames:
        export(frames, output)


if __name__ == "__main__":
    main()
