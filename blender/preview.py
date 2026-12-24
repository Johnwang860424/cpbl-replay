import bpy, sys, math
from mathutils import Vector
out, *jobs = sys.argv[sys.argv.index("--")+1:]
sc=bpy.context.scene; arm=bpy.data.objects["Player"]
sc.render.engine="BLENDER_EEVEE"; sc.render.resolution_x=420; sc.render.resolution_y=520
try: sc.eevee.taa_render_samples=16
except Exception: pass
w=bpy.data.worlds.new("w"); sc.world=w; w.use_nodes=True; w.node_tree.nodes["Background"].inputs[0].default_value=(.45,.5,.55,1)
sun=bpy.data.objects.new("s",bpy.data.lights.new("s","SUN")); sun.data.energy=3; sun.rotation_euler=(.7,.2,-.6); sc.collection.objects.link(sun)
cam=bpy.data.objects.new("c",bpy.data.cameras.new("c")); sc.collection.objects.link(cam); sc.camera=cam; cam.data.lens=50
bpy.data.materials["pantsLeg"].node_tree.nodes["Principled BSDF"].inputs[0].default_value=(.85,.85,.85,1)
bpy.data.materials["pants"].node_tree.nodes["Principled BSDF"].inputs[0].default_value=(.85,.85,.85,1)
bpy.data.materials["jersey"].node_tree.nodes["Principled BSDF"].inputs[0].default_value=(.9,.65,.05,1)
base={"Body","Eyelashes","Shoes","Socks","Pants","PantsLegs","Jersey","Undershirt"}
kit={"bat":{"Helmet","BatMesh"},"pitch":{"Cap","Glove"},"catch":{"CatcherMask","ChestGuard","ShinGuards","Mitt"}}
for j in jobs:
    clip,fr,k,az,dist=j.split(":"); fr=int(fr); az=math.radians(float(az)); dist=float(dist)
    a=bpy.data.actions[clip]; arm.animation_data.action=a; arm.animation_data.action_slot=a.slots[0]
    sc.frame_set(fr)
    for o in bpy.data.objects:
        if o.type=="MESH": o.hide_render = o.name not in base|kit[k]
    hip=arm.matrix_world@arm.pose.bones[0].head
    t=Vector((hip.x,hip.y,1.0 if dist>2 else 1.65)); cam.location=t+Vector((math.sin(az)*dist,-math.cos(az)*dist,.25))
    cam.rotation_euler=(t-cam.location).to_track_quat("-Z","Y").to_euler()
    sc.render.filepath=f"{out}/pv_{clip}_{fr}_{int(math.degrees(az))}.png"; bpy.ops.render.render(write_still=True)
