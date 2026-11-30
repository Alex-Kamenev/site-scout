"""Bake a local GLB model into a small transparent WebP for the Site Scout intro."""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import re
import struct
import tempfile


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--azimuth', type=float, default=48, help='Degrees to camera right of the model front (-Y).')
    parser.add_argument('--elevation', type=float, default=11)
    parser.add_argument('--width', type=int, default=460)
    parser.add_argument('--height', type=int, default=420)
    parser.add_argument('--frames', type=int, default=30)
    parser.add_argument('--fps', type=int, default=15)
    parser.add_argument('--samples', type=int, default=12)
    parser.add_argument('--byte-limit', type=int, default=160_000)
    parser.add_argument('--clip', nargs=2, type=float, metavar=('START_FRAME', 'END_FRAME'))
    parser.add_argument('--idle', action='store_true', help='Animate the rig’s head and tail in a subtle idle loop.')
    parser.add_argument('--tail-tip', nargs=4, type=float, metavar=('Y_START', 'Y_END', 'Z_CENTER', 'Z_RADIUS'),
                        help='Add sway to an unrigged tail using a measured world-space falloff.')
    parser.add_argument('--mirror', action='store_true', help='Face toward copy placed to the right.')
    parser.add_argument('--cartoon', action='store_true', help='Apply the illustrated finish and expressive move to the Site Scout collie.')
    parser.add_argument('--optimize', action='store_true', help='Use a slower WebP encode to retain more frames within the byte limit.')
    args = parser.parse_args()
    if args.model.suffix.lower() != '.glb' or not args.model.is_file():
        parser.error('model must be an existing .glb file')
    if args.output.suffix.lower() != '.webp':
        parser.error('output must end in .webp')
    if args.clip and args.clip[0] >= args.clip[1]:
        parser.error('--clip end frame must follow the start frame')
    if args.clip and args.idle:
        parser.error('use either the imported --clip or the procedural --idle')
    if args.tail_tip and (not args.idle or args.tail_tip[0] >= args.tail_tip[1] or args.tail_tip[3] <= 0):
        parser.error('--tail-tip requires --idle, increasing Y limits and a positive Z radius')
    if min(args.width, args.height, args.frames, args.fps, args.samples, args.byte_limit) < 1:
        parser.error('render dimensions, frame count, FPS, samples and byte limit must be positive')
    return args


def check_embedded_glb(path):
    """Accept a glTF 2.0 binary with no references to outside buffers or images."""
    size = path.stat().st_size
    with path.open('rb') as model:
        header = model.read(20)
        if len(header) != 20:
            raise ValueError('truncated GLB header')
        magic, version, declared_size, json_size, chunk = struct.unpack('<4sIII4s', header)
        if magic != b'glTF' or version != 2 or declared_size != size or chunk != b'JSON' or json_size > size - 20:
            raise ValueError('invalid GLB 2.0 header')
        document = json.loads(model.read(json_size))
    for item in document.get('buffers', []) + document.get('images', []):
        uri = item.get('uri')
        if uri is not None and not uri.startswith('data:'):
            raise ValueError('GLB resources must be embedded')


def action_range(objects):
    """Read the imported scene's active action and unmuted NLA frame ranges."""
    intervals = []
    for obj in objects:
        data = obj.animation_data
        if not data:
            continue
        if data.action:
            intervals.append(tuple(data.action.frame_range))
        if data.use_nla:
            for track in data.nla_tracks:
                if not track.mute:
                    intervals.extend((strip.frame_start, strip.frame_end) for strip in track.strips if not strip.mute)
    if not intervals:
        return None
    return min(start for start, end in intervals), max(end for start, end in intervals)


