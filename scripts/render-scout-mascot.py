"""Sculpt, animate, and bake the Site Scout collie using Blender and Pillow."""

from __future__ import annotations

import argparse
import math
from pathlib import Path
import tempfile

import bpy
from mathutils import Vector
from PIL import Image


SIZE = (460, 380)
FRAME_COUNT = 30
FPS = 15
BYTE_LIMIT = 160_000


def paint(name, color, roughness=0.63, metallic=0):
    """Use a soft figurine finish, with stronger specular highlights on eyes and metal."""
    material = bpy.data.materials.new(name)
    if material.node_tree is None:
        material.use_nodes = True
    shader = material.node_tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metallic
    return material


def head_paint(coat, cream):
    """Place a tapered cream blaze on the front of the head using object coordinates."""
    material = coat.copy()
    material.name = 'Collie face markings'
    tree = material.node_tree
    coordinates = tree.nodes.new('ShaderNodeTexCoord')
    axes = tree.nodes.new('ShaderNodeSeparateXYZ')
    tree.links.new(coordinates.outputs['Generated'], axes.inputs[0])

    def math_node(operation, *values):
        node = tree.nodes.new('ShaderNodeMath')
        node.operation = operation
        for index, value in enumerate(values):
            if isinstance(value, (int, float)):
                node.inputs[index].default_value = value
            else:
                tree.links.new(value, node.inputs[index])
        return node.outputs[0]

    def soft_edge(distance, width):
        ramp = tree.nodes.new('ShaderNodeMapRange')
        ramp.interpolation_type = 'SMOOTHERSTEP'
        ramp.inputs['From Min'].default_value = -width
        ramp.inputs['From Max'].default_value = width
        tree.links.new(distance, ramp.inputs['Value'])
        return ramp.outputs[0]

    horizontal = math_node('SUBTRACT', axes.outputs['X'], 0.5)
    lean = math_node('MULTIPLY', axes.outputs['Z'], 0.035)
    offset = math_node('ABSOLUTE', math_node('SUBTRACT', horizontal, lean))
    taper = math_node('SUBTRACT', 0.155, math_node('MULTIPLY', axes.outputs['Z'], 0.105))
    stripe = soft_edge(math_node('SUBTRACT', taper, offset), 0.008)
    cheek_height = math_node('ADD', 0.315, math_node('MULTIPLY', offset, 0.18))
    cheeks = soft_edge(math_node('SUBTRACT', cheek_height, axes.outputs['Z']), 0.015)
    front = soft_edge(math_node('SUBTRACT', 0.53, axes.outputs['Y']), 0.018)
    mask = math_node('MULTIPLY', math_node('MAXIMUM', stripe, cheeks), front)
    mix = tree.nodes.new('ShaderNodeMixRGB')
    tree.links.new(mask, mix.inputs[0])
    shader = tree.nodes['Principled BSDF']
    mix.inputs[1].default_value = shader.inputs['Base Color'].default_value
    mix.inputs[2].default_value = cream.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value
    tree.links.new(mix.outputs[0], shader.inputs['Base Color'])
    return material


def finish(obj, name, material, parent):
    obj.name = name
    if parent is not None:
        obj.parent = parent
    obj.data.materials.append(material)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    return obj


def sphere(name, position, radii, material, parent=None, tilt=0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=24, location=position)
    obj = bpy.context.object
    obj.scale = radii
    obj.rotation_euler.y = math.radians(tilt)
    return finish(obj, name, material, parent)


