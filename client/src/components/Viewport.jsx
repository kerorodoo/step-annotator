import { Suspense, useRef, useState, useCallback, useEffect, useMemo, forwardRef, useImperativeHandle } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { PerspectiveCamera, GizmoHelper, GizmoViewcube } from '@react-three/drei';
import * as THREE from 'three';

import ErrorBoundary from './ErrorBoundary';
import SceneLights from './SceneLights';
import LoadingSpinner from './LoadingSpinner';
import Model from './Model';
import useCameraController from '../hooks/useCameraController';

function ViewportInner({ modelRef, onFaceSelect, onFaceToggle, toolMode, onControlsProxy, onViewportInnerApi, focusKey, focusedFaceIds, onDragStateChange }) {
  const { camera, gl, scene } = useThree();
  const set = useThree(s => s.set);
  const {
    rotate, pan, zoom, flipZ, focusOnPoint, controlsProxy,
  } = useCameraController();

  useEffect(() => {
    onControlsProxy(controlsProxy);
  }, [controlsProxy, onControlsProxy]);

  useEffect(() => {
    set({ controls: controlsProxy });
  }, [controlsProxy, set]);

  // Coordinate system projection helpers:
  // (1) viewport_coord (R3F world space) -> NDC space (normalized clip space [-1, 1])
  const transformViewportToNDC = useCallback((worldPoint, cam) => {
    const ndcPoint = worldPoint.clone();
    ndcPoint.project(cam);
    return ndcPoint;
  }, []);

  // (2) NDC space -> 2d_cad_coord / screen pixel coordinate space
  const transformNDCTo2DCAD = useCallback((ndcPoint, width, height) => {
    return {
      x: (ndcPoint.x * 0.5 + 0.5) * width,
      y: (-ndcPoint.y * 0.5 + 0.5) * height,
    };
  }, []);

  // Create a temporary Front-facing Orthographic Camera that dynamically fits the model's bounds
  const getOrthoCamera = useCallback(() => {
    const sceneModel = modelRef.current;
    if (!sceneModel) return null;

    const localBbox = sceneModel.getGeometryBoundingBox(); // in stp_coord
    if (!localBbox || localBbox.isEmpty()) return null;

    // Compute raw coordinates of the 8 corners of the model box in stp_coord
    const corners = [
      new THREE.Vector3(localBbox.min.x, localBbox.min.y, localBbox.min.z),
      new THREE.Vector3(localBbox.min.x, localBbox.min.y, localBbox.max.z),
      new THREE.Vector3(localBbox.min.x, localBbox.max.y, localBbox.min.z),
      new THREE.Vector3(localBbox.min.x, localBbox.max.y, localBbox.max.z),
      new THREE.Vector3(localBbox.max.x, localBbox.min.y, localBbox.min.z),
      new THREE.Vector3(localBbox.max.x, localBbox.min.y, localBbox.max.z),
      new THREE.Vector3(localBbox.max.x, localBbox.max.y, localBbox.min.z),
      new THREE.Vector3(localBbox.max.x, localBbox.max.y, localBbox.max.z),
    ];

    const worldBbox = new THREE.Box3();
    const worldCorners = [];
    for (const c of corners) {
      // Step 1: Transition from stp_coord to viewport_coord
      const worldC = sceneModel.transformStpToViewport(c);
      worldBbox.expandByPoint(worldC);
      worldCorners.push(worldC);
    }

    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    worldBbox.getCenter(center);
    worldBbox.getSize(size);

    const maxDim = Math.max(size.x, size.y, size.z, 0.01);

    // 1. Get backward view direction from perspective camera
    const viewDir = new THREE.Vector3();
    camera.getWorldDirection(viewDir).negate();

    const cameraDistance = maxDim * 4;
    const near = Math.min(maxDim * 0.1, 0.01);
    const far = Math.max(maxDim * 10, near * 2);

    // 2. Initialize camera with temporary dummy frustum limits
    const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, near, far);
    orthoCam.position.copy(center).add(viewDir.multiplyScalar(cameraDistance + near));
    orthoCam.up.copy(camera.up);
    orthoCam.lookAt(center); // Updates rotation natively as a camera!
    orthoCam.updateMatrixWorld(true);

    // 3. Extract the robust basis axes directly from orthoCam's world matrix (handles up-vector degeneracy perfectly)
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const dummyZ = new THREE.Vector3();
    orthoCam.matrixWorld.extractBasis(right, up, dummyZ);

    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;

    for (const wc of worldCorners) {
      const rel = wc.clone().sub(center);
      const px = rel.dot(right);
      const py = rel.dot(up);
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }

    // Determine symmetric tight bounding half-extents with 5% safety margin
    // Based on the projected dimensions of the complete model (regardless of sign)
    const modelWidth = maxX - minX;
    const modelHeight = maxY - minY;

    const halfW = (modelWidth * 0.5) * 1.05;
    const halfH = (modelHeight * 0.5) * 1.05;

    // 4. Update orthoCam with final precise bounds and recompute its projection
    orthoCam.left = -halfW;
    orthoCam.right = halfW;
    orthoCam.top = halfH;
    orthoCam.bottom = -halfH;
    orthoCam.updateProjectionMatrix();

    // Since position/quaternion didn't change, we just need to invert the world matrix for view matrix
    orthoCam.matrixWorldInverse.copy(orthoCam.matrixWorld).invert();

    return orthoCam;
  }, [modelRef, camera]);

  // Expose ViewportInner API (dimensions, image capture, annotation projection) to parent Viewport
  useEffect(() => {
    onViewportInnerApi({
      getDimensions() {
        return {
          width: gl.domElement.clientWidth,
          height: gl.domElement.clientHeight,
        };
      },
      captureImage(options, callback) {
        const sceneModel = modelRef.current;

        const originalClearColor = new THREE.Color();
        gl.getClearColor(originalClearColor);

        if (options.wireframe && sceneModel) {
          sceneModel.setCaptureMode('contour', options.lineColor || '#ffffff');
        }

        if (options.backgroundColor) {
          gl.setClearColor(options.backgroundColor);
        }

        const orthoCam = options.orthogonal ? getOrthoCamera() : null;
        const renderCam = orthoCam || camera;

        // Save original WebGL state to restore after capture
        const originalSize = new THREE.Vector2();
        gl.getSize(originalSize);

        const originalScissorTest = gl.getScissorTest();
        const originalViewport = new THREE.Vector4();
        const originalScissor = new THREE.Vector4();
        gl.getViewport(originalViewport);
        gl.getScissor(originalScissor);

        let targetWidth = originalSize.x;
        let targetHeight = originalSize.y;

        if (options.orthogonal && orthoCam) {
          // Fixed height of 4500, calculate width according to tight aspect ratio of orthographic camera
          targetHeight = 4500;
          const modelAspect = (orthoCam.right - orthoCam.left) / (orthoCam.top - orthoCam.bottom);
          targetWidth = Math.round(targetHeight * modelAspect);
        }

        // Apply high-resolution sizing overrides to WebGL context
        gl.setSize(targetWidth, targetHeight, false);
        gl.setViewport(0, 0, targetWidth, targetHeight);
        gl.setScissor(0, 0, targetWidth, targetHeight);
        gl.setScissorTest(false); // disable scissor to render full model

        if (orthoCam && sceneModel) {
          console.warn('=== 2D CAD EXPORT DIAGNOSTICS ===');
          console.warn('original size:', originalSize.x, 'x', originalSize.y);
          console.warn('target size:', targetWidth, 'x', targetHeight);
          console.warn('orthoCam frustum:', orthoCam.left, orthoCam.right, orthoCam.top, orthoCam.bottom);
          console.warn('orthoCam near/far:', orthoCam.near, orthoCam.far);
          console.warn('orthoCam position:', orthoCam.position.toArray());
          console.warn('orthoCam up:', orthoCam.up.toArray());
          const geoB = sceneModel.getGeometryBoundingBox();
          if (geoB) {
            console.warn('geometry local bbox min:', geoB.min.toArray(), 'max:', geoB.max.toArray());
          }
          const worldB = sceneModel.getBoundingBox();
          if (worldB) {
            console.warn('model world bbox min:', worldB.min.toArray(), 'max:', worldB.max.toArray());
          }
        }

        // Render using root scene instead of camera.parent
        gl.render(scene, renderCam);

        const dataUrl = gl.domElement.toDataURL('image/png');

        // Restore original size, viewport, and scissor
        gl.setSize(originalSize.x, originalSize.y, false);
        gl.setViewport(originalViewport);
        gl.setScissor(originalScissor);
        gl.setScissorTest(originalScissorTest);

        if (sceneModel) {
          sceneModel.setCaptureMode('default');
        }

        gl.setClearColor(originalClearColor);

        callback(dataUrl, targetWidth, targetHeight);
      },
      getAnnotationProjectionData(annotations, options) {
        if (!modelRef.current) return [];
        const result = [];
        let w = gl.domElement.clientWidth;
        let h = gl.domElement.clientHeight;

        // Use orthographic camera for 2d_cad_coord projection, or perspective camera for viewport_coord
        const projCam = options?.orthogonal ? (getOrthoCamera() || camera) : camera;

        if (options?.orthogonal && projCam?.isOrthographicCamera) {
          const modelAspect = (projCam.right - projCam.left) / (projCam.top - projCam.bottom);
          h = 4500;
          w = Math.round(4500 * modelAspect);
        }

        for (const ann of annotations) {
          const localBbox = modelRef.current.getCombinedBoundingBox(ann.faceIds); // in stp_coord
          if (!localBbox) continue;

          // Compute raw coordinates of the 8 corners of the annotation box in stp_coord
          const corners = [
            new THREE.Vector3(localBbox.min.x, localBbox.min.y, localBbox.min.z),
            new THREE.Vector3(localBbox.min.x, localBbox.min.y, localBbox.max.z),
            new THREE.Vector3(localBbox.min.x, localBbox.max.y, localBbox.min.z),
            new THREE.Vector3(localBbox.min.x, localBbox.max.y, localBbox.max.z),
            new THREE.Vector3(localBbox.max.x, localBbox.min.y, localBbox.min.z),
            new THREE.Vector3(localBbox.max.x, localBbox.min.y, localBbox.max.z),
            new THREE.Vector3(localBbox.max.x, localBbox.max.y, localBbox.min.z),
            new THREE.Vector3(localBbox.max.x, localBbox.max.y, localBbox.max.z),
          ];

          let minX = Infinity, maxX = -Infinity;
          let minY = Infinity, maxY = -Infinity;

          for (const c of corners) {
            // Step 1: Transition from stp_coord to viewport_coord
            const worldC = modelRef.current.transformStpToViewport(c);

            // Step 2: Transition from viewport_coord to NDC Space
            const ndcPoint = transformViewportToNDC(worldC, projCam);

            // Step 3: Transition from NDC Space to 2D CAD Image Space (2d_cad_coord) or Viewport screen space
            const pixelCoords = transformNDCTo2DCAD(ndcPoint, w, h);

            if (pixelCoords.x < minX) minX = pixelCoords.x;
            if (pixelCoords.x > maxX) maxX = pixelCoords.x;
            if (pixelCoords.y < minY) minY = pixelCoords.y;
            if (pixelCoords.y > maxY) maxY = pixelCoords.y;
          }

          result.push({
            id: ann.id,
            label: ann.label,
            x: minX,
            y: minY,
            width: maxX - minX,
            height: maxY - minY,
          });
        }
        return result;
      },
      getCameraDirection() {
        const dir = new THREE.Vector3();
        camera.getWorldDirection(dir).negate();
        return dir.toArray();
      },
      getCameraUp() {
        return camera.up.toArray();
      },
      getModelTransform() {
        return modelRef.current?.getTransform() || { position: [0, 0, 0], scale: 1 };
      },
    });
  }, [gl, camera, scene, modelRef, onViewportInnerApi, getOrthoCamera, transformViewportToNDC, transformNDCTo2DCAD]);

  const toolModeRef = useRef(toolMode);
  useEffect(() => { toolModeRef.current = toolMode; }, [toolMode]);

  const handlersRef = useRef({ onFaceSelect, onFaceToggle });
  useEffect(() => {
    handlersRef.current = { onFaceSelect, onFaceToggle };
  }, [onFaceSelect, onFaceToggle]);

  const focusAnimRef = useRef(null);

  useEffect(() => {
    if (!focusKey || !modelRef.current) return;
    const faceIds = focusedFaceIds || [];
    if (faceIds.length === 0) return;

    const bboxes = modelRef.current.getFaceBboxes();
    const transform = modelRef.current.getTransform();
    if (!bboxes) return;

    const combined = new THREE.Box3();
    let hasBox = false;
    const scale = transform.scale;
    const posVec = new THREE.Vector3(
      transform.position[0], transform.position[1], transform.position[2],
    );

    for (const fid of faceIds) {
      const box = bboxes[fid];
      if (box) {
        const localCorners = [
          new THREE.Vector3(box.min.x, box.min.y, box.min.z),
          new THREE.Vector3(box.min.x, box.min.y, box.max.z),
          new THREE.Vector3(box.min.x, box.max.y, box.min.z),
          new THREE.Vector3(box.min.x, box.max.y, box.max.z),
          new THREE.Vector3(box.max.x, box.min.y, box.min.z),
          new THREE.Vector3(box.max.x, box.min.y, box.max.z),
          new THREE.Vector3(box.max.x, box.max.y, box.min.z),
          new THREE.Vector3(box.max.x, box.max.y, box.max.z),
        ];
        for (const lc of localCorners) {
          const worldC = lc.clone().applyEuler(transform.rotation || new THREE.Euler(-Math.PI / 2, 0, 0)).multiplyScalar(scale).add(posVec);
          combined.expandByPoint(worldC);
        }
        hasBox = true;
      }
    }
    if (!hasBox) return;

    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    combined.getCenter(center);
    combined.getSize(size);

    if (focusAnimRef.current) {
      cancelAnimationFrame(focusAnimRef.current);
      focusAnimRef.current = null;
    }

    focusOnPoint(center, size);
  }, [focusKey, modelRef, focusedFaceIds, focusOnPoint]);

  useEffect(() => {
    const canvas = gl.domElement;

    const downPos = { x: 0, y: 0 };
    const prevPos = { x: 0, y: 0 };
    let down = false;

    const onPointerDown = (e) => {
      downPos.x = e.clientX;
      downPos.y = e.clientY;
      prevPos.x = e.clientX;
      prevPos.y = e.clientY;
      down = true;

      if (toolModeRef.current === 'selectRect' && !e.altKey && !e.shiftKey) {
        const rect = canvas.getBoundingClientRect();
        onDragStateChange({
          isDragging: true,
          start: { x: e.clientX - rect.left, y: e.clientY - rect.top },
          current: { x: e.clientX - rect.left, y: e.clientY - rect.top },
        });
      }
    };

    const onPointerMove = (e) => {
      if (!down) return;
      const dx = e.clientX - prevPos.x;
      const dy = e.clientY - prevPos.y;
      prevPos.x = e.clientX;
      prevPos.y = e.clientY;

      const rectSelect = toolModeRef.current === 'selectRect' && !e.altKey && !e.shiftKey;

      if (e.buttons === 1 && !rectSelect && !e.ctrlKey && !e.metaKey) {
        if (e.shiftKey) {
          pan(dx, dy);
        } else {
          rotate(dx, dy);
        }
      } else if (e.buttons === 2) {
        pan(dx, dy);
      } else if (rectSelect) {
        const rect = canvas.getBoundingClientRect();
        onDragStateChange((prev) => ({
          ...prev,
          current: { x: e.clientX - rect.left, y: e.clientY - rect.top },
        }));
      }
    };

    const onPointerUp = (e) => {
      down = false;
      const rect = canvas.getBoundingClientRect();
      const clickDx = Math.abs(e.clientX - downPos.x);
      const clickDy = Math.abs(e.clientY - downPos.y);
      const isClick = clickDx < 5 && clickDy < 5;
      const rectSelect = toolModeRef.current === 'selectRect' && !e.altKey && !e.shiftKey;

      onDragStateChange({ isDragging: false, start: null, current: null });

      if (e.altKey || e.shiftKey) {
        return;
      }

      if (rectSelect && !isClick && modelRef?.current) {
        const sx1 = downPos.x - rect.left;
        const sy1 = downPos.y - rect.top;
        const sx2 = e.clientX - rect.left;
        const sy2 = e.clientY - rect.top;
        const faces = modelRef.current.getFaceIdsInRect(sx1, sy1, sx2, sy2, canvas, camera);
        if (faces.length > 0 && handlersRef.current.onFaceSelect) {
          handlersRef.current.onFaceSelect(faces, e.ctrlKey || e.metaKey);
        }
      } else if (isClick && modelRef?.current && e.button === 0) {
        const faceId = modelRef.current.getFaceIdAtScreenPos(
          e.clientX - rect.left, e.clientY - rect.top, canvas, camera,
        );
        if (faceId != null && handlersRef.current.onFaceToggle) {
          handlersRef.current.onFaceToggle(faceId, e.ctrlKey || e.metaKey);
        }
      }
    };

    const onWheel = (e) => {
      e.preventDefault();
      zoom(e.deltaY);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [gl, modelRef, camera, rotate, pan, zoom, onDragStateChange]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'z' && !e.ctrlKey && !e.metaKey) {
        flipZ();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flipZ]);

  return null;
}

