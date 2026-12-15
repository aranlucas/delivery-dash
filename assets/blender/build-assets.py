"""Build Delivery Dash's production vehicle and street-prop assets in Blender.

Run this script from Blender (or through Blender MCP). It saves the editable source
scene and exports the named meshes consumed by the React Three Fiber runtime.
"""

from pathlib import Path
import math

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


ROOT = Path(__file__).resolve().parents[2]
SOURCE_PATH = ROOT / "assets" / "blender" / "delivery-dash-assets.blend"
VEHICLE_DIR = ROOT / "public" / "models" / "vehicles"
PROP_PATH = ROOT / "public" / "models" / "street-props.glb"


VEHICLES = {
    "taxi": {
        "length": 5.2,
        "width": 2.5,
        "sill": -0.5,
        "wheel_radius": 0.46,
        "wheel_width": 0.42,
        "axle_inset": 0.24,
        "arch": 0.1,
        "checkers": True,
        "profile": [
            (0.0, 0.78, 0.14, 0.62),
            (0.06, 0.92, 0.06, 0.72),
            (0.2, 1.0, 0.03, 0.76),
            (0.5, 1.0, 0.03, 0.78),
            (0.78, 1.0, 0.03, 0.72),
            (0.92, 0.93, 0.06, 0.58),
            (1.0, 0.8, 0.15, 0.48),
        ],
    },
    "sedan": {},
    "van": {
        "length": 5.6,
        "width": 2.6,
        "checkers": False,
        "profile": [
            (0.0, 0.86, 0.1, 1.5),
            (0.08, 0.98, 0.04, 1.56),
            (0.3, 1.0, 0.02, 1.58),
            (0.62, 1.0, 0.02, 1.58),
            (0.66, 1.0, 0.02, 1.0),
            (0.84, 0.98, 0.04, 0.9),
            (0.94, 0.92, 0.08, 0.76),
            (1.0, 0.82, 0.16, 0.6),
        ],
    },
    "hatch": {
        "length": 4.2,
        "width": 2.35,
        "checkers": False,
        "profile": [
            (0.0, 0.82, 0.12, 0.92),
            (0.08, 0.95, 0.05, 0.98),
            (0.26, 1.0, 0.03, 1.0),
            (0.6, 1.0, 0.03, 0.86),
            (0.86, 0.96, 0.05, 0.6),
            (1.0, 0.82, 0.14, 0.48),
        ],
    },
    "sports": {
        "length": 5.0,
        "width": 2.62,
        "sill": -0.6,
        "arch": 0.14,
        "checkers": False,
        "profile": [
            (0.0, 0.84, 0.12, 0.56),
            (0.08, 0.96, 0.04, 0.7),
            (0.26, 1.0, 0.02, 0.8),
            (0.55, 1.0, 0.02, 0.7),
            (0.82, 0.98, 0.02, 0.78),
            (1.0, 0.82, 0.1, 0.44),
        ],
    },
}


def complete_specs():
    base = VEHICLES["taxi"]
    VEHICLES["sedan"] = {**base, "checkers": False}
    # The cab has a short, squared-off boot with room for the raised light clusters.
    VEHICLES["taxi"] = {**base, "profile": [
        (0, .88, .06, .78), (.035, .95, .035, .86), (.12, .98, .035, .88),
        (.24, 1, .025, .9), (.5, 1, .025, .86), (.76, 1, .03, .83),
        (.94, .98, .045, .78), (1, .91, .06, .725),
    ]}
    for name, partial in list(VEHICLES.items()):
        VEHICLES[name] = {**base, **partial}


def reset():
    # Remove datablocks directly so a hidden authoring helper from a previous run
    # cannot survive selection-based deletion and force unstable `.001` node names.
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for collection in list(bpy.data.collections):
        if collection != bpy.context.scene.collection:
            bpy.data.collections.remove(collection)
    for mesh in list(bpy.data.meshes):
        bpy.data.meshes.remove(mesh)
    for camera in list(bpy.data.cameras):
        bpy.data.cameras.remove(camera)
    for light in list(bpy.data.lights):
        bpy.data.lights.remove(light)
    for material in list(bpy.data.materials):
        bpy.data.materials.remove(material)


def material(name, color, metallic=0.0, roughness=0.6, emission=None):
    value = bpy.data.materials.new(name)
    value.diffuse_color = (*color, 1.0)
    value.use_nodes = True
    shader = value.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1.0)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    if emission:
        shader.inputs["Emission Color"].default_value = (*emission, 1.0)
        shader.inputs["Emission Strength"].default_value = 2.4
    return value


def move_to_collection(obj, collection):
    for owner in list(obj.users_collection):
        owner.objects.unlink(obj)
    collection.objects.link(obj)


def game_to_blender(point):
    x, y, z = point
    return (x, -z, y)


def bump(position, center, spread):
    return max(0.0, 1.0 - ((position - center) / spread) ** 2)


def body_half_width(spec, position):
    width_scale = spec["profile"][-1][1]
    for start, end in zip(spec["profile"], spec["profile"][1:]):
        if start[0] <= position <= end[0]:
            progress = 0.0 if start[0] == end[0] else (position - start[0]) / (end[0] - start[0])
            width_scale = start[1] + (end[1] - start[1]) * progress
            break
    flare = spec["arch"] * (
        bump(position, spec["axle_inset"], 0.15)
        + bump(position, 1.0 - spec["axle_inset"], 0.15)
    )
    return spec["width"] * 0.5 * width_scale + flare


def interpolate_station(stations, position):
    """Return (width scale, bottom, top) of a station list at a normalized length position."""
    for start, end in zip(stations, stations[1:]):
        if start[0] <= position <= end[0]:
            progress = 0.0 if start[0] == end[0] else (position - start[0]) / (end[0] - start[0])
            return tuple(a + (b - a) * progress for a, b in zip(start[1:], end[1:]))
    return tuple(stations[-1][1:] if position > stations[-1][0] else stations[0][1:])


def profile_top(spec, position):
    """Interpolate the body shoulder height at a normalized length position."""
    return interpolate_station(spec["profile"], position)[2]


def arch_radius(spec):
    return spec["wheel_radius"] * 1.08


def body_stations(spec):
    """Resample the body profile densely and cut round wheel arches into it.

    The authored profile only has a handful of stations, which is too coarse for a
    circular opening. Extra stations are added only across each arch (plus its exact
    edges) so the loft follows the arch without bloating the instanced fleet body, and
    the shoulder is lifted just enough to keep a fender lip over each tyre.
    """
    length = spec["length"]
    radius = arch_radius(spec)
    axles = (spec["axle_inset"], 1.0 - spec["axle_inset"])
    positions = {station[0] for station in spec["profile"]}
    for axle in axles:
        span = radius / length
        positions.update(axle + span * (index / 4 - 1) for index in range(1, 8))
        for side in (-1, 1):
            edge = axle + side * span
            positions.update((edge - side * 0.0006, edge + side * 0.0006))
    axle_height = spec["wheel_radius"] - 0.8 - spec["sill"]
    stations = []
    for position in sorted(p for p in positions if 0.0 <= p <= 1.0):
        width_scale, bottom, top = interpolate_station(spec["profile"], position)
        for axle in axles:
            distance = abs(position - axle) * length
            if distance < radius:
                arch_top = axle_height + math.sqrt(radius * radius - distance * distance)
                bottom = max(bottom, arch_top)
                top = max(top, arch_top + 0.06)
        stations.append((position, width_scale, bottom, top))
    return stations