def author_idle(objects, frames, cartoon=False):
    """Animate only the named head and tail bones, in their rest-space axes."""
    from mathutils import Quaternion, Vector

    for armature in (obj for obj in objects if obj.type == 'ARMATURE'):
        bones = sorted(armature.pose.bones, key=lambda bone: len(bone.parent_recursive))
        head = next((bone for bone in bones if re.search(r'head(?:[ _.-]\d+)?$', bone.name.lower())), None)
        tails = [bone for bone in bones if 'tail' in bone.name.lower()][:2]
        if head or tails:
            break
    else:
        raise ValueError('no named head or tail bones found for --idle')

    for obj in objects:
        obj.animation_data_clear()
    motions = []
    for index, bone in enumerate(tails):
        motions.append((bone, 14 if index == 0 else 7, index * 0.36))
    if head:
        motions.append((head, 13 if cartoon else 8, None))

    for bone, degrees, phase_shift in motions:
        local_space = (armature.matrix_world @ bone.bone.matrix_local).to_quaternion().inverted()
        up = local_space @ Vector((0, 0, 1))
        side = local_space @ Vector((1, 0, 0))
        forward = local_space @ Vector((0, -1, 0))
        baseline = bone.matrix_basis.to_quaternion()
        bone.rotation_mode = 'QUATERNION'
        for index in range(17):
            phase = index / 16
            if phase_shift is None:
                turn = degrees * 0.5 * (1 - math.cos(math.tau * phase))
                pitch = -6.5 * 0.5 * (1 - math.cos(math.tau * phase)) if cartoon else 2 * math.sin(math.tau * phase)
                tilt = 4 * math.sin(math.tau * phase) if cartoon else 0
            else:
                turn = degrees * math.sin(2 * math.tau * phase + phase_shift)
                pitch = 0
                tilt = 0
            bone.rotation_quaternion = (baseline @ Quaternion(up, math.radians(turn))
                                        @ Quaternion(side, math.radians(pitch)) @ Quaternion(forward, math.radians(tilt)))
            bone.keyframe_insert(data_path='rotation_quaternion', frame=1 + frames * phase)
    print('Idle motion: ' + ', '.join(bone.name for bone, degrees, phase_shift in motions), flush=True)
    return 1, frames + 1


def animate_tail_tip(mesh, tail_tip, frames, cartoon=False):
    """Bend the distal tail surface when the source has no tail bone."""
    from mathutils import Vector

    y_start, y_end, z_center, z_radius = tail_tip
    region_size = y_end - y_start
    scale_to_local = mesh.matrix_world.to_3x3().inverted()
    if mesh.data.shape_keys is None:
        mesh.shape_key_add(name='Basis')
    sway = mesh.shape_key_add(name='Tail tip sway', from_mix=False)
    sway.slider_min = -1
    affected = 0
    for vertex in sway.data:
        point = mesh.matrix_world @ vertex.co
        along = max(0, min(1, (point.y - y_start) / region_size))
        vertical = max(0, 1 - ((point.z - z_center) / z_radius) ** 2)
        weight = along ** 2 * vertical ** 2
        if weight > 0:
            reach = region_size * (0.56 if cartoon else 0.32)
            vertex.co += scale_to_local @ Vector((reach * weight, 0, 0))
            affected += 1
    if affected == 0:
        raise ValueError('the tail tip bounds did not match any mesh vertices')
    for index in range(17):
        phase = index / 16
        sway.value = math.sin(2 * math.tau * phase)
        sway.keyframe_insert(data_path='value', frame=1 + frames * phase)
    print(f'Tail tip sway affects {affected} vertices.', flush=True)


