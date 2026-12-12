"""Original delivery and stunt kit; Blender -b --python assets/blender/build-delivery-kit.py.
Meters, ground pivot, front is Blender -Y / game +Z. One vertex-color material.
Explicit simple solid proxies are exported alongside the models for client/server collision.
"""
from pathlib import Path
import json, math
import bpy
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'public/models/delivery'; OUT.mkdir(parents=True,exist_ok=True)
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
C={'cream':(.93,.82,.59,1),'dark':(.025,.065,.10,1),'mint':(.08,.7,.61,1),'coral':(.92,.12,.17,1),'gold':(1,.57,.025,1),'glass':(.10,.38,.45,1),'white':(.96,.97,.85,1)}
mat=bpy.data.materials.new('delivery_vertex_palette'); mat.use_nodes=True
bsdf=mat.node_tree.nodes.get('Principled BSDF'); bsdf.inputs['Roughness'].default_value=.78
color=mat.node_tree.nodes.new('ShaderNodeVertexColor');color.layer_name='Color'
mat.node_tree.links.new(color.outputs['Color'],bsdf.inputs['Base Color'])
parts=[]; proxies={}; lineup=0

def finish(o,name,tint):
    o.name=name
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    a=o.data.color_attributes.new(name='Color',type='BYTE_COLOR',domain='CORNER')
    for v in a.data:v.color=C[tint]
    o.data.materials.append(mat);parts.append(o);return o

def box(name,loc,size,tint):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc);o=bpy.context.object;o.scale=size
    return finish(o,name,tint)

