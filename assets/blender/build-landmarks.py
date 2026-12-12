"""Original low-poly coastal landmarks. Run with Blender --background --python this_file.
Uses a separate scene, saves editable source, and merges meshes by material for cheap GLBs.
Blender Z-up is converted to the game's Y-up by the glTF exporter.
"""
from pathlib import Path
import math
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/models/landmarks'
OUT.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

def material(name, color, glow=0):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = .65
    bsdf.inputs['Emission Color'].default_value = (*color, 1)
    bsdf.inputs['Emission Strength'].default_value = glow
    return m

cream = material('warm ivory', (.94, .84, .63))
coral = material('sunset coral', (.95, .17, .25))
teal = material('lagoon turquoise', (.025, .55, .58))
navy = material('midnight steel', (.045, .095, .16))
gold = material('marigold', (1, .56, .045))
glass = material('luminous mint', (.18, .9, .81), .65)
parts = []

def finish(obj, name, mat):
    obj.name = name
    obj.data.materials.append(mat)
    parts.append(obj)
    return obj

def box(name, loc, size, mat):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, name, mat)

def cylinder(name, loc, r, depth, mat, r2=None, sides=16):
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=r, radius2=r if r2 is None else r2, depth=depth, location=loc)
    return finish(bpy.context.object, name, mat)

def beam(name, a, b, r, mat):
    a,b=Vector(a),Vector(b)
    o=cylinder(name,(a+b)/2,r,(b-a).length,mat,sides=8)
    o.rotation_euler=(b-a).to_track_quat('Z','Y').to_euler()
    return o

def torus(name, loc, radius, tube, mat, vertical=False):
    bpy.ops.mesh.primitive_torus_add(major_radius=radius, minor_radius=tube, major_segments=48, minor_segments=6, location=loc, rotation=(math.pi/2 if vertical else 0,0,0))
    return finish(bpy.context.object,name,mat)

def export(name):
    global parts
    merged=[]
    groups = [[o for o in parts if o.data.materials[0] == mat] for mat in {o.data.materials[0] for o in parts}]
    for same in groups:
        mat = same[0].data.materials[0]
        bpy.ops.object.select_all(action='DESELECT')
        for o in same: o.select_set(True)
        bpy.context.view_layer.objects.active=same[0]
        bpy.ops.object.join()
        same[0].name=name+'_'+mat.name
        merged.append(same[0])
    bpy.ops.object.select_all(action='DESELECT')
    for o in merged: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(OUT/(name+'.glb')),export_format='GLB',use_selection=True,export_yup=True)
    # Offset only in the source scene for a readable asset lineup.
    for o in merged: o.location.x += export.offset
    export.offset += 85
    parts=[]
export.offset=0

# Ferris wheel: open spokes, A-frame supports, upright colourful gondolas.
cylinder('round plinth',(0,0,.45),12,.9,navy)
cylinder('boarding platform',(0,0,1.07),11.8,.35,teal)
for side in [-1,1]:
    for i in range(4):
        box('boarding steps',(0,side*(9.3+i*.55),1.09-i*.29),(5.5,.61,.32),cream)
    for x in [-3.25,3.25]:
        box('ticket kiosk',(x,side*7.4,2.29),(2.4,2.25,2.1),coral)
        box('ticket window',(x,side*7.4,3.7),(2.18,2,1.25),navy)
        box('kiosk roof',(x,side*7.4,4.44),(2.85,2.65,.4),gold)
        for i in [-1,0,1]:
            box('kiosk stripe',(x+i*.75,side*8.55,2.26),(.38,.09,2),cream)
    box('marquee',(0,side*7.4,4.77),(9.1,.92,.85),navy)
    for x in range(-4,5):
        beam('bulb',(x,side*7.84,4.77),(x,side*7.99,4.77),.23,glass if x%2 else gold)
for y in [-3,3]:
    for x in [-9,9]: beam('A-frame',(x,y,.9),(0,y,18),.55,cream)
    torus('wheel rim',(0,y,18),13,.35,coral,True)
    torus('inner light ring',(0,y,18),10.8,.15,glass,True)
    beam('hub',(0,y,18),(0,y*1.38,18),2,navy)
    beam('hub medallion',(0,y*1.38,18),(0,y*1.44,18),1.5,gold)
    for i in range(12):
        a=i*math.tau/12
        beam('rim crossbar',(10.8*math.cos(a),y,18+10.8*math.sin(a)),
             (13*math.cos(a+.26),y,18+13*math.sin(a+.26)),.14,cream)
        beam('spoke',(0,y,18),(13*math.cos(a),y,18+13*math.sin(a)),.13,gold)
