// 3DS exports split one physical surface across multiple meshes, sometimes with
// opposite winding. Repair topology before lighting/shadow normals are computed.
export function orientTaylorSurfaces(root) {
  const vertices = [], vertexKeys = new Map(), triangles = [], edges = new Map(), meshes = [];
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    const positions = mesh.geometry.attributes.position, index = mesh.geometry.index, ids = [];
    for (let i = 0; i < positions.count; i++) {
      const position = [positions.getX(i), positions.getY(i), positions.getZ(i)];
      const key = position.map(value => Math.round(value * 100000)).join(',');
      if (!vertexKeys.has(key)) { vertexKeys.set(key, vertices.length); vertices.push(position); }
      ids.push(vertexKeys.get(key));
    }
    meshes.push({ mesh, ids });
    for (let offset = 0; offset < index.count; offset += 3) {
      const idsForFace = [ids[index.getX(offset)], ids[index.getX(offset + 1)], ids[index.getX(offset + 2)]];
      const faceId = triangles.length;
      triangles.push({ ids: idsForFace, mesh, offset });
      for (let k = 0; k < 3; k++) {
        const a = idsForFace[k], b = idsForFace[(k + 1) % 3], key = `${Math.min(a,b)}:${Math.max(a,b)}`;
        if (!edges.has(key)) edges.set(key, []);
        edges.get(key).push({ faceId, direction: a < b ? 1 : -1 });
      }
    }
  });
  const neighbours = triangles.map(() => []);
  for (const pair of edges.values()) {
    if (pair.length !== 2) continue;
    const [a, b] = pair, reverse = a.direction === b.direction;
    neighbours[a.faceId].push([b.faceId, reverse]);
    neighbours[b.faceId].push([a.faceId, reverse]);
  }
  const signs = new Int8Array(triangles.length), components = [];
  let repairedFaces = 0;
  for (let start = 0; start < triangles.length; start++) {
    if (signs[start]) continue;
    signs[start] = 1;
    const faces = [start], min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
    for (let i = 0; i < faces.length; i++) {
      const faceId = faces[i];
      for (const id of triangles[faceId].ids) for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], vertices[id][k]); max[k] = Math.max(max[k], vertices[id][k]);
      }
      for (const [next, reverse] of neighbours[faceId]) {
        if (signs[next]) continue;
        signs[next] = signs[faceId] * (reverse ? -1 : 1); faces.push(next);
      }
    }
    // Use a local origin: translated/open export fragments must not get their
    // orientation from their distance to the model's global origin.
    const center = min.map((value,k) => (value + max[k]) / 2);
    let volume = 0;
    for (const faceId of faces) {
      const [a,b,c] = triangles[faceId].ids.map(id => vertices[id].map((v,k) => v-center[k]));
      volume += signs[faceId] * (a[0]*(b[1]*c[2]-b[2]*c[1]) + a[1]*(b[2]*c[0]-b[0]*c[2]) + a[2]*(b[0]*c[1]-b[1]*c[0])) / 6;
    }
    const outward = volume < -1e-12 ? -1 : 1;
    for (const faceId of faces) {
      signs[faceId] *= outward;
      if (signs[faceId] >= 0) continue;
      const { mesh, offset } = triangles[faceId], index = mesh.geometry.index;
      const second = index.getX(offset + 1);
      index.setX(offset + 1, index.getX(offset + 2)); index.setX(offset + 2, second);
      [triangles[faceId].ids[1],triangles[faceId].ids[2]] = [triangles[faceId].ids[2],triangles[faceId].ids[1]];
      repairedFaces++;
    }
    components.push({ faces: faces.length, volume: Math.abs(volume) });
  }
  // Average area-weighted normals across export-fragment boundaries as well as
  // within each mesh; all modules now respond to the same light consistently.
  const normals = vertices.map(() => [0,0,0]);
  for (const face of triangles) {
    const [a,b,c] = face.ids.map(id => vertices[id]);
    const u = b.map((v,k) => v-a[k]), v = c.map((value,k) => value-a[k]);
    const normal = [u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
    for (const id of face.ids) for (let k = 0; k < 3; k++) normals[id][k] += normal[k];
  }
  for (const normal of normals) {
    const length = Math.hypot(...normal) || 1;
    for (let k = 0; k < 3; k++) normal[k] /= length;
  }
  for (const { mesh, ids } of meshes) {
    const normal = mesh.geometry.attributes.normal;
    ids.forEach((id,i) => normal.setXYZ(i,...normals[id]));
    normal.needsUpdate = true; mesh.geometry.index.needsUpdate = true;
  }
  return { repairedFaces, components: components.length };
}
