"""Clean the full-detail donor and filter tangent projections for delivery."""
import sys

import numpy as np


def clean_donor(source, output):
    import trimesh
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    raw = trimesh.load(source, force="mesh", process=False)
    grid = np.rint((np.asarray(raw.vertices) + 1) * 1_000_000).astype(np.int64)
    assert grid.min() >= 0 and grid.max() < (1 << 21)
    keys = (grid[:, 0] << 42) | (grid[:, 1] << 21) | grid[:, 2]
    _, unique, remap = np.unique(keys, return_index=True, return_inverse=True)
    vertices = raw.vertices[unique]
    faces = remap[raw.faces].astype(np.int32)
    original_count = len(faces)
    del raw, grid, keys, remap, unique
    valid = (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 2] != faces[:, 0])
    faces = faces[valid]
    # Marching cubes can leave small disconnected shells that cast unwanted rays.
    graph = coo_matrix((np.ones(len(faces) * 2, dtype=np.bool_),
                        (faces[:, :2].ravel(), faces[:, 1:].ravel())),
                       shape=(len(vertices), len(vertices))).tocsr()
    _, labels = connected_components(graph, directed=False)
    groups = labels[faces[:, 0]]
    kept = faces[groups == np.bincount(groups).argmax()]
    unique, remap = np.unique(kept, return_inverse=True)
    mesh = trimesh.Trimesh(vertices=vertices[unique], faces=remap.reshape(-1, 3), process=False)
    mesh.update_faces(mesh.unique_faces())
    mesh.export(output, include_normals=False)
    print(f"Cleaned {original_count:,} donor triangles to {len(mesh.faces):,}", flush=True)


def filter_normals(source, output):
    from PIL import Image

    with Image.open(source) as image:
        normals = np.asarray(image.convert("RGB"), dtype=np.float32) / 127.5 - 1
    # Grazing hits and reversed projections fade to a flat tangent normal.
    weight = np.clip((normals[..., 2] - .16) / (.68 - .16), 0, 1)
    weight = weight * weight * (3 - 2 * weight)
    xy = normals[..., :2]
    xy *= weight[..., None]
    xy[np.abs(xy) < .0041] = 0
    normals[..., 2] = np.sqrt(np.maximum(0, 1 - (xy * xy).sum(axis=-1)))
    # Average the 2x2 vectors and renormalize before encoding the 1K atlas.
    normals = normals.reshape(1024, 2, 1024, 2, 3).mean(axis=(1, 3))
    normals /= np.linalg.norm(normals, axis=-1, keepdims=True)
    assert np.isfinite(normals).all() and np.any(np.abs(normals[..., :2]) > .02)
    pixels = np.rint((normals + 1) * 127.5).clip(0, 255).astype(np.uint8)
    Image.fromarray(pixels, "RGB").save(output, optimize=True)


if __name__ == "__main__":
    mode, source, output = sys.argv[1:]
    {"clean": clean_donor, "filter": filter_normals}[mode](source, output)