def end_layout(spec, rear):
    """Bumper and lamp placement (relative to the sill) for one end of the body."""
    station = spec["profile"][0] if rear else spec["profile"][-1]
    bottom, top = station[2], station[3]
    bumper_top = bottom + 0.12
    room = top - bumper_top
    lamp_height = min(0.16, max(0.06, room * 0.5))
    half_width = body_half_width(spec, 0.0 if rear else 1.0)
    return {
        "bumper_y": bumper_top - 0.11,
        "bumper_width": half_width * 2 * 0.96,
        "lamp_y": bumper_top + room * 0.5,
        "lamp_height": lamp_height,
        "lamp_x": half_width * 0.6,
        "lamp_width": min(spec["width"] * 0.24, half_width * 0.62),
        "z": (-1 if rear else 1) * spec["length"] * 0.5,
    }


def coachwork(name, spec, collection, mat):
    """Crowned deck, pinched waist, rolled shoulders and a continuous wheel opening."""
    verts = []
    for position, _, bottom, top in body_stations(spec):
        w = body_half_width(spec, position)
        y = spec["sill"] + bottom
        h = top - bottom
        z = spec["length"] * (position - .5)
        edge = [
            (.78, 0), (.92, .045), (.975, .14), (.99, .43), (1, .72),
            (.995, .83), (.971, .916), (.91, .972), (.72, .99), (.37, 1),
        ]
        section = [(w*x,y+h*t) for x,t in edge]
        section += [(-x, height) for x, height in reversed(section)]
        verts.extend(game_to_blender((x, height, z)) for x, height in section)
    return surface(name, verts, len(section), collection, mat)


def surface(name, verts, count, collection, mat):
    """Join corresponding points of successive contour rings. Leave end caps flat."""
    faces = []
    for start in range(0, len(verts)-count, count):
        for i in range(count):
            a, b = start+i, start+(i+1)%count
            faces.append((a, b, b+count, a+count))
    faces += [tuple(reversed(range(count))), tuple(range(len(verts)-count, len(verts)))]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    for polygon in list(mesh.polygons)[:-2]:
        polygon.use_smooth = True
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    return obj


def canopy(name, rings, collection, mat):
    """Rounded plan sections from the window belt up to the roof."""
    vertices = []
    for height, width, rear, front, radius in reversed(rings):
        for sx, sz, start in [(1,1,0), (-1,1,90), (-1,-1,180), (1,-1,270)]:
            for i in range(5):
                a = math.radians(start + i*22.5)
                x = sx*(width-radius) + radius*math.cos(a)
                z = (front if sz > 0 else rear) - sz*radius + radius*math.sin(a)
                vertices.append(game_to_blender((x, height, z)))
    # XZ winds downwards, while the roof grows upwards.
    return surface(name, vertices, 20, collection, mat)


def brace(name, a, b, radius, collection, mat):
    delta = Vector(game_to_blender(b)) - Vector(game_to_blender(a))
    center = tuple((x+y)/2 for x,y in zip(a,b))
    rod = cylinder(name, center, radius, delta.length, collection, mat, 8)
    rod.rotation_euler = delta.to_track_quat("Z","Y").to_euler()
    return rod


def lettering(text, position, width, height, collection, mat, rear=True):
    bpy.ops.object.text_add(location=game_to_blender(position))
    obj = bpy.context.object
    obj.data.body = text
    obj.data.align_x = "CENTER"
    obj.data.align_y = "CENTER"
    obj.data.offset = .022
    obj.data.shear = .13
    obj.data.resolution_u = 3
    obj.data.extrude = .006
    bpy.ops.object.convert(target="MESH")
    # Scale the converted outline in local space before turning it toward the road.
    for axis, span in enumerate((width, height)):
        coordinates = [vertex.co[axis] for vertex in obj.data.vertices]
        low, high = min(coordinates), max(coordinates)
        for vertex in obj.data.vertices:
            vertex.co[axis] = ((vertex.co[axis]-low) / (high-low) - .5) * span
    obj.rotation_euler = (math.pi/2, 0, math.pi if rear else 0)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    obj.data.materials.append(mat)
    move_to_collection(obj, collection)
    return obj


def cube(name, location, size, collection, mat, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(location=game_to_blender(location))
    obj = bpy.context.object
    obj.name = name
    obj.scale = (size[0] * 0.5, size[2] * 0.5, size[1] * 0.5)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    move_to_collection(obj, collection)
    if bevel:
        modifier = obj.modifiers.new("Edge break", "BEVEL")
        modifier.width = bevel
        modifier.segments = 2 if bevel >= .04 else 1
    return obj


def cylinder(name, location, radius, depth, collection, mat, vertices=10, axis="y"):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=vertices,
        radius=radius,
        depth=depth,
        location=game_to_blender(location),
    )
    obj = bpy.context.object
    obj.name = name
    if axis == "x":
        obj.rotation_euler[1] = math.pi / 2
    elif axis == "z":
        obj.rotation_euler[0] = math.pi / 2
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    obj.data.materials.append(mat)
    move_to_collection(obj, collection)
    return obj


def sphere(name, location, radius, collection, mat, segments=10, rings=5, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=segments,
        ring_count=rings,
        radius=radius,
        location=game_to_blender(location),
    )
    obj = bpy.context.object
    obj.name = name
    obj.scale = (scale[0], scale[2], scale[1])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    move_to_collection(obj, collection)
    return obj


def tyre(name, location, radius, width, collection, mat, segments=18):
    """Revolve an open-centre tyre so the recessed rim shows through the sidewall."""
    # (radius scale, axle offset scale) around the cross-section, ending on the inner lip.
    section = [(0.66, -0.46), (0.9, -0.5), (1.0, -0.38), (1.0, 0.38), (0.9, 0.5), (0.66, 0.46)]
    smooth_edges = {1, 2, 3, 5}  # shoulders, tread and inner lip; sidewalls stay flat
    count = len(section)
    vertices = []
    for step in range(segments):
        angle = 2 * math.pi * step / segments
        for radial, axial in section:
            vertices.append(
                game_to_blender(
                    (axial * width, radial * radius * math.cos(angle), radial * radius * math.sin(angle))
                )
            )
    faces = []
    smooth = []
    for step in range(segments):
        following = (step + 1) % segments
        for edge in range(count):
            nxt = (edge + 1) % count
            faces.append(
                (step * count + edge, following * count + edge, following * count + nxt, step * count + nxt)
            )
            smooth.append(edge in smooth_edges)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.polygons.foreach_set("use_smooth", smooth)
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    obj.location = game_to_blender(location)
    collection.objects.link(obj)
    return obj


def rim(name, location, radius, width, collection, mat):
    """Recessed five-spoke rim, symmetric across the axle so one mesh serves all four corners."""
    alloy = name.startswith("taxi_")
    disc = cylinder(name, location, radius * (.18 if alloy else .66), width * 0.62, collection, mat, 12, "x")
    parts = [
        disc,
        cylinder(f"{name}_hub", location, radius * 0.2, width * 0.84, collection, mat, 8, "x"),
    ]
    if alloy:
        x, y, z = location
        for side in [-1,1]:
            bpy.ops.mesh.primitive_torus_add(major_radius=radius*.642, minor_radius=.026,
                major_segments=32, minor_segments=6, rotation=(0,math.pi/2,0),
                location=game_to_blender((x+side*width*.443,y,z)))
            lip = bpy.context.object
            move_to_collection(lip,collection)
            parts.append(lip)
    for index in range(5):
        spoke = cube(
            f"{name}_spoke",
            location,
            (width*.81, radius*.52, radius*.14) if alloy else (width*.72, radius*.44, radius*.1),
            collection,
            mat,
        )
        # Push the spoke out along the wheel radius, then spin it about the axle.
        for vertex in spoke.data.vertices:
            vertex.co.z += radius * 0.4
        spoke.rotation_euler[0] = index * 2 * math.pi / 5
        bpy.context.view_layer.objects.active = spoke
        spoke.select_set(True)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        spoke.select_set(False)
        parts.append(spoke)
    return join(name, parts, mat)


