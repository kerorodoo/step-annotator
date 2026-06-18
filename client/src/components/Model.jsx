import { forwardRef, useImperativeHandle, useEffect, useRef, useMemo, useState } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { BACKEND_URL } from '../constants';

function generatePastel() {
  const h = Math.random();
  const s = 0.35 + Math.random() * 0.25;
  const l = 0.70 + Math.random() * 0.15;
  return new THREE.Color().setHSL(h, s, l).toArray();
}

const Model = forwardRef(function Model({ url, selectedFaceIds, annotationColors, onLoaded }, ref) {
  const { scene } = useGLTF(`${BACKEND_URL}${url}`);
  const meshRef = useRef(null);
  const edgeRef = useRef(null);
  const [mergedData, setMergedData] = useState(null);
  const modelTransform = useRef({ position: [0, 0, 0], scale: 1 });
  const modelBboxRef = useRef(new THREE.Box3());
  const geometryBboxRef = useRef(new THREE.Box3());
  const baseColorsRef = useRef(new Map());

  const [facesMeta, setFacesMeta] = useState(null);
  useEffect(() => {
    if (!url) return;
    setFacesMeta(null);
    setMergedData(null);
    const facesUrl = `${BACKEND_URL}${url.replace('.glb', '_faces.json')}`;
    fetch(facesUrl)
      .then(r => r.json())
      .then(setFacesMeta)
      .catch(() => setFacesMeta([]));
  }, [url]);

  useEffect(() => {
    if (!scene || !facesMeta) return;

    const faceMeshes = [];
    scene.traverse(child => {
      if (child.isMesh) faceMeshes.push(child);
    });
    if (faceMeshes.length === 0) return;

    const box = new THREE.Box3().setFromObject(scene);
    let pos = [0, 0, 0];
    let scale = 1;
    let center = new THREE.Vector3();
    let size = new THREE.Vector3();
    if (!box.isEmpty() && isFinite(box.min.x)) {
      box.getCenter(center);
      box.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z);
      if (maxDim > 0 && isFinite(maxDim)) {
        scale = 5 / maxDim;
        pos = [-center.x * scale, -center.y * scale, -center.z * scale];
      }
    }
    modelTransform.current = { position: pos, scale, rotation: new THREE.Euler(-Math.PI / 2, 0, 0) };
    modelBboxRef.current = box;

    const faceBboxes = {};
    const allPositions = [];
    const allIndices = [];
    const allNormals = [];
    const allFaceIds = [];
    let vertexOffset = 0;
    const tmpVec = new THREE.Vector3();

    // Parse actual face IDs from mesh/node names to ensure exact compatibility with OCP/convert.py
    const actualFaceIds = faceMeshes.map((mesh, index) => {
      const meshName = mesh.name || (mesh.parent ? mesh.parent.name : '');
      const match = meshName.match(/face_(\d+)/);
      return match ? parseInt(match[1]) : index;
    });

    faceMeshes.forEach((mesh, index) => {
      const geo = mesh.geometry;
      const posAttr = geo.attributes.position;
      const idxAttr = geo.index;
      const normAttr = geo.attributes.normal;
      const faceId = actualFaceIds[index];
      const count = posAttr.count;

      const faceBox = new THREE.Box3();
      for (let j = 0; j < count; j++) {
        tmpVec.set(posAttr.getX(j), posAttr.getY(j), posAttr.getZ(j));
        allPositions.push(tmpVec.x, tmpVec.y, tmpVec.z);
        allFaceIds.push(faceId);
        faceBox.expandByPoint(tmpVec);
      }
      faceBboxes[faceId] = faceBox;

      if (normAttr) {
        for (let j = 0; j < count; j++) {
          tmpVec.set(normAttr.getX(j), normAttr.getY(j), normAttr.getZ(j));
          allNormals.push(tmpVec.x, tmpVec.y, tmpVec.z);
        }
      }

      if (idxAttr) {
        for (let j = 0; j < idxAttr.count; j++) {
          allIndices.push(idxAttr.getX(j) + vertexOffset);
        }
      } else {
        for (let j = 0; j < count; j += 3) {
          allIndices.push(vertexOffset + j, vertexOffset + j + 1, vertexOffset + j + 2);
        }
      }
      vertexOffset += count;
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(allPositions, 3));
    if (allNormals.length > 0) {
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(allNormals, 3));
    }
    geo.setIndex(allIndices);

    const vertexCount = allPositions.length / 3;
    const colors = new Float32Array(vertexCount * 3);
    const facePastels = new Map();
    for (let i = 0; i < vertexCount; i++) {
      const fid = allFaceIds[i];
      if (!facePastels.has(fid)) {
        facePastels.set(fid, generatePastel());
      }
      const c = facePastels.get(fid);
      colors[i * 3] = c[0]; colors[i * 3 + 1] = c[1]; colors[i * 3 + 2] = c[2];
    }
    baseColorsRef.current = facePastels;
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute('faceId', new THREE.Float32BufferAttribute(allFaceIds, 1));

    // Compute precision geometry bounding box for orthographic camera calculations
    geo.computeBoundingBox();
    geometryBboxRef.current = geo.boundingBox.clone();

    const allEdgePositions = [];
    const allEdgeFaceIds = [];
    for (let fi = 0; fi < faceMeshes.length; fi++) {
      const actualFid = actualFaceIds[fi];
      const edges = new THREE.EdgesGeometry(faceMeshes[fi].geometry, 1);
      const posAttr = edges.attributes.position;
      for (let j = 0; j < posAttr.count; j++) {
        allEdgePositions.push(posAttr.getX(j), posAttr.getY(j), posAttr.getZ(j));
        allEdgeFaceIds.push(actualFid);
      }
    }
    const edgeVertexCount = allEdgePositions.length / 3;
    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(allEdgePositions, 3));
    const edgeColors = new Float32Array(edgeVertexCount * 3);
    for (let i = 0; i < edgeVertexCount; i++) {
      edgeColors[i * 3] = 0; edgeColors[i * 3 + 1] = 0; edgeColors[i * 3 + 2] = 0;
    }
    edgeGeo.setAttribute('color', new THREE.Float32BufferAttribute(edgeColors, 3));
    edgeGeo.setAttribute('faceId', new THREE.Float32BufferAttribute(allEdgeFaceIds, 1));

    const faceVertices = {};
    faceMeshes.forEach((mesh, index) => {
      const faceId = actualFaceIds[index];
      const posAttr = mesh.geometry.attributes.position;
      const vertices = [];
      const step = Math.max(1, Math.floor(posAttr.count / 20));
      for (let i = 0; i < posAttr.count; i += step) {
        vertices.push(new THREE.Vector3(
          posAttr.getX(i),
          posAttr.getY(i),
          posAttr.getZ(i)
        ));
      }
      faceVertices[faceId] = vertices;
    });

    setMergedData({ geometry: geo, edgeGeometry: edgeGeo, faceBboxes, faceMeta: facesMeta, faceVertices });
  }, [scene, facesMeta, url]);

  useEffect(() => {
    if (!mergedData) return;

    const updateColors = (geo) => {
      const colorAttr = geo.attributes.color;
      const faceIdAttr = geo.attributes.faceId;
      const count = faceIdAttr.count;
      const colors = colorAttr.array;
      for (let i = 0; i < count; i++) {
        const fid = faceIdAttr.getX(i);
        if (selectedFaceIds && selectedFaceIds.has(fid)) {
          colors[i * 3] = 0; colors[i * 3 + 1] = 0.83; colors[i * 3 + 2] = 1;
        } else if (annotationColors && annotationColors.has(fid)) {
          const c = new THREE.Color(annotationColors.get(fid));
          colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
        } else {
          const base = baseColorsRef.current.get(fid);
          if (base) {
            colors[i * 3] = base[0]; colors[i * 3 + 1] = base[1]; colors[i * 3 + 2] = base[2];
          }
        }
      }
      colorAttr.needsUpdate = true;
    };

    updateColors(mergedData.geometry);

    if (edgeRef.current) {
      const edgeGeo = edgeRef.current.geometry;
      const edgeColorAttr = edgeGeo.attributes.color;
      const edgeFaceIdAttr = edgeGeo.attributes.faceId;
      const edgeColors = edgeColorAttr.array;
      for (let i = 0; i < edgeFaceIdAttr.count; i++) {
        const fid = edgeFaceIdAttr.getX(i);
        if (selectedFaceIds && selectedFaceIds.has(fid)) {
          edgeColors[i * 3] = 0; edgeColors[i * 3 + 1] = 0.83; edgeColors[i * 3 + 2] = 1;
        } else if (annotationColors && annotationColors.has(fid)) {
          const c = new THREE.Color(annotationColors.get(fid));
          edgeColors[i * 3] = c.r; edgeColors[i * 3 + 1] = c.g; edgeColors[i * 3 + 2] = c.b;
        } else {
          edgeColors[i * 3] = 0; edgeColors[i * 3 + 1] = 0; edgeColors[i * 3 + 2] = 0;
        }
      }
      edgeColorAttr.needsUpdate = true;
    }
  }, [mergedData, selectedFaceIds, annotationColors]);

  useEffect(() => {
    if (mergedData && onLoaded) {
      onLoaded();
    }
  }, [mergedData, onLoaded]);

  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const ndc = useMemo(() => new THREE.Vector2(), []);
  const corners = useMemo(() => [0,1,2,3,4,5,6,7].map(() => new THREE.Vector3()), []);

  useImperativeHandle(ref, () => ({
    // (1) stp_coord (STEP/CAD space) -> viewport_coord (R3F world space)
    transformStpToViewport(point) {
      const { position, scale } = modelTransform.current;
      const rotEuler = new THREE.Euler(-Math.PI / 2, 0, 0);
      const result = point.clone();
      // Apply scale first, then rotation, then translation (Three.js group transform sequence)
      result.applyEuler(rotEuler).multiplyScalar(scale);
      result.add(new THREE.Vector3(position[0], position[1], position[2]));
      return result;
    },
    // (2) viewport_coord (R3F world space) -> stp_coord (STEP/CAD space)
    transformViewportToStp(point) {
      const { position, scale } = modelTransform.current;
      const result = point.clone();
      result.sub(new THREE.Vector3(position[0], position[1], position[2]));
      result.multiplyScalar(1 / scale).applyEuler(new THREE.Euler(Math.PI / 2, 0, 0));
      return result;
    },
    getFaceIdAtScreenPos(x, y, canvas, camera) {
      if (!meshRef.current || !mergedData) return null;
      ndc.set((x / canvas.clientWidth) * 2 - 1, -(y / canvas.clientHeight) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObject(meshRef.current);
      if (hits.length > 0) {
        const triIdx = hits[0].faceIndex;
        const idxAttr = mergedData.geometry.index;
        const faceIdAttr = mergedData.geometry.attributes.faceId;
        const vIdx = idxAttr.getX(triIdx * 3);
        return faceIdAttr.getX(vIdx);
      }
      return null;
    },
    getFaceIdsInRect(x1, y1, x2, y2, canvas, camera) {
      if (!mergedData) return [];
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;

      const l = Math.min(x1, x2);
      const r = Math.max(x1, x2);
      const t = Math.min(y1, y2);
      const b = Math.max(y1, y2);

      const isWindowSelect = x1 < x2;
      const result = [];

      for (const [fidStr, bbox] of Object.entries(mergedData.faceBboxes)) {
        const min = bbox.min;
        const max = bbox.max;
        corners[0].set(min.x, min.y, min.z);
        corners[1].set(min.x, min.y, max.z);
        corners[2].set(min.x, max.y, min.z);
        corners[3].set(min.x, max.y, max.z);
        corners[4].set(max.x, min.y, min.z);
        corners[5].set(max.x, min.y, max.z);
        corners[6].set(max.x, max.y, min.z);
        corners[7].set(max.x, max.y, max.z);

        let anyInside = false;
        let allInside = true;
        for (let i = 0; i < 8; i++) {
          // Convert corner from stp_coord to viewport_coord
          const c = this.transformStpToViewport(corners[i]);
          c.project(camera);
          if (Math.abs(c.z) > 1) {
            allInside = false;
            continue;
          }
          const sx = (c.x * 0.5 + 0.5) * w;
          const sy = (-c.y * 0.5 + 0.5) * h;
          const inside = sx >= l && sx <= r && sy >= t && sy <= b;
          if (inside) anyInside = true;
          else allInside = false;
        }

        if (isWindowSelect ? allInside : anyInside) {
          // Rule 1: Verify that at least one ACTUAL face vertex projects inside the rectangle on screen.
          // This avoids including faces whose actual boundary edges/vertices lie far outside (outliers).
          const verts = mergedData.faceVertices[fidStr];
          let actualVertexInside = false;

          if (verts) {
            for (const v of verts) {
              const c = this.transformStpToViewport(v);
              c.project(camera);
              const sx = (c.x * 0.5 + 0.5) * w;
              const sy = (-c.y * 0.5 + 0.5) * h;
              if (sx >= l && sx <= r && sy >= t && sy <= b) {
                actualVertexInside = true;
                break;
              }
            }
          }

          if (actualVertexInside) {
            result.push(parseInt(fidStr));
          }
        }
      }

      // Rule 2: Ensure all selected faces are connected to each other within the selection area.
      if (result.length < 3) return result;

      const candidateSet = new Set(result);
      const adjacency = mergedData.adjacency || {};
      const visited = new Set();
      const components = [];

      for (const fid of result) {
        if (visited.has(fid)) continue;

        const component = [];
        const queue = [fid];
        visited.add(fid);

        while (queue.length > 0) {
          const curr = queue.shift();
          component.push(curr);

          const neighbors = adjacency[curr] || new Set();
          for (const neighbor of neighbors) {
            if (candidateSet.has(neighbor) && !visited.has(neighbor)) {
              visited.add(neighbor);
              queue.push(neighbor);
            }
          }
        }
        components.push(component);
      }

      // Sort components descending by size and select only the largest interconnected group
      components.sort((a, b) => b.length - a.length);
      return components[0] || [];
    },
    getFaceBboxes() {
      return mergedData?.faceBboxes || {};
    },
    getTransform() {
      return modelTransform.current;
    },
    getBoundingBox() {
      return modelBboxRef.current;
    },
    getGeometryBoundingBox() {
      return geometryBboxRef.current || modelBboxRef.current;
    },
    getCombinedBoundingBox(faceIds) {
      if (!mergedData || !mergedData.faceBboxes) return null;
      const combined = new THREE.Box3();
      let hasBox = false;
      for (const fid of faceIds) {
        const box = mergedData.faceBboxes[fid];
        if (box) {
          combined.expandByPoint(box.min);
          combined.expandByPoint(box.max);
          hasBox = true;
        }
      }
      return hasBox ? combined : null;
    },
    setCaptureMode(mode, lineColor) {
      if (!meshRef.current || !edgeRef.current) return;
      if (mode === 'contour') {
        // Hide solid mesh, show only clean contour lines
        meshRef.current.visible = false;
        edgeRef.current.visible = true;

        // Override edge color to solid lineColor
        edgeRef.current.material.vertexColors = false;
        edgeRef.current.material.color.set(lineColor || '#ffffff');
        edgeRef.current.material.needsUpdate = true;
      } else {
        // Restore default rendering
        meshRef.current.visible = true;
        edgeRef.current.visible = true;

        edgeRef.current.material.vertexColors = true;
        edgeRef.current.material.color.set('#ffffff'); // reset color multiplier
        edgeRef.current.material.needsUpdate = true;
      }
    },
  }), [mergedData, raycaster, ndc, corners]);

  if (!mergedData) return null;

  const { position, scale } = modelTransform.current;

  return (
    <group position={position} scale={scale} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh ref={meshRef} geometry={mergedData.geometry}>
        <meshStandardMaterial vertexColors roughness={0.4} metalness={0.1} />
      </mesh>
      {mergedData.edgeGeometry && (
        <lineSegments ref={edgeRef} geometry={mergedData.edgeGeometry}>
          <lineBasicMaterial vertexColors />
        </lineSegments>
      )}
    </group>
  );
});

export default Model;