def style_cartoon(mesh):
    """Round the collie's head and keep its painted markings in a simple matte finish."""
    from mathutils import Vector

    pivot = Vector((0.0, -0.345, 0.524))
    local = mesh.matrix_world.to_3x3().inverted()
    if mesh.data.shape_keys is None:
        mesh.shape_key_add(name='Basis')
    head = mesh.shape_key_add(name='Rounder head', from_mix=False)
    for vertex in head.data:
        point = mesh.matrix_world @ vertex.co
        t = max(0, min(1, (-point.y - 0.175) / 0.155))
        weight = t * t * (3 - 2 * t)
        vertex.co += local @ ((point - pivot) * (0.29 * weight))
    head.value = 1

    weld = mesh.modifiers.new('Close texture seams', 'WELD')
    weld.merge_threshold = 0.00004
    smooth = mesh.modifiers.new('Soften the sculpt', 'SMOOTH')
    smooth.factor = 0.62
    smooth.iterations = 5
    for polygon in mesh.data.polygons:
        polygon.use_smooth = True

    for material in mesh.data.materials:
        if not material or not material.node_tree:
            continue
        tree = material.node_tree
        shader = next((node for node in tree.nodes if node.type == 'BSDF_PRINCIPLED'), None)
        if not shader or not shader.inputs['Base Color'].is_linked:
            continue
        source = shader.inputs['Base Color'].links[0].from_socket
        for name in ('Normal', 'Metallic', 'Roughness'):
            socket = shader.inputs[name]
            for link in list(socket.links):
                tree.links.remove(link)
        shader.inputs['Metallic'].default_value = 0
        shader.inputs['Roughness'].default_value = 0.79
        palette = tree.nodes.new('ShaderNodeValToRGB')
        palette.color_ramp.interpolation = 'EASE'
        colors = [
            (0.0, (0.022, 0.051, 0.073, 1)),
            (0.095, (0.082, 0.136, 0.168, 1)),
            (0.25, (0.45, 0.44, 0.37, 1)),
            (0.55, (0.98, 0.89, 0.69, 1)),
        ]
        for index, (position, color) in enumerate(colors):
            entry = palette.color_ramp.elements[index] if index < 2 else palette.color_ramp.elements.new(position)
            entry.position = position
            entry.color = color
        saturation = tree.nodes.new('ShaderNodeSeparateColor')
        saturation.mode = 'HSV'
        preserve_accent = tree.nodes.new('ShaderNodeMapRange')
        preserve_accent.inputs['From Min'].default_value = 0.2
        preserve_accent.inputs['From Max'].default_value = 0.72
        preserve_accent.inputs['To Min'].default_value = 0.15
        preserve_accent.inputs['To Max'].default_value = 0.72
        mix = tree.nodes.new('ShaderNodeMixRGB')
        tree.links.new(source, saturation.inputs['Color'])
        tree.links.new(saturation.outputs[1], preserve_accent.inputs['Value'])
        tree.links.new(preserve_accent.outputs[0], mix.inputs[0])
        tree.links.new(source, palette.inputs[0])
        tree.links.new(palette.outputs['Color'], mix.inputs[1])
        tree.links.new(source, mix.inputs[2])
        tree.links.new(mix.outputs[0], shader.inputs['Base Color'])


def add_cartoon_eyes(bpy):
    """Attach illustrated eyes to the sculpt's eye surfaces and head joint."""
    from mathutils import Vector

    rig = next(obj for obj in bpy.context.scene.objects if obj.type == 'ARMATURE')
    head = next(bone for bone in rig.pose.bones if re.search(r'head(?:_\d+)?$', bone.name.lower()))

    def material(name, color, roughness):
        result = bpy.data.materials.new(name)
        result.use_nodes = True
        shader = result.node_tree.nodes.get('Principled BSDF')
        shader.inputs['Base Color'].default_value = (*color, 1)
        shader.inputs['Roughness'].default_value = roughness
        return result

    ink = material('Eye outline', (0.018, 0.019, 0.023), 0.57)
    iris = material('Dark amber iris', (0.38, 0.195, 0.070), 0.55)
    glint = material('Cream eye catchlight', (0.98, 0.90, 0.72), 0.72)

    def oval(name, where, normal, radius, height, depth, surface):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, location=where)
        eye = bpy.context.object
        eye.name = name
        eye.rotation_euler = normal.to_track_quat('Z', 'Y').to_euler()
        eye.scale = (radius, height, depth)
        eye.data.materials.append(surface)
        for polygon in eye.data.polygons:
            polygon.use_smooth = True
        bpy.context.view_layer.update()
        world = eye.matrix_world.copy()
        eye.parent = rig
        eye.parent_type = 'BONE'
        eye.parent_bone = head.name
        eye.matrix_world = world

    for point, normal, radius in [
        ((0.0777, -0.3946, 0.5251), (0.55, -0.82, 0.16), 0.021),
        ((0.0127, -0.4305, 0.5314), (0.15, -0.98, 0.13), 0.018),
    ]:
        point = Vector(point)
        normal = Vector(normal).normalized()
        screen_up = (Vector((0, 0, 1)) - normal * normal.z).normalized()
        screen_left = normal.cross(screen_up).normalized()
        oval('Eye outline', point, normal, radius, radius * 0.72, radius * 0.36, ink)
        oval('Iris', point + normal * (radius * 0.38), normal, radius * 0.65, radius * 0.64, radius * 0.18, iris)
        pupil = point + normal * (radius * 0.58) + screen_left * (radius * 0.06)
        oval('Pupil', pupil, normal, radius * 0.39, radius * 0.41, radius * 0.12, ink)
        catchlight = pupil + normal * (radius * 0.14) + (screen_left + screen_up) * (radius * 0.21)
        oval('Catchlight', catchlight, normal, radius * 0.17, radius * 0.17, radius * 0.06, glint)


