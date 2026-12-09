"""Project close-up surface detail onto the exact delivered Hunyuan UVs."""
import json
import sys
from pathlib import Path

import bpy
from mathutils import Matrix
import numpy as np

donor, target, fit_file, output = sys.argv[sys.argv.index("--") + 1:]
fit = json.loads(Path(fit_file).read_text(encoding="utf-8"))
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=target)
body = bpy.data.objects["Direct3D Bake Body"]
assert len(body.data.uv_layers) == len(body.data.materials) == 1
original = set(bpy.context.scene.objects)
bpy.ops.import_scene.gltf(filepath=donor)
source, = [obj for obj in bpy.context.scene.objects
           if obj.type == "MESH" and obj not in original]
x, y, z = fit["center"]
source.matrix_world = (
    Matrix.Translation((x, -z, y))
    @ Matrix.Scale(fit["donorScale"], 4)
    @ source.matrix_world
)
source.data.polygons.foreach_set("use_smooth", np.ones(len(source.data.polygons), dtype=np.bool_))
bpy.context.view_layer.update()

image = bpy.data.images.new("Direct3D tangent normals", alpha=False, width=2048, height=2048)
image.colorspace_settings.name = "Non-Color"
image.generated_color = (0.5, 0.5, 1.0, 1.0)
nodes = body.data.materials[0].node_tree.nodes
node = nodes.new("ShaderNodeTexImage")
node.image = image
nodes.active = node

bpy.ops.object.select_all(action="DESELECT")
source.select_set(True)
body.select_set(True)
bpy.context.view_layer.objects.active = body
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 1
scene.render.threads_mode = "FIXED"
scene.render.threads = 8
bake = scene.render.bake
bake.use_selected_to_active = True
bake.normal_space = "TANGENT"
bake.margin_type = "EXTEND"
bake.margin = 8
# Scale the short projection rays for small and oversized based miniatures.
bake.cage_extrusion = .004 * fit["fitScale"] / .8
bake.max_ray_distance = .0086 * fit["fitScale"] / .8
print(f"Baking 2048px from {len(source.data.polygons):,} triangles", flush=True)
bpy.ops.object.bake(type="NORMAL")
image.filepath_raw = output
image.file_format = "PNG"
image.save()