def apply_modifiers(obj):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    for modifier in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=modifier.name)
    obj.select_set(False)


def join(name, parts, mat=None):
    for part in parts:
        apply_modifiers(part)
    bpy.ops.object.select_all(action="DESELECT")
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    result = parts[0]
    result.name = name
    result.data.name = name
    if mat:
        result.data.materials.clear()
        result.data.materials.append(mat)
    result.select_set(False)
    return result


def make_parent(name, collection):
    parent = bpy.data.objects.new(name, None)
    collection.objects.link(parent)
    return parent


def parent_all(parent, objects):
    for obj in objects:
        obj.parent = parent


def wheel_positions(spec):
    y = spec["wheel_radius"] - 0.8
    front_position = 1.0 - spec["axle_inset"]
    rear_position = spec["axle_inset"]
    front = -spec["length"] * 0.5 + front_position * spec["length"]
    rear = -spec["length"] * 0.5 + rear_position * spec["length"]
    front_x = body_half_width(spec, front_position) - spec["wheel_width"] * 0.3
    rear_x = body_half_width(spec, rear_position) - spec["wheel_width"] * 0.3
    return [
        ("front_left", -front_x, y, front),
        ("front_right", front_x, y, front),
        ("rear_left", -rear_x, y, rear),
        ("rear_right", rear_x, y, rear),
    ]


def bake_occlusion(parts, receivers, reach):
    """Bake short-range contact shadows in model space, shared by every instance."""
    bpy.context.view_layer.update()
    vertices, polygons = [], []
    for obj in parts:
        offset = len(vertices)
        vertices.extend(obj.matrix_local @ v.co for v in obj.data.vertices)
        polygons.extend(tuple(offset+i for i in face.vertices) for face in obj.data.polygons)
    tree = BVHTree.FromPolygons(vertices, polygons)
    samples = 32
    rays = []
    for i in range(samples):
        angle = i * math.pi * (3 - math.sqrt(5))
        r = math.sqrt((i+.5)/samples)
        rays.append(Vector((r*math.cos(angle), r*math.sin(angle), math.sqrt(1-r*r))))
    for obj in receivers:
        mesh = obj.data
        shade = mesh.color_attributes.new(name="Contact", type="BYTE_COLOR", domain="POINT")
        normal_matrix = obj.matrix_local.to_3x3().inverted().transposed()
        for v in mesh.vertices:
            normal = (normal_matrix @ v.normal).normalized()
            origin = obj.matrix_local @ v.co + normal * .015
            basis = normal.to_track_quat("Z", "Y")
            occlusion = 0
            for ray in rays:
                distance = tree.ray_cast(origin, basis @ ray, reach)[3]
                if distance is not None:
                    occlusion += 1-distance/reach
            value = max(.47, 1 - .91 * occlusion/samples)
            shade.data[v.index].color = (value, value, value, 1)


def cab_stripe(body, collection, mat):
    """Project the checkers onto the loft, including the curved fender shoulders."""
    mesh = body.data
    tree = BVHTree.FromPolygons([v.co for v in mesh.vertices], [p.vertices[:] for p in mesh.polygons])
    vertices, faces = [], []
    for side in (-1, 1):
        for column in range(40):
            for row in range(2):
                if (column + row) % 2:
                    continue
                for u in range(5):
                    z = (column - 20 + u/4)*.12
                    for v in range(5):
                        y = .066 + (row + v/4)*.104 - max(0, z-1.95)*.125
                        point = tree.ray_cast((side*2,-z,y),(-side,0,0),1)[0]
                        vertices.append(None if point is None else (point.x+side*.011,-z,y))
                        if u and v:
                            k = len(vertices)-1
                            quad = (k-6,k-5,k,k-1)
                            if all(vertices[n] is not None for n in quad):
                                faces.append(quad if side == 1 else quad[::-1])
    stripe = bpy.data.meshes.new("cab livery")
    stripe.from_pydata([v or (0,0,0) for v in vertices], [], faces)
    stripe.materials.append(mat)
    obj = bpy.data.objects.new("cab livery", stripe)
    collection.objects.link(obj)
    return obj


def cab_driver(collection):
    """One vertex-coloured mesh for the driver, shades and steering wheel."""
    mat = material("Driver", (1,1,1))
    shader = mat.node_tree.nodes.get("Principled BSDF")
    colors = mat.node_tree.nodes.new("ShaderNodeVertexColor")
    colors.layer_name = "Driver"
    mat.node_tree.links.new(colors.outputs["Color"], shader.inputs["Base Color"])
    pieces = []
    def tint(obj, rgb):
        layer = obj.data.color_attributes.new(name="Driver", type="BYTE_COLOR", domain="POINT")
        for v in layer.data:
            v.color = (*rgb,1)
        pieces.append(obj)
    def oval(label, center, size, rgb):
        tint(sphere(label, center, 1, collection, mat, 12, 8, size), rgb)
    coral, skin, ink = (1,.045,.008), (.91,.43,.19), (.025,.012,.028)
    oval("shirt",(.51,.49,.44),(.26,.241,.18),coral)
    oval("neck",(.51,.65,.45),(.09,.1,.09),skin)
    oval("face",(.51,.756,.48),(.138,.155,.145),skin)
    oval("hair",(.51,.817,.428),(.153,.125,.145),ink)
    oval("quiff",(.51,.875,.536),(.16,.062,.087),ink)
    oval("nose",(.51,.74,.618),(.026,.032,.036),skin)
    oval("shades",(.51,.782,.597),(.145,.047,.036),ink)
    oval("smile",(.51,.69,.603),(.053,.014,.012),(1,.96,.88))
    for side in [-1,1]:
        x = .51+side*.195
        oval("sleeve",(x,.54,.49),(.101,.105,.144),coral)
        tint(brace("forearm",(x,.49,.55),(x,.565,.756),.055,collection,mat),skin)
        oval("hand",(x,.565,.756),(.06,.065,.064),skin)
    bpy.ops.mesh.primitive_torus_add(major_radius=.196,minor_radius=.021,major_segments=24,
        minor_segments=6,location=game_to_blender((.51,.524,.75)),rotation=(1.18,0,0))
    wheel = bpy.context.object
    move_to_collection(wheel,collection)
    tint(wheel,ink)
    # Pleated oxblood seats and a cream piping strip around the upper bolster.
    for z, width, height in [(-.888,1.98,.6),(.101,1.94,.663)]:
        tint(cube("bench",(0,height-.129,z),(width,.31,.206),collection,mat,.058),(.29,.031,.015))
        tint(cube("piping",(0,height+.015,z),(width-.065,.028,.216),collection,mat,.012),(.98,.71,.3))
        for n in range(-7,8):
            tint(cube("pleat",(n*.122,height-.102,z-.102),(.107,.185,.024),collection,mat,.01),(.48,.055,.018))
    driver = join("taxi_driver", pieces, mat)
    return driver