def frame_set(scene, frame):
    number = math.floor(frame)
    scene.frame_set(number, subframe=frame - number)


def bounds_at_frames(bpy, meshes, frames):
    from mathutils import Vector

    corners = []
    for frame in frames:
        frame_set(bpy.context.scene, frame)
        depsgraph = bpy.context.evaluated_depsgraph_get()
        for source in meshes:
            mesh = source.evaluated_get(depsgraph)
            corners.extend(mesh.matrix_world @ Vector(corner) for corner in mesh.bound_box)
    center = Vector([(min(point[axis] for point in corners) + max(point[axis] for point in corners)) / 2 for axis in range(3)])
    return center, corners


def light_scene(bpy, center, radius, camera_rotation, cartoon=False):
    from mathutils import Vector

    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new('Soft ambient')
    scene.world.use_nodes = True
    backdrop = scene.world.node_tree.nodes.get('Background')
    backdrop.inputs['Color'].default_value = (0.78, 0.86, 0.91, 1)
    backdrop.inputs['Strength'].default_value = 0.40 if cartoon else 0.27

    lights = [
        ('Warm key', (-2.4, 3.4, 3.6), (1, 0.87, 0.71), 410, 3.8),
        ('Cool fill', (2.5, 1.2, 2.6), (0.71, 0.86, 1), 160, 3.4),
        ('Rim', (0.7, 2.4, -2.6), (0.78, 1, 0.93), 350, 2.5),
    ]
    for name, position, color, energy, size in lights:
        light = bpy.data.lights.new(name, 'AREA')
        light.energy = energy * radius * radius
        light.color = color
        light.shape = 'DISK'
        light.size = size * radius
        obj = bpy.data.objects.new(name, light)
        scene.collection.objects.link(obj)
        obj.location = center + radius * (camera_rotation @ Vector(position))
        obj.rotation_euler = (center - obj.location).to_track_quat('-Z', 'Y').to_euler()


def configure_render(bpy, args, center, corners):
    from mathutils import Vector

    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = args.samples
    scene.cycles.use_denoising = True
    scene.render.resolution_x = args.width
    scene.render.resolution_y = args.height
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.view_settings.view_transform = 'AgX'

    angle = math.radians(args.azimuth)
    elevation = math.radians(args.elevation)
    toward_camera = Vector((math.sin(angle) * math.cos(elevation),
                            -math.cos(angle) * math.cos(elevation), math.sin(elevation)))
    radius = max((point - center).length for point in corners)
    if radius <= 0:
        raise ValueError('model has empty bounds')
    rotation = (-toward_camera).to_track_quat('-Z', 'Y')
    inverse = rotation.inverted()
    projected = [inverse @ (point - center) for point in corners]
    min_x, max_x = min(point.x for point in projected), max(point.x for point in projected)
    min_y, max_y = min(point.y for point in projected), max(point.y for point in projected)
    camera = bpy.data.cameras.new('Guide camera')
    camera.type = 'ORTHO'
    camera.sensor_fit = 'HORIZONTAL'
    camera.clip_start = radius / 100
    camera.clip_end = radius * 20
    camera.ortho_scale = 1.14 * max(max_x - min_x, (max_y - min_y) * args.width / args.height)
    camera_obj = bpy.data.objects.new('Guide camera', camera)
    scene.collection.objects.link(camera_obj)
    target = center + rotation @ Vector(((min_x + max_x) / 2, (min_y + max_y) / 2, 0))
    camera_obj.location = target + toward_camera * radius * 5
    camera_obj.rotation_euler = rotation.to_euler()
    scene.camera = camera_obj
    light_scene(bpy, center, radius, rotation, args.cartoon)