const Viewport = forwardRef(function Viewport({
  title,
  modelUrl,
  selectedFaceIds,
  annotationColors,
  onFaceSelect,
  onFaceToggle,
  theme = 'dark',
  focusKey = 0,
  focusedFaceIds = [],
  toolMode = 'facePick',
  lightIntensity = 1.0,
  onLoaded,
  t,
}, ref) {
  const modelRef = useRef();
  const [controlsProxy, setControlsProxy] = useState(null);
  const [dragState, setDragState] = useState({ isDragging: false, start: null, current: null });
  const selectedFaceIdsRef = useRef(selectedFaceIds);
  const innerApiRef = useRef(null);

  useImperativeHandle(ref, () => ({
    getDimensions() {
      return innerApiRef.current?.getDimensions() || { width: 0, height: 0 };
    },
    captureImage(options, callback) {
      innerApiRef.current?.captureImage(options, callback);
    },
    getAnnotationProjectionData(annotations, options) {
      return innerApiRef.current?.getAnnotationProjectionData(annotations, options) || [];
    },
    getCameraDirection() {
      return innerApiRef.current?.getCameraDirection() || [0, 0, 1];
    },
    getCameraUp() {
      return innerApiRef.current?.getCameraUp() || [0, 1, 0];
    },
    getModelTransform() {
      return innerApiRef.current?.getModelTransform() || { position: [0, 0, 0], scale: 1 };
    },
  }));

  useEffect(() => {
    selectedFaceIdsRef.current = selectedFaceIds;
  }, [selectedFaceIds]);

  const handleControlsProxy = useCallback((proxy) => {
    setControlsProxy(proxy);
  }, []);

  const handleViewportInnerApi = useCallback((api) => {
    innerApiRef.current = api;
  }, []);

  const gridLineColor = theme === 'light' ? '#cbd5e1' : '#1e293b';
  const gridCenterColor = theme === 'light' ? '#94a3b8' : '#0f172a';

  const axes = useMemo(() => {
    const make = (dir, color) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, dir[0]*5, dir[1]*5, dir[2]*5], 3));
      return new THREE.Line(g, new THREE.LineBasicMaterial({ color }));
    };
    return {
      x: make([1, 0, 0], 0xef4444), // Red (X)
      y: make([0, 1, 0], 0x22c55e), // Green (Y)
      z: make([0, 0, 1], 0x3b82f6), // Blue (Z)
    };
  }, []);

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className="flex-1 h-full relative flex flex-col border border-[var(--border)] bg-[var(--bg-viewport)] rounded-xl overflow-hidden select-none"
    >
      <div className="bg-[var(--bg-surface)] px-3 py-1.5 text-[9px] font-bold text-[var(--text-secondary)] uppercase tracking-wider flex justify-between border-b border-[var(--border)] shrink-0">
        <span>{title}</span>
        <span className="text-[var(--text-muted2)] font-mono text-[8px]">{t?.perspective || '3D PERSPECTIVE'}</span>
      </div>

      <div className="flex-1 w-full h-full relative outline-none">
        <ErrorBoundary t={t}>
          <Suspense fallback={<LoadingSpinner t={t} />}>
            <Canvas
              shadows
              onContextMenu={(e) => e.preventDefault()}
              style={{ width: '100%', height: '100%' }}
            >
              <color key={theme} attach="background" args={[theme === 'light' ? '#f1f5f9' : '#080a13']} />
              <SceneLights intensityMultiplier={lightIntensity} />
              <PerspectiveCamera makeDefault position={[5, 5, 5]} fov={50} />

              <ViewportInner
                modelRef={modelRef}
                onFaceSelect={onFaceSelect}
                onFaceToggle={onFaceToggle}
                toolMode={toolMode}
                onControlsProxy={handleControlsProxy}
                onViewportInnerApi={handleViewportInnerApi}
                focusKey={focusKey}
                focusedFaceIds={focusedFaceIds}
                onDragStateChange={setDragState}
              />

              {modelUrl && (
                <Model
                  ref={modelRef}
                  url={modelUrl}
                  selectedFaceIds={selectedFaceIds}
                  annotationColors={annotationColors}
                  onLoaded={onLoaded}
                />
              )}

              <gridHelper args={[30, 30, gridLineColor, gridCenterColor]} position={[0, 0, -0.01]} rotation={[-Math.PI / 2, 0, 0]} />
              <primitive object={axes.x} />
              <primitive object={axes.y} />
              <primitive object={axes.z} />

              {controlsProxy && (
                <GizmoHelper
                  alignment="top-right"
                  margin={[80, 80]}
                >
                  <GizmoViewcube
                    color={theme === 'light' ? '#e2e8f0' : '#1e293b'}
                    hoverColor="#6366f1"
                    textColor={theme === 'light' ? '#0f172a' : '#ffffff'}
                    strokeColor={theme === 'light' ? '#cbd5e1' : '#334155'}
                    opacity={0.9}
                  />
                </GizmoHelper>
              )}
            </Canvas>
          </Suspense>
        </ErrorBoundary>

        {controlsProxy && (
          <div className="absolute top-4 right-4 z-20 flex gap-1 bg-[var(--bg-panel)] border border-[var(--border)] rounded-lg p-1 shadow-md">
            <button
              onClick={() => controlsProxy.roll(-Math.PI / 2)}
              className="w-7 h-7 flex items-center justify-center rounded-md text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
              title={t?.btn_roll_ccw || 'Rotate 90° CCW'}
            >
              ↺
            </button>
            <button
              onClick={() => controlsProxy.roll(Math.PI / 2)}
              className="w-7 h-7 flex items-center justify-center rounded-md text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
              title={t?.btn_roll_cw || 'Rotate 90° CW'}
            >
              ↻
            </button>
          </div>
        )}

        {dragState.isDragging && dragState.start && dragState.current && (
          <div
            className="absolute z-20 border-2 border-[var(--accent)] bg-[var(--accent)]/10 pointer-events-none"
            style={{
              left: Math.min(dragState.start.x, dragState.current.x),
              top: Math.min(dragState.start.y, dragState.current.y),
              width: Math.abs(dragState.current.x - dragState.start.x),
              height: Math.abs(dragState.current.y - dragState.start.y),
            }}
          />
        )}
      </div>
    </div>
  );
});

export default Viewport;