def build_vehicle(kind, spec, mats, display_x):
    collection = bpy.data.collections.new(f"Vehicle_{kind}")
    bpy.context.scene.collection.children.link(collection)
    parent = make_parent(f"vehicle_{kind}", collection)

    # Each greenhouse has its own rake, belt height and roof footprint.
    # Belt Y, roof Y, lower rear/front, upper rear/front, roof half-width.
    belt, peak, rear, nose, upper_rear, upper_nose, half = {
        "taxi": (.35, 1.015, -1.56, 1.32, -.90, .65, .965),
        "sedan": (.23, .91, -1.7, 1.52, -.8, .69, .93),
        "hatch": (.38, 1.03, -1.84, 1.23, -1.5, .46, .945),
        "sports": (.11, .69, -1.57, 1.36, -.46, .54, .89),
        "van": (.32, 1.18, .62, 2.24, .74, 1.69, 1.12),
    }[kind]
    waist = spec["width"] * .45
    if kind == "taxi":
        # An open touring cab has only a windscreen, raked back toward the seats.
        glass = canopy("taxi_glass", [
            (belt, waist-.065, nose-.045, nose, .015),
            (peak, half, upper_nose-.045, upper_nose, .015),
        ], collection, mats["glass"])
        paint = [coachwork("coachwork", spec, collection, mats["paint"])]
    else:
        glass = canopy(f"{kind}_glass", [
            (belt-.13,waist-.02,rear,nose,.22),
            (belt,waist,rear,nose,.21),
            (peak-.1,half,upper_rear,upper_nose,.19),
            (peak-.05,half-.035,upper_rear+.04,upper_nose-.04,.18),
        ], collection, mats["glass"])
        paint = [
            coachwork("coachwork", spec, collection, mats["paint"]),
            canopy("roof", [
                (peak-.125, half+.025, upper_rear-.055, upper_nose+.055, .21),
                (peak-.072, half+.02, upper_rear-.036, upper_nose+.04, .22),
                (peak-.025, half-.04, upper_rear+.015, upper_nose-.03, .23),
                (peak, half-.17, upper_rear+.16, upper_nose-.14, .21),
            ], collection, mats["paint"]),
        ]
    if kind == "van":
        paint.append(cube("cargo roof", (0,1.05,-.93), (2.48,.26,3.5), collection, mats["paint"], .12))
    mirror_z = nose-.28
    mirror_base = belt+.035
    mirror_x = waist+.21
    trim_parts, bright = [], []
    for side in [-1,1]:
        if kind == "taxi":
            bright.append(brace("windscreen upright", (side*1.06,belt,nose-.02),
                                (side*half,peak,upper_nose-.02),.043,collection,mats["bright"]))
        else:
            for start, end in [(rear,upper_rear), (nose,upper_nose)]:
                paint.append(brace("raked pillar", (side*(waist-.056),belt-.045,start),
                                   (side*(half-.076), peak-.068,end), .083, collection, mats["paint"]))
        if kind not in ("van", "taxi"):
            trim_parts.append(brace("window divider", (side*waist,belt,-.02),
                                    (side*half,peak-.1,-.02), .053, collection, mats["trim"]))
        bright.append(brace("belt moulding",(side*waist,belt,rear+.1),
                            (side*waist,belt,nose-.1),.026,collection,mats["bright"]))
    if kind == "taxi":
        # Rolled boot lid and return at the outer edge catch the sun in chase view.
        paint.append(cube("boot lid", (0,.208,-2.574), (1.858,.148,.158), collection,mats["paint"],.048))
        trim_parts.append(cube("lid shadow",(0,.142,-2.629),(1.83,.018,.04),collection,mats["trim"],.008))
        bright.append(cube("windscreen header",(0,peak,upper_nose-.02),(2.01,.07,.085),collection,mats["bright"],.027))
        trim_parts.append(cube("floor",(0,.387,-.11),(2.13,.055,2.35),collection,mats["trim"],.022))
        trim_parts.append(cube("dashboard",(0,.423,1.025),(2.09,.18,.43),collection,mats["trim"],.067))
        trim_parts.append(cube("folded hood",(0,.455,-1.14),(2.16,.145,.29),collection,mats["trim"],.062))
        bright.append(cube("deck spine",(0,.381,-1.9),(.036,.028,1.17),collection,mats["bright"],.009))
        bright.append(brace("aerial",(.996,.33,-1.94),(1.015,1.08,-2.09),.011,collection,mats["bright"]))
        for side in [-1,1]:
            paint.append(brace("hood ridge",(side*.81,.302,1.47),(side*.78,.257,2.35),.032,collection,mats["paint"]))
            trim_parts.append(cube("door cap",(side*1.042,.395,-.06),(.109,.078,2.1),collection,mats["trim"],.031))
            bright.append(cube("mirror glass",(side*(mirror_x+.05),mirror_base+.1,mirror_z-.123),
                               (.188,.124,.024),collection,mats["bright"],.011))
    body = join(f"{kind}_body", paint, mats["paint"])
    for rear_end in (True, False):
        layout = end_layout(spec, rear_end)
        direction = -1 if rear_end else 1
        bumper_y = spec["sill"] + layout["bumper_y"]
        trim_parts.append(cube("wraparound bumper", (0, bumper_y, layout["z"]-direction*.095),
                               (layout["bumper_width"]+.15,.18,.38), collection, mats["trim"], .075))
        bright.append(cube("bumper blade", (0,bumper_y+.052, layout["z"]+direction*.088),
                           (layout["bumper_width"]+.045,.044,.048),collection,mats["bright"],.015))
    rocker_length = (1.0 - 2 * spec["axle_inset"]) * spec["length"] - 2 * arch_radius(spec) - 0.12
    for side in (-1, 1):
        trim_parts.append(
            cube(
                f"{kind}_mirror_arm",
                (side * (mirror_x - 0.12), mirror_base + 0.04, mirror_z),
                (0.3, 0.05, 0.1),
                collection,
                mats["trim"],
            )
        )
        trim_parts.append(
            cube(
                f"{kind}_mirror",
                (side * (mirror_x + 0.05), mirror_base + 0.1, mirror_z),
                (0.244, 0.174, 0.24),
                collection,
                mats["trim"],
                0.02,
            )
        )
        trim_parts.append(
            cube(
                f"{kind}_rocker",
                (side * (spec["width"] * 0.5 + 0.01), spec["sill"] + 0.14, 0),
                (0.12, 0.16, rocker_length),
                collection,
                mats["trim"],
                0.018,
            )
        )
        # A readable door break and two handles make the side elevation feel like a car rather
        # than one uninterrupted extrusion, while remaining cheap enough for the shared LOD.
        door_position = 0.5
        door_top = profile_top(spec, door_position)
        trim_parts.append(
            cube(
                f"{kind}_door_seam",
                (
                    side * (body_half_width(spec, door_position) + 0.018),
                    spec["sill"] + 0.18 + (door_top - 0.22) * 0.5,
                    0,
                ),
                (0.045, max(0.22, door_top - 0.22), 0.045),
                collection,
                mats["trim"],
                0.008,
            )
        )
        for handle_position in (0.38, 0.6):
            trim_parts.append(
                cube(
                    f"{kind}_door_handle",
                    (
                        side * (body_half_width(spec, handle_position) + 0.035),
                        -.035 if kind == "taxi" else spec["sill"] + profile_top(spec, handle_position) * 0.68,
                        -spec["length"] * 0.5 + handle_position * spec["length"],
                    ),
                    (0.075, 0.065, 0.28),
                    collection,
                    mats["trim"],
                    0.018,
                )
            )
        for position in (spec["axle_inset"], 1.0 - spec["axle_inset"]):
            trim_parts.append(
                cylinder(
                    f"{kind}_wheel_liner",
                    (
                        side * (body_half_width(spec, position) - spec["wheel_width"] * 0.1),
                        spec["wheel_radius"] - 0.8,
                        -spec["length"] * 0.5 + position * spec["length"],
                    ),
                    spec["wheel_radius"] * 1.11,
                    spec["wheel_width"] * 0.16,
                    collection,
                    mats["trim"],
                    16,
                    "x",
                )
            )
    front = end_layout(spec, False)
    back = end_layout(spec, True)
    trim_parts.extend(
        [
            cube(
                f"{kind}_grille",
                (0, spec["sill"] + front["lamp_y"], front["z"] - 0.02),
                (
                    max(0.3, 2 * (front["lamp_x"] - front["lamp_width"] * 0.5) - 0.12),
                    front["lamp_height"] * 0.85,
                    0.08,
                ),
                collection,
                mats["trim"],
                0.015,
            ),
            cube(
                f"{kind}_diffuser",
                (0, spec["sill"] + back["bumper_y"] - 0.06, back["z"] + 0.02),
                (spec["width"] * 0.5, 0.12, 0.2),
                collection,
                mats["trim"],
                0.016,
            ),
        ]
    )
    if kind not in ("van", "taxi"):
        panel_position = .84
        trim_parts.append(
            cube(
                f"{kind}_panel_break",
                (
                    0,
                    spec["sill"] + profile_top(spec, panel_position) + 0.018,
                    -spec["length"] * 0.5 + panel_position * spec["length"],
                ),
                (body_half_width(spec, panel_position) * 1.45, 0.025, 0.045),
                collection,
                mats["trim"],
                0.006,
            )
        )
    if spec["checkers"]:
        trim_parts.append(cab_stripe(body, collection, mats["trim"]))
    # The same silhouette details also go into the instanced traffic mesh.
    silhouette = []
    def detail(name, center, size):
        silhouette.append(cube(name, center, size, collection, mats["trim"]))

    for layout, sign in ([] if kind == "taxi" else [(front, 1), (back, -1)]):
        for side in (-1, 1):
            detail("lamp surround", (side * layout["lamp_x"], spec["sill"] + layout["lamp_y"],
                   layout["z"] + sign * .015), (layout["lamp_width"] + .09, layout["lamp_height"] + .08, .08))
    deck = spec["sill"] + profile_top(spec, .08)
    rear_z = back["z"]

    if kind == "sports":
        for side in (-1, 1):
            detail("wing strut", (side * .75, deck + .16, rear_z + .38), (.09, .4, .24))
            detail("end plate", (side * 1.19, deck + .38, rear_z + .38), (.055, .2, .48))
        detail("rear wing", (0, deck + .36, rear_z + .38), (2.38, .085, .42))
    elif kind == "van":
        detail("split doors", (0, .33, rear_z - .015), (.05, 1.3, .05))
        for side in (-1, 1):
            detail("roof rack", (side * .82, peak + .065, -.92), (.095, .12, 2.9))
            for height in (.05, .72):
                detail("hinge", (side * .96, height, rear_z - .02), (.18, .09, .07))
    elif kind == "hatch":
        detail("visor", (0, peak - .13, rear_z + .42), (1.87, .095, .53))
        for side in (-1, 1):
            detail("roof rail", (side * .79, peak + .04, -.58), (.09, .12, 1.35))
    elif kind == "sedan":
        detail("boot lip", (0, deck, rear_z+.27), (1.96, .07, .15))

    if kind == "taxi":
        # Recessed quad lamps, polished grille slats and full-width bumper blades.
        trim_parts.append(cube("grille inset", (0,-.048,2.614), (2.18,.425,.1), collection,mats["trim"],.045))
        for y in [-.197,-.123,-.049,.025,.099]:
            bright.append(cube("grille slat",(0,y,2.677),(.89,.025,.038),collection,mats["bright"],.009))
        bright.append(cube("grille spine",(0,-.05,2.698),(.046,.345,.036),collection,mats["bright"],.009))
        for end in [-1,1]:
            bright.append(cube("chrome bumper",(0,-.381,end*2.71),(2.39,.158,.161),collection,mats["bright"],.047))
            trim_parts.append(cube("rub strip",(0,-.39,end*2.79),(2.25,.041,.027),collection,mats["trim"],.01))
        trim_parts.append(cube("tail panel",(0,-.072,-2.623),(2.237,.443,.097),collection,mats["trim"],.046))
        trim_parts.append(cube("plate recess",(0,-.113,-2.638),(.786,.37,.11),collection,mats["trim"],.05))
        for side in [-1,1]:
            for x in [.62,.952]:
                bright.append(cylinder("lamp bezel",(side*x,-.045,2.677),.163,.076,collection,mats["bright"],24,"z"))
                trim_parts.append(cylinder("lamp seal",(side*x,-.045,2.718),.141,.024,collection,mats["trim"],24,"z"))
            for x in [.567,.907]:
                bright.append(cylinder("tail bezel",(side*x,-.065,-2.677),.161,.068,collection,mats["bright"],24,"z"))
                trim_parts.append(cylinder("tail gasket",(side*x,-.065,-2.712),.138,.016,collection,mats["trim"],24,"z"))
            bright.append(cube("deck trim",(side*.58,.162,-2.669),(1.01,.035,.038),collection,mats["bright"],.01))
            bright.append(cylinder("tailpipe", (side*.7,-.555,-2.54), .103,.42,collection,mats["bright"],16,"z"))
            trim_parts.append(cylinder("exhaust bore",(side*.7,-.555,-2.758),.073,.025,collection,mats["trim"],16,"z"))
            trim_parts.append(cube("bumper guard",(side*.46,-.396,-2.777),(.075,.22,.099),collection,mats["trim"],.025))
            for i in range(11):
                for j in range(2):
                    x=side*(.826+.098*j)
                    z=-2.43+i*.105
                    y=spec["sill"]+profile_top(spec,.5+z/spec["length"])+.006-.003*j
                    target,material = (trim_parts,"trim") if (i+j)%2 else (bright,"bright")
                    target.append(cube("flag inlay",(x,y,z),(.098,.017,.105),collection,mats[material]))
        bright.append(cube("enamel plate",(0,-.113,-2.695),(.684,.288,.048),collection,mats["bright"],.02))
        trim_parts.append(lettering("RUSH",(0,-.128,-2.727),.506,.149,collection,mats["trim"]))
        bright.append(cylinder("boot lock",(0,.071,-2.639),.044,.089,collection,mats["bright"],12,"z"))
        trim_parts.append(cylinder("key slot",(0,.071,-2.69),.023,.014,collection,mats["trim"],8,"z"))
        for side in [-1,1]:
            bright.append(cylinder("plate screw",(side*.273,-.016,-2.723),.016,.014,collection,mats["bright"],8,"z"))
        detail("meter base", (0,peak+.04,upper_nose), (.95,.07,.27))
        trim_parts.append(cube("sign case",(0,peak+.193,upper_nose),(.87,.312,.215),collection,mats["trim"],.036))

    # Keep a low-detail set of wheel centres for parked cars and city traffic.
    hubs = join(f"{kind}_hubs", [
        cylinder("hubcap", (x + math.copysign(.21, x), y, z), .263, .045, collection, mats["bright"], 12, "x")
        for _, x, y, z in wheel_positions(spec)
    ], mats["bright"])
    chrome = join(f"{kind}_bright", bright, mats["bright"])
    fleet_parts = []
    for part in silhouette:
        copy = part.copy()
        collection.objects.link(copy)
        fleet_parts.append(copy)
    trim = join(f"{kind}_trim", trim_parts + silhouette, mats["trim"])

    def lights(rear):
        layout = end_layout(spec, rear)
        direction = -1 if rear else 1
        output = []
        lamp = mats["tail" if rear else "head"]
        if kind == "taxi":
            centers = [.567,.907] if rear else [.62,.952]
            return join("taxi_taillights" if rear else "taxi_headlights", [
                cylinder("lens",(side*x,-.065 if rear else -.045,-2.731 if rear else 2.739),
                         .119,.037,collection,lamp,24,"z")
                for side in [-1,1] for x in centers
            ], lamp)
        if rear and kind != "van":
            output.append(cube("high stop light", (0, deck + .055, back["z"] + .19),
                               (.57, .065, .105), collection, lamp, .012))
        if not rear and kind != "taxi":
            output.append(cube("rear registration", (0, spec["sill"] + back["bumper_y"], back["z"]-.065),
                               (.46, .145, .035), collection, lamp, .01))
        for side in (-1, 1):
            output.append(
                cube(
                    f"{kind}_{'tail' if rear else 'head'}light_part",
                    (
                        side * layout["lamp_x"],
                        spec["sill"] + layout["lamp_y"],
                        layout["z"] + direction * 0.067,
                    ),
                    (layout["lamp_width"], layout["lamp_height"], 0.1),
                    collection,
                    mats["tail" if rear else "head"],
                    0.015,
                )
            )
        return join(
            f"{kind}_{'taillights' if rear else 'headlights'}",
            output,
            mats["tail" if rear else "head"],
        )

    headlights = lights(False)
    taillights = lights(True)
    wheels = []
    for position_name, x, y, z in wheel_positions(spec):
        wheels.append(
            tyre(
                f"{kind}_{position_name}_tyre",
                (x, y, z),
                spec["wheel_radius"],
                spec["wheel_width"],
                collection,
                mats["tyre"],
                segments=32 if kind == "taxi" else 18,
            )
        )
        wheels.append(
            rim(
                f"{kind}_{position_name}_rim",
                (x, y, z),
                spec["wheel_radius"],
                spec["wheel_width"],
                collection,
                mats["rim"],
            )
        )

    if kind == "taxi":
        topper = join("taxi_topper", [
            lettering("TAXI",(0,peak+.193,upper_nose+sign*.115),.696,.212,collection,mats["topper"],sign<0)
            for sign in [-1,1]
        ], mats["topper"])
        fleet_parts.append(cube("fleet sign",(0,peak+.193,upper_nose),(.87,.312,.215),collection,mats["trim"]))
    else:
        topper = cube(
            f"{kind}_topper",
            (0, peak + 0.21, -0.1),
            (1.06, 0.33, 0.48),
            collection,
            mats["topper"],
            0.08,
        )

    # Coarse instancing LOD: same footprint as the full trim, without bevels or small details.
    for rear, layout in ((False, front), (True, back)):
        direction = -1 if rear else 1
        fleet_parts.append(
            cube(
                f"{kind}_fleet_bumper_{'rear' if rear else 'front'}",
                (0, spec["sill"] + layout["bumper_y"], layout["z"] - direction * 0.06),
                (layout["bumper_width"], 0.22, 0.22),
                collection,
                mats["trim"],
            )
        )
    fleet_parts.append(
        cube(
            f"{kind}_fleet_grille",
            (0, spec["sill"] + front["lamp_y"], front["z"] - 0.02),
            (max(0.3, 2 * (front["lamp_x"] - front["lamp_width"] * 0.5) - 0.12), front["lamp_height"] * 0.85, 0.08),
            collection,
            mats["trim"],
        )
    )
    for _, x, _, z in wheel_positions(spec):
        fleet_parts.append(
            cylinder(
                f"{kind}_fleet_wheel",
                (x, spec["wheel_radius"] - 0.8, z),
                spec["wheel_radius"],
                spec["wheel_width"],
                collection,
                mats["trim"],
                8,
                "x",
            )
        )
    fleet_trim = join(f"{kind}_fleet_trim", fleet_parts, mats["trim"])

    bake_occlusion([body, glass, trim, chrome, *wheels], [body, chrome], .56)
    objects = [body, glass, trim, chrome, headlights, taillights, topper, fleet_trim, hubs, *wheels]
    if kind == "taxi":
        objects.append(cab_driver(collection))
    parent_all(parent, objects)
    parent.location.x = display_x
    return parent, objects