def export_webp(frames, args):
    from PIL import Image

    attempts = ([(1, 81), (1, 71), (1, 59), (2, 76), (2, 62), (3, 70), (3, 55), (4, 50)] if args.optimize
                else [(1, 77), (1, 69), (1, 58), (2, 74), (2, 61), (3, 68), (3, 54), (4, 48)])
    with tempfile.TemporaryDirectory(prefix='guide-webp-', dir=args.output.parent) as scratch:
        candidate = Path(scratch) / 'candidate.webp'
        for step, quality in attempts:
            candidates = frames[::step]
            durations = [round(1000 * min(index + step, len(frames)) / args.fps) - round(1000 * index / args.fps)
                         for index in range(0, len(frames), step)]
            candidates[0].save(candidate, format='WEBP', save_all=len(candidates) > 1,
                               append_images=candidates[1:], duration=durations, loop=0,
                               quality=quality, method=6 if args.optimize else 4, minimize_size=args.optimize)
            size = candidate.stat().st_size
            if size <= args.byte_limit:
                with Image.open(candidate) as encoded:
                    frame_count = encoded.n_frames
                if args.idle and frame_count < 2 and len(frames) > 1:
                    raise ValueError('the head and tail controls did not move the rendered mesh')
                candidate.replace(args.output)
                print(f'Wrote {frame_count} frames, {size:,} bytes to {args.output}')
                return
    raise ValueError(f'could not fit the animation in {args.byte_limit:,} bytes')


def main():
    args = parse_args()
    check_embedded_glb(args.model)
    import bpy
    from PIL import Image, ImageFilter

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(args.model.resolve()))
    scene = bpy.context.scene
    meshes = [obj for obj in scene.objects if obj.type == 'MESH' and obj.visible_get() and not obj.hide_render]
    if not meshes:
        raise ValueError('the GLB contains no mesh to render')
    # Recreate the product lighting rather than using lights imported from a preview environment.
    for obj in list(scene.objects):
        if obj.type in {'CAMERA', 'LIGHT'}:
            bpy.data.objects.remove(obj, do_unlink=True)

    primary_mesh = max(meshes, key=lambda obj: len(obj.data.vertices))
    if args.cartoon:
        style_cartoon(primary_mesh)
        add_cartoon_eyes(bpy)
    interval = author_idle(scene.objects, args.frames, args.cartoon) if args.idle else args.clip or action_range(scene.objects)
    if args.tail_tip:
        animate_tail_tip(primary_mesh, args.tail_tip, args.frames, args.cartoon)
    if interval and args.frames > 1:
        start, end = interval
        frames = [start + (end - start) * index / args.frames for index in range(args.frames)]
    else:
        frames = [interval[0] if interval else scene.frame_current]
    print(f'Rendering {len(frames)} frames from {len(meshes)} mesh objects', flush=True)
    center, corners = bounds_at_frames(bpy, meshes, frames)
    configure_render(bpy, args, center, corners)
    args.output = args.output.resolve()
    args.output.parent.mkdir(parents=True, exist_ok=True)

    images = []
    with tempfile.TemporaryDirectory(prefix='guide-frames-', dir=args.output.parent) as scratch:
        png = Path(scratch) / 'frame.png'
        scene.render.filepath = str(png)
        for frame in frames:
            frame_set(scene, frame)
            bpy.ops.render.render(write_still=True)
            with Image.open(png) as image:
                rgba = image.convert('RGBA')
                if args.cartoon:
                    outline = Image.new('RGBA', rgba.size, (22, 47, 52, 0))
                    alpha = rgba.getchannel('A').filter(ImageFilter.MaxFilter(3)).point(lambda value: round(value * 0.68))
                    outline.putalpha(alpha)
                    rgba = Image.alpha_composite(outline, rgba)
                images.append(rgba.transpose(Image.Transpose.FLIP_LEFT_RIGHT) if args.mirror else rgba)
    export_webp(images, args)


if __name__ == '__main__':
    main()