beam('axle',(0,-4,18),(0,4,18),.8,teal)
for i in range(12):
    a=i*math.tau/12
    x,z=13*math.cos(a),18+13*math.sin(a)
    beam('pivot',(x,-3,z),(x,3,z),.16,cream)
    beam('gondola hanger',(x,0,z),(x,0,z-1.2),.12,navy)
    box('gondola',(x,0,z-2.15),(2.1,2.4,.9),[teal,coral,gold][i%3])
    box('panoramic glass',(x,0,z-1.35),(1.95,2.2,.78),navy)
    for side in [-1,1]:
        box('window bar',(x,side*1.11,z-1.35),(.1,.1,.8),cream)
    box('canopy',(x,0,z-.9),(2.4,2.7,.22),cream)
export('ferris')

# Art-deco lighthouse with balcony, lantern and striped tapered shaft.
cylinder('foundation',(0,0,.5),5,1,navy)
for i in range(6):
    cylinder('striped shaft',(0,0,1+i*4+2),3.7-i*.27,4,cream if i%2==0 else coral,3.43-i*.27)
cylinder('balcony',(0,0,25.2),4.2,.7,navy)
torus('gallery railing',(0,0,26.6),4,.085,gold)
for i in range(16):
    a=i*math.tau/16
    cylinder('baluster',(4*math.cos(a),4*math.sin(a),26.05),.075,1.1,cream,sides=6)
for i in range(6):
    a=i*math.pi/2
    r=3.57-i*.27
    for offset, width, height, mat in [(0,1.1,1.85,navy),(.09,.7,1.45,glass)]:
        window=box('watch window',((r+offset)*math.sin(a),-(r+offset)*math.cos(a),3+i*4),
                   (width,.22,height),mat)
        window.rotation_euler.z=a
# A sheltered entrance at the base, with a stepped Art Deco pediment.
for i in range(3):
    box('front step',(0,-4.61+i*.31,.93+i*.15),(2.55-i*.28,.36,.17),cream)
box('entry surround',(0,-3.6,2.5),(2,.42,3.2),navy)
box('entry',(0,-3.85,2.5),(1.48,.16,2.58),teal)
beam('porthole',(0,-3.92,3),(0,-4,3),.41,gold)
beam('window',(0,-4,3),(0,-4.05,3),.31,glass)
for i in range(3):
    box('pediment',(0,-3.83,4.13+i*.22),(2.57-i*.61,1.28-i*.27,.23),coral if i%2 else cream)
cylinder('gallery corbel',(0,0,24.35),2.17,1.32,navy,4.06)
cylinder('eave',(0,0,29.52),3.58,.27,navy)
cylinder('lantern',(0,0,27.5),2.3,4,glass)
for i in range(8):
    a=i*math.tau/8
    beam('lantern mullion',(2.4*math.cos(a),2.4*math.sin(a),25.5),(2.4*math.cos(a),2.4*math.sin(a),29.5),.14,cream)
cylinder('roof',(0,0,31),3.5,3,coral,0)
beam('finial',(0,0,32.5),(0,0,35),.13,gold)
export('lighthouse')

# Retro-futurist observation tower: stepped fins and a flying-saucer crown.
cylinder('podium',(0,0,.6),7,1.2,navy)
cylinder('foyer',(0,0,3.5),5.7,4.7,navy)
cylinder('foyer canopy',(0,0,5.75),6.65,.65,coral,6)
for i in range(16):
    a = i*math.tau/16
    pane=box('lobby glass',(5.62*math.sin(a),-5.62*math.cos(a),3.4),(1.81,.22,3.7),glass)
    pane.rotation_euler.z=a
cylinder('spire',(0,0,27),3.6,53,cream,2)
for i in range(4):
    a=i*math.tau/4
    beam('swept rib',(6*math.cos(a),6*math.sin(a),1),(2*math.cos(a),2*math.sin(a),48),.7,teal)
cylinder('saucer lower',(0,0,50),3,4,coral,11)
cylinder('observation glass',(0,0,53),9,2,glass)
for i in range(20):
    a=i*math.tau/20
    cylinder('panorama mullion',(8.96*math.cos(a),8.96*math.sin(a),53),.18,2,navy,sides=6)