def food_signs(collection, parent):
    """Enamel reliefs above the side windows. Bake the palette into a single draw per dish."""
    palette = {
        "bun": (.96,.37,.025), "leaf": (.28,.65,.024), "red": (.91,.028,.013),
        "brown": (.158,.038,.009), "cream": (1,.89,.59), "gold": (1,.62,.018),
        "azure": (.017,.325,.69), "icing": (.95,.095,.27),
    }
    enamel = material("Enamel", (1,1,1))
    bsdf = enamel.node_tree.nodes.get("Principled BSDF")
    node = enamel.node_tree.nodes.new("ShaderNodeVertexColor")
    node.layer_name = "Glaze"
    enamel.node_tree.links.new(node.outputs["Color"], bsdf.inputs["Base Color"])
    pieces = []
    def tint(obj, key):
        apply_modifiers(obj)
        layer = obj.data.color_attributes.new(name="Glaze", type="BYTE_COLOR", domain="POINT")
        for v in layer.data:
            v.color = (*palette[key],1)
        pieces.append(obj)
    def oval(key,x,y,z,w,h,d):
        tint(sphere(key,(x,y,z),1,collection,enamel,12,6,(w,h,d)),key)
    def finish_sign(name, x):
        sign = join("prop_"+name, pieces, enamel)
        sign.parent = parent("sign_"+name,x)
        pieces.clear()

    oval("bun",0,-.41,0,.91,.245,.34)
    oval("brown",0,-.195,0,.946,.212,.37)
    for i in range(9):
        oval("leaf",(i-4)*.206,.065,.17,.212,.136,.23)
    tint(cube("cheese",(0,-.069,.24),(1.88,.14,.36),collection,enamel,.061),"gold")
    oval("red",0,.185,.04,.89,.14,.37)
    oval("bun",0,.33,.075,.94,.363,.352)
    for x,y in [(-.59,.43),(-.2,.523),(.17,.366),(.52,.46)]:
        oval("cream",x,y,.394-.24*x*x,.064,.034,.045)
    finish_sign("burger",16)

    oval("azure",0,-.12,0,.923,.559,.42)
    oval("cream",0,-.59,0,.49,.111,.29)
    oval("bun",0,.22,.03,.904,.245,.423)
    oval("cream",-.364,.326,.21,.273,.306,.108)
    oval("gold",-.364,.326,.311,.139,.138,.045)
    for x in [.06,.33,.61]:
        oval("leaf",x,.32,.29,.149,.123,.079)
    for x in [.45,.74]:
        tint(brace("chopstick",(x-.45,.16,-.06),(x,.79,-.06),.043,collection,enamel),"brown")
    tint(cube("rim",(0,.132,.35),(1.968,.125,.24),collection,enamel,.056),"red")
    finish_sign("bowl",19)

    for z, radius, key in [(0,.268,"bun"),(.095,.222,"icing")]:
        bpy.ops.mesh.primitive_torus_add(major_radius=.50,minor_radius=radius,major_segments=20,
            minor_segments=8,location=game_to_blender((0,0,z)),rotation=(math.pi/2,0,0))
        obj=bpy.context.object
        obj.data.materials.append(enamel)
        move_to_collection(obj,collection)
        tint(obj,key)
    for i in range(14):
        a=i*math.tau/14
        oval(["cream","gold","azure"][i%3],.518*math.cos(a),.518*math.sin(a),.311,.067,.034,.024)
    finish_sign("donut",22)

    for i in range(2):
        x = -.93+i*1.03
        tint(brace("skewer",(x,-.72,0),(x+.81,.73,0),.046,collection,enamel),"brown")
        for j,key in enumerate(["red","bun","leaf","gold"]):
            snack = cube(key,(x+.21+j*.155,-.35+j*.275,0),(.65,.298,.42),collection,enamel,.085)
            snack.rotation_euler.y=-.51
            tint(snack,key)
    finish_sign("skewers",25)