def pivot(name, position, parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = position
    return obj


def mesh(name, vertices, faces, material, parent=None, smooth=2):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    if smooth:
        subdivision = obj.modifiers.new('Rounded contours', 'SUBSURF')
        subdivision.levels = smooth
    return finish(obj, name, material, parent)


def pillow(name, outline, hub, depth, material, parent=None):
    """Round a hand-drawn outline into a soft, three-dimensional form."""
    hub = Vector(hub)
    outline = [Vector(point) for point in outline]
    rings = [(-1, 0.35), (-0.66, 0.78), (0, 1), (0.73, 0.76), (1, 0.33)]
    vertices = [hub.lerp(point, size) + Vector((0, shift * depth, 0))
                for shift, size in rings for point in outline]
    sides = len(outline)
    faces = [tuple(reversed(range(sides)))]
    for ring in range(len(rings) - 1):
        start = ring * sides
        for side in range(sides):
            next_side = (side + 1) % sides
            faces.append((start + side, start + next_side, start + sides + next_side, start + sides + side))
    faces.append(tuple(range(len(vertices) - sides, len(vertices))))
    return mesh(name, vertices, faces, material, parent)


def stroke(name, points, thickness, material, parent=None):
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = thickness
    curve.bevel_resolution = 3
    spline = curve.splines.new('BEZIER')
    spline.bezier_points.add(len(points) - 1)
    for key, position in zip(spline.bezier_points, points):
        key.co = position
        key.handle_left_type = key.handle_right_type = 'AUTO'
    curve.materials.append(material)
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    return obj


def tail_sculpt(coat, cream, root):
    sections = [((0, 0, 0), 0.13), ((-0.16, 0.015, 0.01), 0.17),
                ((-0.37, 0, 0.06), 0.21), ((-0.56, -0.05, 0.16), 0.21),
                ((-0.72, -0.11, 0.32), 0.18), ((-0.82, -0.14, 0.49), 0.13),
                ((-0.84, -0.16, 0.63), 0.075), ((-0.79, -0.18, 0.72), 0.018)]
    points = [Vector(position) for position, _ in sections]
    sides = 12
    vertices = []
    faces = [tuple(reversed(range(sides)))]
    for index, (point, (_, radius)) in enumerate(zip(points, sections)):
        along = (points[min(index + 1, len(points) - 1)] - points[max(index - 1, 0)]).normalized()
        axis = along.cross(Vector((0, 1, 0))).normalized()
        cross = along.cross(axis).normalized()
        for side in range(sides):
            angle = math.tau * side / sides
            vertices.append(point + radius * (axis * math.cos(angle) + 0.86 * cross * math.sin(angle)))
            if index > 0:
                lower = (index - 1) * sides
                next_side = (side + 1) % sides
                faces.append((lower + side, lower + next_side, lower + sides + next_side, lower + sides + side))
    faces.append(tuple(range(len(vertices) - sides, len(vertices))))
    obj = mesh('Soft curled tail', vertices, faces, coat, root)
    obj.data.materials.append(cream)
    for face in obj.data.polygons[1 + 4 * sides:]:
        face.material_index = 1


def collar(teal, gold, ink):
    sphere('Collar fold', (0, -0.17, 1.08), (0.51, 0.44, 0.10), teal)
    pillow('Scout bandana', [(-0.45, -0.43, 1.11), (0.46, -0.43, 1.11), (0.29, -0.55, 0.86),
                             (0.08, -0.65, 0.64), (0, -0.68, 0.63), (-0.16, -0.65, 0.71),
                             (-0.32, -0.55, 0.91)], (0.02, -0.56, 0.94), 0.063, teal)
    pin = [(0.002, -0.628, 1.037), (0.084, -0.632, 1.025), (0.12, -0.637, 0.971),
           (0.108, -0.651, 0.924), (0.016, -0.670, 0.814), (0, -0.670, 0.807),
           (-0.09, -0.653, 0.916), (-0.108, -0.638, 0.971), (-0.076, -0.632, 1.019)]
    pillow('Map pin charm', pin, (0, -0.655, 0.95), 0.025, gold)
    sphere('Map pin center', (0.004, -0.684, 0.963), (0.033, 0.009, 0.034), ink)


def eye(side, parent, ink, cream, iris, glint, slate):
    position = (side * 0.353, -0.603, 0.438)
    direction = Vector((side * 0.35, -0.94, 0.08))
    socket = pivot('Eye socket', position, parent)
    socket.rotation_euler = direction.to_track_quat('Z', 'Y').to_euler()
    blink = pivot('Blink control', (0, 0, 0), socket)
    sphere('Eye outline', (0, 0, 0.018), (0.186, 0.216, 0.064), ink, blink, tilt=side * 6)
    sphere('Eye whites', (0, 0.006, 0.047), (0.165, 0.195, 0.057), cream, blink)
    sphere('Blue iris', (0.020, -0.009, 0.073), (0.132, 0.160, 0.048), iris, blink)
    sphere('Pupil', (0.033, 0.005, 0.105), (0.097, 0.123, 0.032), ink, blink)
    sphere('Eye catchlight', (0.005, 0.066, 0.133), (0.034, 0.036, 0.010), glint, blink)
    sphere('Small eye catchlight', (0.079, -0.029, 0.129), (0.014, 0.016, 0.008), glint, blink)
    stroke('Eyebrow', [(-0.125, 0.236, -0.017), (-0.046, 0.272, 0.02), (0.045, 0.282, 0.017),
                        (0.122, 0.254, -0.008)], 0.024, slate, socket)
    return blink


def sculpt(materials):
    """Build a seated collie whose paws stay planted through the idle."""
    coat, slate, cream, ink, iris, glint, pink, teal, gold = materials
    sphere('Seated body', (0, 0.18, 0.63), (0.58, 0.53, 0.65), coat)
    tail = pivot('Tail wag', (-0.44, 0.33, 0.30))
    tail_sculpt(coat, cream, tail)
    for side in (-1, 1):
        sphere('Rear haunch', (side * 0.40, 0.11, 0.36), (0.32, 0.36, 0.35), coat, tilt=side * 22)
        sphere('Back paw', (side * 0.485, -0.112, 0.144), (0.23, 0.24, 0.142), cream)
        sphere('Front leg', (side * 0.257, -0.35, 0.43), (0.16, 0.19, 0.39), coat, tilt=side * 7)
        sphere('Front sock', (side * 0.26, -0.40, 0.24), (0.16, 0.18, 0.207), cream, tilt=side * 5)
        sphere('Front paw', (side * 0.265, -0.50, 0.119), (0.191, 0.237, 0.117), cream)
    sphere('White collie chest', (0, -0.265, 0.75), (0.405, 0.285, 0.54), cream)
    collar(teal, gold, ink)

    head = pivot('Head tilt', (0, -0.04, 1.12))
    sphere('Rounded head', (0, -0.105, 0.469), (0.787, 0.60, 0.676), head_paint(coat, cream), head)
    left_ear = [(-0.71, -0.01, 0.806), (-0.85, 0.02, 1.04), (-0.89, 0.07, 1.28),
                (-0.91, 0.10, 1.45), (-0.84, 0.02, 1.48), (-0.68, -0.05, 1.33),
                (-0.38, -0.10, 1.08), (-0.33, -0.07, 0.87)]
    right_ear = [(0.39, -0.07, 0.85), (0.31, -0.04, 1.07), (0.49, -0.05, 1.35),
                 (0.72, -0.04, 1.56), (0.83, -0.06, 1.53), (0.86, -0.16, 1.43),
                 (0.84, -0.31, 1.25), (0.78, -0.23, 1.17), (0.81, -0.17, 0.89)]
    pillow('Left pricked ear', left_ear, (-0.645, -0.02, 1.14), 0.17, coat, head)
    pillow('Right folded ear', right_ear, (0.672, -0.05, 1.19), 0.16, coat, head)
    pillow('Left inner ear', [(-0.71, -0.145, 0.96), (-0.825, -0.11, 1.15), (-0.845, -0.08, 1.36),
                               (-0.80, -0.12, 1.36), (-0.63, -0.19, 1.18), (-0.50, -0.18, 1.04)], (-0.68, -0.184, 1.16), 0.039, pink, head)
    pillow('Right inner ear', [(0.46, -0.17, 1.006), (0.49, -0.18, 1.16), (0.69, -0.16, 1.43),
                                (0.767, -0.20, 1.37), (0.766, -0.24, 1.16), (0.699, -0.21, 1.01)],
           (0.654, -0.21, 1.17), 0.046, pink, head)

    eyes = [eye(side, head, ink, cream, iris, glint, slate) for side in (-1, 1)]
    sphere('Cream chin', (0, -0.510, 0.097), (0.335, 0.226, 0.158), cream, head)
    sphere('Open smile', (0, -0.642, 0.123), (0.209, 0.106, 0.096), ink, head)
    sphere('Tongue', (0.058, -0.729, 0.081), (0.082, 0.037, 0.04), pink, head, tilt=-14)
    for side in (-1, 1):
        sphere('Cream muzzle', (side * 0.119, -0.63, 0.235), (0.19, 0.148, 0.133), cream, head, tilt=side * 13)
    pillow('Rounded nose', [(-0.146, -0.762, 0.311), (-0.12, -0.783, 0.348), (0.126, -0.781, 0.348),
                             (0.153, -0.761, 0.31), (0.089, -0.781, 0.247), (0, -0.792, 0.223),
                             (-0.089, -0.783, 0.252)], (0, -0.791, 0.287), 0.052, ink, head)
    sphere('Soft nose highlight', (-0.043, -0.838, 0.317), (0.037, 0.008, 0.014), slate, head, tilt=-9)
    return head, eyes, tail


def point_at(obj, center):
    obj.rotation_euler = (Vector(center) - obj.location).to_track_quat('-Z', 'Y').to_euler()


def studio(samples):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = SIZE
    scene.render.resolution_percentage = 100
    scene.render.dither_intensity = 0
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.view_settings.view_transform = 'AgX'
    scene.world = bpy.data.worlds.new('Soft studio ambient')
    if scene.world.node_tree is None:
        scene.world.use_nodes = True
    background = scene.world.node_tree.nodes['Background']
    background.inputs['Color'].default_value = (0.8, 0.86, 0.90, 1)
    background.inputs['Strength'].default_value = 0.35

    camera = bpy.data.cameras.new('Portrait camera')
    camera.type = 'ORTHO'
    camera.ortho_scale = 3.66
    view = bpy.data.objects.new('Portrait camera', camera)
    scene.collection.objects.link(view)
    view.location = (1.18, -7.3, 2.86)
    point_at(view, (-0.18, -0.04, 1.30))
    scene.camera = view

    lights = [((-3.5, -4.5, 6), (1, 0.89, 0.73), 560, 4),
              ((3.8, -3.0, 3.8), (0.68, 0.90, 1), 330, 3.8),
              ((2.5, 2.4, 5), (1, 0.82, 0.56), 700, 3.1)]
    for location, color, energy, size in lights:
        data = bpy.data.lights.new('Softbox', 'AREA')
        data.energy, data.color, data.size = energy, color, size
        light = bpy.data.objects.new(data.name, data)
        scene.collection.objects.link(light)
        light.location = location
        point_at(light, (0, 0, 1.16))
    return scene


def pose(head, eyes, tail, phase):
    """Small head tilt, quick blink, and two tapered tail wags per loop."""
    tick = math.tau * phase
    head.rotation_euler = tuple(map(math.radians, (1.8 * math.sin(tick),
                                                  -3 + 5 * math.sin(tick - 0.45),
                                                  -4 + 4 * math.cos(tick))))
    tail.rotation_euler = (0.04 * math.cos(2 * tick), 0.14 * math.sin(2 * tick), -0.13 * math.sin(2 * tick - 0.55))
    open_amount = 1 - 0.95 * math.exp(-((phase - 0.4) / 0.033) ** 2)
    for eye_control in eyes:
        eye_control.scale.y = open_amount


def save_animation(frames, target, workspace):
    """Keep the full frame count while meeting the site's transfer budget."""
    durations = [round((index + 1) * 1000 / FPS) - round(index * 1000 / FPS) for index in range(FRAME_COUNT)]
    candidate = workspace / 'animation.webp'
    for quality in (66, 54, 44, 34):
        frames[0].save(candidate, format='WEBP', save_all=True, append_images=frames[1:],
                       duration=durations, loop=0, quality=quality, alpha_quality=78,
                       method=3, minimize_size=True)
        if candidate.stat().st_size <= BYTE_LIMIT:
            with Image.open(candidate) as output:
                if output.n_frames != FRAME_COUNT or output.mode != 'RGBA':
                    raise ValueError('Animation lost frames or transparency')
            candidate.replace(target)
            return
    raise ValueError('Animation exceeds the transfer budget')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--poster', action='store_true', help='Render only the opening pose as a PNG.')
    parser.add_argument('--samples', type=int, default=12)
    args = parser.parse_args()
    if args.output.suffix != ('.png' if args.poster else '.webp') or args.samples < 1:
        parser.error('use a .webp output, or .png with --poster, and a positive sample count')

    bpy.ops.wm.read_factory_settings(use_empty=True)
    materials = (paint('Slate coat', (0.038, 0.068, 0.096)), paint('Soft slate highlights', (0.108, 0.151, 0.178)),
                 paint('Warm cream coat', (0.84, 0.78, 0.66)), paint('Dark eyes and nose', (0.011, 0.016, 0.022), 0.23),
                 paint('Sea blue iris', (0.022, 0.43, 0.62), 0.26), paint('Ivory glints', (1, 0.97, 0.89), 0.4),
                 paint('Apricot pink', (0.68, 0.235, 0.192)), paint('Teal bandana', (0.035, 0.36, 0.31)),
                 paint('Brass map pin', (0.97, 0.59, 0.13), 0.42, 0.28))
    controls = sculpt(materials)
    scene = studio(args.samples)
    target = args.output.resolve()
    target.parent.mkdir(parents=True, exist_ok=True)
    if args.poster:
        pose(*controls, 0)
        scene.render.filepath = str(target)
        bpy.ops.render.render(write_still=True)
        return

    frames = []
    with tempfile.TemporaryDirectory(prefix='bake-scout-', dir=target.parent) as directory:
        workspace = Path(directory)
        frame_path = workspace / 'frame.png'
        scene.render.filepath = str(frame_path)
        for index in range(FRAME_COUNT):
            pose(*controls, index / FRAME_COUNT)
            bpy.ops.render.render(write_still=True)
            with Image.open(frame_path) as frame:
                frames.append(frame.convert('RGBA'))
        save_animation(frames, target, workspace)
    print(f'Wrote {FRAME_COUNT} frames in {target.stat().st_size:,} bytes to {target}')


if __name__ == '__main__':
    main()