def ellipsoid(name,loc,size,tint):
    # The rooftop silhouettes need more facets than small toppings and eyes.
    sides=12 if max(size)>1 else 8
    bpy.ops.mesh.primitive_uv_sphere_add(segments=sides,ring_count=sides//2,location=loc)
    o=bpy.context.object;o.scale=size;return finish(o,name,tint)

def prism(name,points,depth,y,tint):
    # Clockwise contours keep the front and back outward on mirrored signs.
    if sum(x*z2-x2*z for (x,z),(x2,z2) in zip(points,points[1:]+points[:1]))>0:
        points=points[::-1]
    verts=[(x,y+d,z) for d in [-depth/2,depth/2] for x,z in points];n=len(points)
    faces=[tuple(range(n-1,-1,-1)),tuple(range(n,2*n))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    mesh=bpy.data.meshes.new(name);mesh.from_pydata(verts,[],faces);mesh.update()
    o=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active=o;o.select_set(True);return finish(o,name,tint)

def proxy(cx,cy,cz,w,d,h):
    return dict(minX=cx-w/2,maxX=cx+w/2,minZ=-cy-d/2,maxZ=-cy+d/2,base=cz-h/2,top=cz+h/2)

def export(name,solids):
    global parts,lineup
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:o.select_set(True)
    bpy.context.view_layer.objects.active=parts[0];bpy.ops.object.join();o=parts[0];o.name=name
    bpy.context.scene.cursor.location=(0,0,0);bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    bpy.ops.export_scene.gltf(filepath=str(OUT/(name+'.glb')),export_format='GLB',use_selection=True,export_yup=True)
    proxies[name]=solids;o.location.x=lineup;lineup+=25;parts=[]

def shop(accent):
    box('solid shop',(0,0,1.9),(8.5,6,3.8),'cream')
    box('roof fascia',(0,0,3.9),(8.5,6,.2),accent)
    box('cap rail',(0,0,3.77),(8.7,6.22,.15),'dark')
    box('transom',(0,-3.09,2.35),(7.5,.1,.09),'cream')
    for side in [-1,1]:
        box('counter',(side*2.36,-3.07,.9),(2.19,.05,.18),'dark')
        box('shop pier',(side*4.05,-3.05,1.87),(.31,.16,3.74),accent)
        for x in [1.64,2.45]:
            prism('reflected light',[(side*x,1.24),(side*(x+.47),2.18),
                  (side*(x+.7),2.18),(side*(x+.23),1.24)],.015,-3.06,'mint')
    box('window',(0,-3.025,1.65),(7.4,.05,2.3),'glass')
    for x in [-3.75,-1.2,1.2,3.75]:box('window mullion',(x,-3.07,1.6),(.12,.08,2.6),accent)
    box('door',(0,-3.08,1.2),(1.65,.08,2.4),'dark')
    box('door glass',(0,-3.13,1.55),(1.35,.03,1.4),'glass')
    box('handle',(.55,-3.17,1),(.07,.06,.4),'gold')
    box('signboard',(0,-2.9,4.5),(7.5,.3,1),'dark')
    box('sill',(0,-3.08,.49),(7.65,.2,.12),accent)
    for side in [-1,1]:
        box('side window',(side*4.26,0,1.78),(.06,4.7,1.9),'glass')
        box('side ledge',(side*4.3,0,.84),(.14,4.85,.15),accent)
        for y in [-1.2,0,1.2]:
            box('side mullion',(side*4.31,y,1.78),(.07,.11,1.9),'cream')
        box('sign cap',(side*3.62,-3.07,4.5),(.23,.1,.8),accent)
        box('sign light',(side*3.62,-3.15,4.5),(.12,.07,.52),'gold')
    for i in range(11):
        tint = accent if i%2==0 else 'white'
        x=(i-5)*.74
        canopy=box('striped awning',(x,-3.36,3.24),(.74,.95,.13),tint)
        canopy.rotation_euler.x=.32
        box('valance',(x,-3.8,2.97),(.74,.085,.27),tint)
    return [proxy(0,0,2,8.5,6,4),proxy(0,-2.9,4.5,7.5,.3,1)]

solids=shop('mint')
for x in [-3.1,3.1]:
    box('lantern top',(x,-3.53,2.74),(.45,.42,.28),'dark')
    ellipsoid('lantern',(x,-3.53,2.32),(.31,.27,.39),'coral')
    box('tassel',(x,-3.53,1.87),(.12,.12,.23),'gold')
box('fish pedestal',(0,0,4.3),(2,1.2,.6),'dark')
ellipsoid('giant fish',(.2,0,5.65),(2.5,.6,1.05),'mint')
prism('fish tail',[(-3.4,4.7),(-1.8,5.65),(-3.4,6.65)],.5,0,'coral')
prism('dorsal fin',[(-.8,6.2),(.4,7.1),(1.1,6.2)],.35,0,'gold')
for y in [-.58,.58]:
    prism('fin',[(-.8,5.9),(.4,5.6),(-.6,5.1)],.11,y,'coral')
    ellipsoid('eye',(1.65,y,5.85),(.24,.08,.24),'white')
    ellipsoid('pupil',(1.7,y*1.13,5.85),(.11,.04,.12),'dark')
solids += [proxy(-.45,0,5.8,6,.9,2.6)]
export('sushi',solids)

solids=shop('coral')
box('pizza pedestal',(0,0,4.35),(1.6,1,.7),'dark')
prism('pizza crust',[(-2.8,7.3),(2.8,7.3),(0,4.35)],.65,0,'cream')
prism('pizza cheese',[(-2.3,6.93),(2.3,6.93),(0,4.65)],.69,0,'gold')
ellipsoid('rolled crust',(0,0,7.15),(2.72,.42,.22),'cream')
for x in [-.68,.45]:
    ellipsoid('basil',(x,-.37,6.16),(.18,.04,.09),'mint')
for x,z in [(-1.25,6.55),(1.1,6.5),(0,5.55)]:
    for y in [-.36,.36]:ellipsoid('pepperoni',(x,y,z),(.34,.045,.34),'coral')
for x in [-3.4,-2.55,-1.7,-.85,0,.85,1.7,2.55,3.4]:
    box('checker trim',(x,-3.065,.32),(.42,.04,.32),'coral')
solids += [proxy(0,0,5.8,5.6,.7,3)]
export('pizza',solids)

solids=shop('gold')
box('roller door',(0,-3.12,1.6),(5.8,.1,2.65),'dark')
for z in [.5,.85,1.2,1.55,1.9,2.25,2.6]:box('roller slat',(0,-3.185,z),(5.65,.04,.05),'glass')
for x in [-3.3,3.3]:
    box('dock bumper',(x,-3.1,.8),(.35,.15,1.5),'gold')
# A fluted bamboo steamer and a pleated dumpling, within the original roof sign.
for z,r,h,tint in [(4.5,1.23,.94,'gold'),(4.14,1.29,.12,'coral'),(4.92,1.3,.15,'coral')]:
    bpy.ops.mesh.primitive_cylinder_add(vertices=12,radius=r,depth=h,location=(0,0,z))
    bpy.context.object.scale.x=1.26
    finish(bpy.context.object,'steamer',tint)
ellipsoid('dumpling',(0,0,5.35),(1.47,1.12,.71),'white')
for i in range(-3,4):
    pleat=ellipsoid('pleat',(i*.306,0,6.025-.037*i*i),(.23,.23,.18),'cream')
    pleat.rotation_euler.y=i*.23
for x in [-.46,.46]:
    ellipsoid('eye',(x,-1.06,5.41),(.09,.045,.13),'dark')
    ellipsoid('cheek',(x*1.52,-.99,5.26),(.13,.044,.07),'coral')
for side in [-1,1]:
    for z in [.45,1,1.45]:
        box('bumper band',(side*3.3,-3.19,z),(.36,.05,.18),'dark')
solids += [proxy(0,0,5.1,3.3,2.6,2.24)]
export('depot',solids)

solids=[]
for x in [-10,10]:
    box('pylon',(x,0,7.5),(2,2,15),'dark')
    for z in [.55,14.5]:
        box('end collar',(x,0,z),(2,2.45,.7),'gold')
    for face in [-1,1]:
        box('pylon inset',(x,face*1.025,8),(1.3,.05,12),'mint')
        for z in [2,5,8,11]:prism('climb chevron',[(x-.7,z),(x,z+.65),(x+.7,z),(x,z+.27)],.1,face*1.1,'gold')
    solids += [proxy(x,0,7.5,2,2,15)]
box('header',(0,0,16),(22,2,2),'dark')
for face in [-1,1]:
    box('header stripe',(0,face*1.03,16.6),(21,.08,.28),'mint')
    for x in [-8,-6,6,8]:
        prism('header arrow',[(x+dx*(-1 if x>0 else 1),z) for dx,z in [(-.6,15.5),(0,16),(-.6,16.5),(.05,16.5),(.65,16),(.05,15.5)]],.1,face*1.1,'gold')
    box('center panel',(0,face*1.08,16),(7,.08,.85),'coral')
    for i in range(16):
        box('finish check',((i-7.5)*.42,face*1.14,15.79+.42*(i%2)),(.42,.05,.42),'white')
solids += [proxy(0,0,16,22,2,2)]
export('jump-gate',solids)

# Flat runway paint: no curb, raised platform, or invisible collision.
for x in [-4.8,4.8]:box('landing edge',(x,0,.07),(.3,9,.02),'mint')
for y in [-4,-2,0,2,4]:
    for side in [-1,1]:
        box('threshold',(side*3.35,y,.07),(1.45,.35,.02),'gold')
        stripe=box('aiming chevron',(side*1.07,y,.07),(2.43,.43,.02),'white')
        stripe.rotation_euler.z=side*(.46 if y<0 else -.46)
export('landing-target',[])
(ROOT/'src/shared/delivery-colliders.ts').write_text('// Generated by assets/blender/build-delivery-kit.py. Game Y-up meters.\nexport const deliveryColliders = '+json.dumps(proxies,indent=2)+';\n')
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'assets/blender/delivery-kit.blend'))