def build_props(mats):
    collection = bpy.data.collections.new("Street_Props")
    bpy.context.scene.collection.children.link(collection)
    roots = []

    def root(name, display_x):
        value = make_parent(name, collection)
        value.location.x = display_x
        roots.append(value)
        return value

    food_signs(collection, root)

    tree = root("prop_tree", 29)
    branches = [cylinder("tree stem",(0,.38,0),.064,.76,collection,mats["wood"],8)]
    crowns = []
    for i in range(7):
        angle = i*2.4
        y = .8 + .04*i
        x,z = .31*math.cos(angle),.31*math.sin(angle)
        branches.append(brace("fork",(0,.44+i*.042,0),(x,y,z),.038,collection,mats["wood"]))
        crowns.append(sphere("foliage",(x,y,z),.398,collection,mats["leaf"],7,4,(1,.93,1)))
    crowns.append(sphere("top foliage",(0,1.22,0),.485,collection,mats["leaf"],8,5))
    fork = join("prop_tree_wood",branches,mats["wood"])
    crown = join("prop_tree_leaves",crowns,mats["leaf"])
    bpy.context.view_layer.update()
    greens = crown.data.color_attributes.new(name="Foliage", type="BYTE_COLOR", domain="POINT")
    for v in crown.data.vertices:
        x,y,h = crown.matrix_local @ v.co
        light = min(1,max(.1,(h-.26)*.73)) * (.89+.11*math.sin(67*x+13*y))
        greens.data[v.index].color=(light**1.7,light,.65*light,1)
    parent_all(tree, [fork,crown])

    hydrant_root = root("prop_hydrant", -7.5)
    hydrant = join(
        "prop_hydrant_mesh",
        [
            cylinder("hydrant_foot", (0, 0.12, 0), 0.34, 0.2, collection, mats["hydrant"], 10),
            cylinder("hydrant_body", (0, 0.61, 0), 0.25, 0.82, collection, mats["hydrant"], 10),
            sphere("hydrant_dome", (0, 1.02, 0), 0.25, collection, mats["hydrant"], 10, 5, (1, 0.72, 1)),
            cylinder("hydrant_stem", (0, 1.2, 0), 0.11, 0.25, collection, mats["hydrant"], 8),
            cylinder("hydrant_collar", (0, .97, 0), .295, .075, collection, mats["hydrant"]),
            cylinder("hydrant_cap", (0, .63, .26), .16, .19, collection, mats["hydrant"], 8, "z"),
            cylinder("hydrant_nut", (0, .63, .38), .075, .07, collection, mats["hydrant"], 6, "z"),
            cylinder("hydrant_port_left", (-0.3, 0.76, 0), 0.12, 0.22, collection, mats["hydrant"], 8, "x"),
            cylinder("hydrant_port_right", (0.3, 0.76, 0), 0.12, 0.22, collection, mats["hydrant"], 8, "x"),
        ],
        mats["hydrant"],
    )
    hydrant.parent = hydrant_root

    bin_root = root("prop_bin", -4.5)
    bin_mesh = join("prop_bin_mesh", [
        cylinder("bin liner", (0, .48, 0), .47, .96, collection, mats["bin"]),
        *[cylinder("rib", (.49*math.cos(i*math.pi/8),.55,.49*math.sin(i*math.pi/8)), .045, .82, collection,mats["bin"],6)
          for i in range(16)],
        cylinder("bin rim", (0, .97, 0), .54, .09, collection, mats["bin"]),
        cylinder("rain hood", (0, 1.24, 0), .54, .1, collection, mats["bin"]),
        *[cube("hood support", (side*.4, 1.1, 0), (.09, .25, .21), collection, mats["bin"])
          for side in (-1, 1)],
    ], mats["bin"])
    bin_mesh.scale.x = 0.9
    bin_mesh.scale.y = 0.84
    bpy.context.view_layer.objects.active = bin_mesh
    bin_mesh.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bin_mesh.select_set(False)
    bin_mesh.parent = bin_root

    bench_root = root("prop_bench", 0)
    bench = join(
        "prop_bench_mesh",
        [
            *[cube("bench slat", (0, .72, z), (2.8, .16, .19), collection, mats["wood"], .018)
              for z in (-.235, 0, .235)],
            *[cube("armrest", (x, 1.02, 0), (.13, .1, .66), collection, mats["wood"], .02)
              for x in (-1.28, 1.28)],
            *[cube("back rail",(0,.925+i*.238,.28+i*.044),(2.8,.201,.129),collection,mats["wood"],.023)
              for i in range(3)],
            *[brace("back upright",(x,.67,.22),(x,1.48,.4),.065,collection,mats["wood"]) for x in [-.92,.92]],
            *[brace("arm upright",(x,.68,-.236),(x,1.01,-.236),.05,collection,mats["wood"]) for x in [-1.28,1.28]],
            cube("bench_leg_left", (-0.92, 0.34, 0), (0.18, 0.68, 0.48), collection, mats["wood"], 0.035),
            cube("bench_leg_right", (0.92, 0.34, 0), (0.18, 0.68, 0.48), collection, mats["wood"], 0.035),
        ],
        mats["wood"],
    )
    bench.parent = bench_root

    light_root = root("prop_streetlight", 5.2)
    pole = join(
        "prop_streetlight_pole",
        [
            cylinder("streetlight_pole", (0, 3, 0), 0.09, 6.0, collection, mats["metal"], 8),
            cylinder("pedestal", (0, .36, 0), .18, .72, collection, mats["metal"], 8),
            cylinder("base", (0, .08, 0), .29, .16, collection, mats["metal"], 8),
            cylinder("collar", (0, 5.88, 0), .14, .36, collection, mats["metal"], 8),
            brace("swan neck",(0,5.3,0),(0,6,.66),.078,collection,mats["metal"]),
            brace("swan neck",(0,6,.66),(0,6.25,1.33),.078,collection,mats["metal"]),
            brace("swan neck",(0,6.25,1.33),(0,6.25,1.93),.078,collection,mats["metal"]),
            *[cylinder("banner rail",(0,y,.58),.039,1.35,collection,mats["metal"],8,"z")
              for y in [2.85,5.15]],
            cube("streetlight_housing", (0, 6.22, 1.93), (0.64, 0.24, 0.89), collection, mats["metal"], 0.06),
        ],
        mats["metal"],
    )
    lens = cube(
        "prop_streetlight_lens",
        (0, 6.08, 1.93),
        (0.5, 0.08, 0.72),
        collection,
        mats["glow"],
        0.025,
    )
    parent_all(light_root, [pole, lens])

    palm_root = root("prop_palm", 10.5)
    # Tapered rings follow a curved growth axis. The crown returns to centre at seven metres.
    bark = []
    for i in range(19):
        t = i/18
        r = .21 + .105 * (1-t)**3
        offset = .31 * math.sin(t*math.pi)
        z = t*7
        for lip, dz in [(1.13,0),(1,.089)]:
            for j in range(8):
                a = j*math.pi/4
                bark.append(game_to_blender((offset+r*lip*math.cos(a),z+dz,r*lip*math.sin(a))))
    trunk = surface("prop_palm_trunk",bark,8,collection,mats["trunk"])
    # The XZ sections here grow upwards, opposite to the greenhouse ring order.
    for polygon in trunk.data.polygons:
        polygon.flip()
    # Keep a centred pivot for the variable-height trunk instances.
    for v in trunk.data.vertices:
        v.co.z -= 3.5
    trunk.location.z = 3.5
    vertices = []
    faces = []
    segments = 16
    # Each folded leaflet grows out of the same arcing stem. The gaps between
    # successive tips cast broken shadows, even on the undecorated pavements.
    def stem(t):
        return 2.55*t - 4.3*t*t
    for step in range(segments):
        t, u = step/segments, (step+1)/segments
        width = .075 + .68 * math.sin(math.pi*(t+u)/2)**.64
        sweep = width*(.72+t*.53)
        for side in [-1,1]:
            k = len(vertices)
            vertices.extend(game_to_blender(v) for v in [
                (0,stem(t),t*4.25),
                (side*width,stem(t)-width*.56,t*4.25+sweep),
                (side*width*.84,stem(u)-width*.65,u*4.25+sweep-.075),
                (0,stem(u),u*4.25),
            ])
            faces.append((k,k+3,k+2,k+1) if side==1 else (k,k+1,k+2,k+3))
    mesh = bpy.data.meshes.new("prop_palm_frond")
    mesh.from_pydata(vertices, [], faces)
    mesh.materials.append(mats["leaf"])
    frond = bpy.data.objects.new("prop_palm_frond", mesh)
    collection.objects.link(frond)
    frond.location = game_to_blender((0, 7, 0))
    tint = mesh.color_attributes.new(name="Leaf", type="BYTE_COLOR", domain="POINT")
    for v in mesh.vertices:
        t = -v.co.y/4.75
        light = .33 + t*.64 + (.24 if v.index%4 in [0,3] else 0)
        tint.data[v.index].color=(light, light, .7*light, 1)
    for obj in [bin_mesh, hydrant, bench, trunk]:
        bake_occlusion([obj],[obj],.49)
    parent_all(palm_root, [trunk, frond])
    return roots


