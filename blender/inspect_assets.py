import bpy, sys, glob, os
from mathutils import Vector
D, out = sys.argv[sys.argv.index("--")+1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=D+"/player.fbx")
for o in bpy.data.objects:
    print("OBJ", o.name, o.type, tuple(round(x,3) for x in o.dimensions), tuple(round(x,3) for x in o.scale), len(o.data.polygons) if o.type=="MESH" else len(o.data.bones), [m.name for m in o.data.materials] if o.type=="MESH" else "")
for i in bpy.data.images: print("IMG", i.name, tuple(i.size), bool(i.packed_file))
arm=[o for o in bpy.data.objects if o.type=="ARMATURE"][0]
print([b.name for b in arm.data.bones][:12])

from mathutils import Matrix
import bpy
sc=bpy.context.scene
for f in sorted(glob.glob(D+"/*.fbx")):
    if f.endswith("player.fbx"): continue
    before=set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=f)
    a=[o for o in bpy.data.objects if o not in before and o.type=="ARMATURE"][0]
    P=a.pose.bones[0].name.split(":")[0]+":"
    s,e=(int(x) for x in a.animation_data.action.frame_range)
    tr={k:[] for k in("Hips","RightHand","LeftHand","LeftFoot","RightFoot","Head")}
    for fr in range(s,e+1):
        sc.frame_set(fr)
        for k in tr: tr[k].append(a.matrix_world@a.pose.bones[P+k].head)
    v=lambda k:[(tr[k][i+1]-tr[k][i]).length*60 for i in range(e-s)]
    vr=v("RightHand");pk=max(range(len(vr)),key=lambda i:vr[i])
    fmt=lambda t:tuple(round(x,2) for x in t)
    print("ANIM",os.path.basename(f),P,(s,e),"scenefps",sc.render.fps,"RH peak frame",pk+s,"speed",round(vr[pk],1))
    n=7
    for i in sorted(set([int((e-s)*k/(n-1)) for k in range(n)]+[pk])):
        print("  ",i+s,"hip",fmt(tr["Hips"][i]),"R",fmt(tr["RightHand"][i]),"L",fmt(tr["LeftHand"][i]),"LF",fmt(tr["LeftFoot"][i]),"RF",fmt(tr["RightFoot"][i]))
    for o in set(bpy.data.objects)-before: bpy.data.objects.remove(o)
# still of the character parts
for o in list(bpy.data.objects):
    if o.type=="MESH" and o.name in("Ch38_Shirt","Ch38_Shorts"): 
        pass
sc.render.engine="BLENDER_WORKBENCH"; sc.display.shading.color_type="TEXTURE"
sc.render.resolution_x=700; sc.render.resolution_y=900
cam=bpy.data.objects.new("c",bpy.data.cameras.new("c")); sc.collection.objects.link(cam); sc.camera=cam
cam.data.type="ORTHO"; cam.data.ortho_scale=2.1
from math import pi
def shot(name,loc,rot):
    cam.location=loc; cam.rotation_euler=rot; sc.render.filepath=out+"/"+name; bpy.ops.render.render(write_still=True)
shot("p_front.png",(0,-5,0.95),(pi/2,0,0)); 
for n in("Ch38_Shirt","Ch38_Shorts","Ch38_Hair","Ch38_Socks"): bpy.data.objects[n].hide_render=True
shot("p_body.png",(0,-5,0.95),(pi/2,0,0))