cylinder('observation deck',(0,0,51.95),11.15,.35,navy)
for z,r in [(39,3.7),(42,4.4),(45,5.1)]:
    cylinder('stepped collar',(0,0,z),r,.9,coral,r+.5)
cylinder('saucer roof',(0,0,55),11,2,cream,3)
torus('crown light',(0,0,54.2),10,.28,gold)
cylinder('antenna',(0,0,63),.5,14,coral,.12)
for z,r in [(57,2.6),(59,1.8),(61,1.15),(69.5,.42)]:
    cylinder('beacon',(0,0,z),r,1,glass,r*.8)
export('rocket')

# Harbour crane with triangulated boom and suspended hook.
box('crane foundation',(0,0,.65),(12,12,1.3),navy)
for x in [-3,3]:
    for y in [-3,3]: beam('tower leg',(x,y,1),(x,y,29),.4,gold)
for z in range(3,28,5):
    for y in [-3,3]:
        beam('cross brace',(-3,y,z),(3,y,z+5),.17,cream)
        beam('cross brace',(3,y,z),(-3,y,z+5),.17,cream)
box('operator cabin',(0,-1,28),(6,5,4),teal)
box('operator window',(0,-3.55,28.5),(4.7,.12,1.8),glass)
box('cabin visor',(0,-1,30),(6.8,6,.32),navy)
for x in [-3,3]:
    box('side window',(x,-1,28.5),(.16,3.5,1.8),glass)
    for z in range(3,28,5):
        beam('end truss',(x,-3,z),(x,3,z+5),.18,gold)
for z in range(3,28,5):
    box('service deck',(0,0,z),(6.8,6.8,.25),navy)
for y in [-2,2]:
    beam('boom lower',(-12,y,31),(23,y,31),.35,gold)
    beam('boom upper',(-12,y,34),(23,y,34),.28,gold)
    for x in range(-12,23,5): beam('boom lattice',(x,y,31),(x+5,y,34),.15,cream)
# A kingpost carries the jib and the short counter-jib on tension stays.
cylinder('turntable',(0,0,30.53),3.2,.88,navy)
for y in [-2,2]:
    for x in [-3,3]:
        beam('kingpost',(x,y,34),(0,y,40),.28,gold)
    for x in [-11,11,22]:
        beam('jib stay',(x,y,34),(0,y,40),.105,navy)
    for x in [-10.95,-9,-7.05]:
        box('weight strap',(x,y*1.51,31),(.32,.11,4.15),gold)
beam('cap beam',(0,-2,40),(0,2,40),.4,coral)
for x in range(-12,24,5):
    beam('boom tie',(x,-2,31),(x,2,31),.2,navy)
box('trolley',(20,0,31),(2,4.6,.8),coral)
for x in [19.55,20.45]:
    beam('cable',(x,0,31),(x,0,20.5),.09,navy)
box('pulley block',(20,0,20.5),(1.35,1,1),coral)
torus('hook',(20,0,19.5),.7,.15,gold,True)
box('counterweight',(-10,0,31),(4,6,4),navy)
export('crane')

# Reusable wide portal: 15m clear opening, no barrier across the driving line.
for x in [-8.5,8.5]:
    box('portal foot',(x,0,.35),(1.8,2.6,.7),navy)
    box('portal upright',(x,0,4.4),(1,1.3,8.8),teal)
    box("shoulder",(x,0,7.65),(1.45,1.7,.45),gold)
    for side in [-1,1]:
        box('luminous inset',(x,.7*side,4.8),(.3,.12,6.3),glass)
        for z in [1.1,1.65,2.2]:
            bar=box('hazard slash',(x,.81*side,z),(.96,.1,.25),gold)
            bar.rotation_euler.y=math.copysign(.38,x)
box('portal header',(0,0,8.7),(18,1.4,1.7),coral)
box('cap rail',(0,0,9.6),(18.5,1.65,.26),navy)
for side in [-1,1]:
    for x in [-8.5,8.5]:
        box('marker',(x,.74*side,8.7),(1,.16,1),glass)
    for i in range(20):
        box('checker',(-6.65+.7*i,.72*side,8.35+(i%2)*.7),(.7,.09,.7),cream)
export('portal')
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'assets/blender/coastal-landmarks.blend'))
print('Exported 5 original coastal landmarks')