def select_tree(parent):
    bpy.ops.object.select_all(action="DESELECT")
    parent.select_set(True)
    for child in parent.children_recursive:
        child.select_set(True)
    bpy.context.view_layer.objects.active = parent


def export_parent(parent, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    display_location = parent.location.copy()
    parent.location = (0, 0, 0)
    bpy.context.view_layer.update()
    select_tree(parent)
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        use_selection=True,
        export_materials="EXPORT",
        export_vertex_color="ACTIVE",
        export_cameras=False,
        export_lights=False,
        export_extras=True,
        export_texcoords=False,
    )
    parent.location = display_location
    bpy.context.view_layer.update()


def export_props(roots):
    PROP_PATH.parent.mkdir(parents=True, exist_ok=True)
    display_locations = {root: root.location.copy() for root in roots}
    bpy.ops.object.select_all(action="DESELECT")
    for root in roots:
        root.location = (0, 0, 0)
        root.select_set(True)
        for child in root.children_recursive:
            child.select_set(True)
    bpy.context.view_layer.update()
    bpy.ops.export_scene.gltf(
        filepath=str(PROP_PATH),
        export_format="GLB",
        use_selection=True,
        export_materials="EXPORT",
        export_vertex_color="ACTIVE",
        export_cameras=False,
        export_lights=False,
        export_extras=True,
        export_texcoords=False,
    )
    for root, location in display_locations.items():
        root.location = location
    bpy.context.view_layer.update()


