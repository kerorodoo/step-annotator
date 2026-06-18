export default function SceneLights({ intensityMultiplier = 1.0 }) {
  return (
    <>
      <ambientLight intensity={0.15 * intensityMultiplier} />
      <hemisphereLight args={['#b1e1ff', '#202040', 0.25 * intensityMultiplier]} />
      <directionalLight position={[4, 6, 8]} intensity={1.0 * intensityMultiplier} />
      <directionalLight position={[-5, 3, -5]} intensity={0.3 * intensityMultiplier} />
      <directionalLight position={[0, -5, 3]} intensity={0.2 * intensityMultiplier} />
    </>
  );
}
