import { useRef, useCallback, useMemo, useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';

const ROTATE_SPEED = 0.006;
const PAN_SPEED_FACTOR = 0.003;
const ZOOM_STEP = 0.15;
const MIN_DISTANCE = 0.001;
const MAX_DISTANCE = 1000;
const FOCUS_DURATION = 300;

const _v = () => new THREE.Vector3();
const _q = () => new THREE.Quaternion();

export default function useCameraController() {
  const { camera, invalidate } = useThree();
  const cameraRef = useRef(camera);
  useEffect(() => { cameraRef.current = camera; }, [camera]);

  const target = useMemo(() => new THREE.Vector3(0, 0, 0), []);

  useEffect(() => {
    camera.up.set(0, 0, 1);
    camera.position.set(5, 5, 5);
    target.set(0, 0, 0);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
  }, [camera, target]);

  const getCam = useCallback(() => cameraRef.current, []);

  const getRotation = useCallback((quat, dx, dy) => {
    const pitch = _q().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -dy);
    const tmp = quat.clone().multiply(pitch);
    const tmpInv = tmp.clone().invert();
    const yawAxis = _v().set(0, 0, 1).applyQuaternion(tmpInv);
    const yaw = _q().setFromAxisAngle(yawAxis, dx);
    return tmp.clone().multiply(yaw);
  }, []);

  const applyOrbit = useCallback((newQuat) => {
    const c = getCam();
    const dist = c.position.distanceTo(target);
    const offset = _v().set(0, 0, dist).applyQuaternion(newQuat);
    c.position.copy(target).add(offset);
    c.up.set(0, 1, 0).applyQuaternion(newQuat);
    c.lookAt(target);
    invalidate();
  }, [target, invalidate, getCam]);

  const rotate = useCallback((dx, dy) => {
    const newQuat = getRotation(getCam().quaternion, dx * ROTATE_SPEED, dy * ROTATE_SPEED);
    applyOrbit(newQuat);
  }, [getRotation, applyOrbit, getCam]);

  const pan = useCallback((dx, dy) => {
    const c = getCam();
    const dist = c.position.distanceTo(target);
    const ratio = PAN_SPEED_FACTOR * dist;
    const dir = _v().copy(target).sub(c.position).normalize();
    const right = _v().crossVectors(dir, c.up).normalize();
    const up = _v().crossVectors(right, dir).normalize();
    const delta = right.multiplyScalar(-dx).add(up.multiplyScalar(dy)).multiplyScalar(ratio);
    target.add(delta);
    c.position.add(delta);
    c.lookAt(target);
    invalidate();
  }, [target, invalidate, getCam]);

  const zoom = useCallback((delta) => {
    const c = getCam();
    const dir = _v().copy(target).sub(c.position);
    const dist = dir.length();
    if (dist < 0.001) return;

    // Use constant linear step zoom instead of dynamic proportional rate
    const step = delta < 0 ? -ZOOM_STEP : ZOOM_STEP;
    const newDist = dist + step;

    if (newDist < MIN_DISTANCE || newDist > MAX_DISTANCE) return;
    dir.normalize().multiplyScalar(newDist);
    c.position.copy(target).sub(dir);
    invalidate();
  }, [target, invalidate, getCam]);

  const flipZ = useCallback(() => {
    const c = getCam();
    const dz = c.position.z - target.z;
    c.position.z = target.z - dz;
    c.lookAt(target);
    invalidate();
  }, [target, invalidate, getCam]);

  const fitContent = useCallback(() => {
    const c = getCam();
    c.position.set(5, 5, -5);
    target.set(0, 0, 0);
    c.up.set(0, 0, 1);
    c.lookAt(target);
    invalidate();
  }, [target, invalidate, getCam]);

  const focusOnPoint = useCallback((center, size) => {
    const c = getCam();
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const fovRad = c.fov * Math.PI / 180;
    const dist = (maxDim * 1.5) / Math.tan(fovRad * 0.5);

    const startPos = c.position.clone();
    const startTarget = target.clone();
    const dir = _v().copy(startPos).sub(startTarget).normalize();
    if (dir.length() < 0.001) dir.set(0.5, 0.5, 0.5).normalize();
    const endPos = center.clone().add(dir.multiplyScalar(dist));
    const endTarget = center.clone();

    const startTime = performance.now();
    const animFrame = () => {
      const elapsed = performance.now() - startTime;
      const t = Math.min(elapsed / FOCUS_DURATION, 1);
      const ease = t * (2 - t);
      target.lerpVectors(startTarget, endTarget, ease);
      c.position.lerpVectors(startPos, endPos, ease);
      c.lookAt(target);
      if (t < 1) {
        requestAnimationFrame(animFrame);
      }
      invalidate();
    };
    requestAnimationFrame(animFrame);
  }, [target, invalidate, getCam]);

  const setSize = useCallback((w, h) => {
    const c = getCam();
    if (c.isPerspectiveCamera) {
      c.aspect = w / h;
      c.updateProjectionMatrix();
    }
  }, [getCam]);

  const rollCamera = useCallback((angle) => {
    const c = getCam();
    // Rotate the camera's up vector around its current view direction
    const dir = _v().copy(target).sub(c.position).normalize();
    const quat = _q().setFromAxisAngle(dir, angle);
    c.up.applyQuaternion(quat);
    c.lookAt(target);
    invalidate();
  }, [target, invalidate, getCam]);

  const controlsProxy = useMemo(() => {
    const listeners = {};
    const getProxyCam = getCam;
    const getProxyRoll = rollCamera;
    return {
      object: camera,
      target: target,
      roll(angle) {
        getProxyRoll(angle);
      },
      addEventListener(type, listener) {
        (listeners[type] ||= []).push(listener);
      },
      removeEventListener(type, listener) {
        if (listeners[type]) {
          listeners[type] = listeners[type].filter(l => l !== listener);
        }
      },
      update() {
        const c = getProxyCam();
        c.lookAt(target);
        c.updateProjectionMatrix();
        invalidate();
      },
    };
  }, [camera, target, invalidate, getCam, rollCamera]);

  return {
    target,
    rotate,
    pan,
    zoom,
    flipZ,
    fitContent,
    focusOnPoint,
    setSize,
    rollCamera,
    controlsProxy,
  };
}