def frame_source_scene():
    bpy.ops.object.light_add(type="AREA", location=(2, -9, 14))
    key = bpy.context.object
    key.name = "Studio Key"
    key.data.energy = 1800
    key.data.shape = "DISK"
    key.data.size = 8
    key.rotation_euler = (math.radians(28), 0, math.radians(18))
    bpy.ops.object.light_add(type="AREA", location=(-13, 3, 8))
    fill = bpy.context.object
    fill.name = "Studio Fill"
    fill.data.energy = 900
    fill.data.color = (0.26, 0.52, 1.0)
    fill.data.size = 7
    bpy.ops.object.camera_add(location=(22, -31, 17))
    camera = bpy.context.object
    camera.name = "Asset Overview Camera"
    camera.data.lens = 52
    target = Vector((0, 0, 1.5))
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = camera
    world = bpy.context.scene.world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.012, 0.025, 0.055, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.38


def main():
    complete_specs()
    reset()
    mats = {
        "paint": material("Vehicle Paint", (1.0, 0.62, 0.015), 0.28, 0.34),
        "glass": material("Vehicle Glass", (0.025, 0.075, 0.12), 0.5, 0.12),
        "trim": material("Vehicle Trim", (0.018, 0.024, 0.032), 0.3, 0.5),
        "tyre": material("Vehicle Tyre", (0.008, 0.01, 0.014), 0, 0.92),
        "bright": material("Brushed aluminium", (.73,.76,.81), .55, .26),
        "rim": material("Vehicle Rim", (0.45, 0.5, 0.58), 0.8, 0.24),
        "topper": material("Taxi Roof Sign", (1.0, 0.42, 0.015), 0.08, 0.38, (1.0, 0.2, 0.01)),
        "head": material("Vehicle Headlight", (1.0, 0.86, 0.58), 0, 0.22, (1.0, 0.65, 0.2)),
        "tail": material("Vehicle Taillight", (0.5, 0.02, 0.015), 0, 0.25, (1.0, 0.03, 0.01)),
        "hydrant": material("Hydrant Red", (0.72, 0.025, 0.018), 0.15, 0.48),
        "wood": material("Bench Wood", (0.36, 0.14, 0.04), 0, 0.82),
        "metal": material("Street Metal", (0.08, 0.1, 0.13), 0.72, 0.3),
        "glow": material("Street Glow", (1.0, 0.78, 0.42), 0, 0.2, (1.0, 0.45, 0.1)),
        "bin": material("Bin Green", (0.08, 0.16, 0.11), 0.05, 0.9),
        "trunk": material("Palm Trunk", (0.34, 0.16, 0.06), 0, 0.95),
        "leaf": material("Palm Leaf", (0.03, 0.42, 0.14), 0, 0.82),
    }
    display_positions = [-12.0, -6.0, 0.0, 6.0, 12.0]
    vehicles = {}
    for (kind, display_x) in zip(VEHICLES, display_positions):
        vehicles[kind] = build_vehicle(kind, VEHICLES[kind], mats, display_x)
    prop_roots = build_props(mats)
    for root in prop_roots:
        root.location.y = 8.5
    frame_source_scene()

    for kind, (parent, _) in vehicles.items():
        export_parent(parent, VEHICLE_DIR / f"{kind}.glb")
    export_props(prop_roots)

    # Fleet trim is a deliberately coarse instancing LOD stored in each GLB. Showing it on top
    # of the full car creates a second set of boxy window bars in the editable overview. Topper
    # geometry stays available in every export for a stable node contract, but only taxis show it.
    for _, objects in vehicles.values():
        for obj in objects:
            if obj.name.endswith(("_fleet_trim", "_hubs")) or (
                obj.name.endswith("_topper") and not obj.name.startswith("taxi_")
            ):
                obj.hide_viewport = True
                obj.hide_render = True

    SOURCE_PATH.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE_PATH))
    print(f"Saved source: {SOURCE_PATH}")
    print(f"Exported vehicles: {VEHICLE_DIR}")
    print(f"Exported props: {PROP_PATH}")


main()
