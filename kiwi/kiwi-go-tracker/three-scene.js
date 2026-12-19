/*
 * Modello 3D procedurale ispirato alla silhouette sottile di una Kiwi Go:
 * corpo cilindrico metallico, serbatoio superiore traslucido e piccolo bocchino.
 * Nessun asset 3D esterno: il modello è costruito con geometrie Three.js.
 */
const BASE_MATERIALS = {
  'Nero opaco': 0x30363b,
  'Silver': 0xc3c9c7,
  'Titanium': 0x798582,
  'Blu notte': 0x344c68,
  'Verde': 0x567b68,
  'Rosa': 0xb68b91
};
const POD_MATERIALS = {
  'Mint': 0x7ad4a4,
  'Mango Ice': 0xd7b16b,
  'Dry Tobacco': 0x9b8067,
  'Smooth Tobacco': 0xc9a784,
  'Blueberry Ice': 0x7f9bc1,
  'Watermelon Ice': 0xd9878c,
  'Altro': 0x9aabb7
};

export async function mountDeviceScene(canvas, initialConfig = {}) {
  let THREE;
  let OrbitControls;
  try {
    const [threeModule, controlsModule] = await loadThreeModules();
    THREE = threeModule;
    OrbitControls = controlsModule.OrbitControls;
  } catch (error) {
    console.warn('Three.js non disponibile: resta attivo il modello grafico di ripiego.', error);
    return null;
  }
  if (!canvas || !canvas.isConnected) return null;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'low-power'
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
  camera.position.set(1.45, 0.82, 5.7);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.enablePan = false;
  controls.minDistance = 4.1;
  controls.maxDistance = 7.3;
  controls.minPolarAngle = Math.PI * 0.22;
  controls.maxPolarAngle = Math.PI * 0.78;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 1.0;
  controls.target.set(0, 0.10, 0);
  controls.addEventListener('start', () => { controls.autoRotate = false; });

  scene.add(new THREE.HemisphereLight(0xf4fff7, 0x7b8b81, 1.45));
  const keyLight = new THREE.DirectionalLight(0xffffff, 3.1);
  keyLight.position.set(2.6, 4.5, 3.5);
  scene.add(keyLight);
  const stripLight = new THREE.DirectionalLight(0xd6ffe4, 2.4);
  stripLight.position.set(-3.2, 1.8, -2.6);
  scene.add(stripLight);
  const coolFill = new THREE.PointLight(0xc5d9ff, 1.05, 8);
  coolFill.position.set(2.2, 0.1, -3.1);
  scene.add(coolFill);
  const frontFill = new THREE.PointLight(0xffffff, 0.7, 7);
  frontFill.position.set(0.3, 0.2, 3.8);
  scene.add(frontFill);

  // Ombra morbida sotto il device, senza texture o immagini esterne.
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.62, 64),
    new THREE.MeshBasicMaterial({ color: 0x668875, transparent: true, opacity: 0.13, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -1.31;
  scene.add(shadow);

  const deviceGroup = new THREE.Group();
  deviceGroup.rotation.y = -0.17;
  scene.add(deviceGroup);

  const baseMaterial = new THREE.MeshPhysicalMaterial({
    color: BASE_MATERIALS[initialConfig.baseColor] ?? BASE_MATERIALS.Silver,
    metalness: 0.88,
    roughness: 0.25,
    clearcoat: 0.9,
    clearcoatRoughness: 0.17
  });

  // Corpo lungo e stretto, con estremità morbide per richiamare la scocca reale.
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.133, 0.141, 1.96, 48, 1, false), baseMaterial);
  body.position.y = -0.285;
  body.castShadow = true;
  body.receiveShadow = true;
  deviceGroup.add(body);

  const capTop = new THREE.Mesh(
    new THREE.SphereGeometry(0.134, 32, 18),
    baseMaterial
  );
  capTop.scale.set(1, 0.35, 1);
  capTop.position.y = 0.694;
  deviceGroup.add(capTop);

  const capBottom = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 32, 18),
    baseMaterial
  );
  capBottom.scale.set(1, 0.31, 1);
  capBottom.position.y = -1.265;
  deviceGroup.add(capBottom);

  const bottomRing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.141, 0.14, 0.055, 48),
    new THREE.MeshStandardMaterial({ color: 0x68736e, metalness: 0.82, roughness: 0.29 })
  );
  bottomRing.position.y = -1.205;
  deviceGroup.add(bottomRing);

  const shoulder = new THREE.Mesh(
    new THREE.CylinderGeometry(0.137, 0.132, 0.105, 48),
    new THREE.MeshPhysicalMaterial({ color: 0xd9dfdc, metalness: 0.85, roughness: 0.21, clearcoat: 1 })
  );
  shoulder.position.y = 0.735;
  deviceGroup.add(shoulder);

  // Piccolo indicatore sul corpo, non usato come misura di batteria.
  const indicator = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.012, 0.045, 4, 10),
    new THREE.MeshStandardMaterial({ color: 0x64776b, emissive: 0x244d34, emissiveIntensity: 0.45, roughness: 0.35 })
  );
  indicator.rotation.z = Math.PI / 2;
  indicator.position.set(0, -0.93, 0.139);
  deviceGroup.add(indicator);

  // Serbatoio superiore traslucido e colorato appena dal gusto scelto.
  const podGroup = new THREE.Group();
  podGroup.position.y = 0.775;
  deviceGroup.add(podGroup);
  const podMaterial = new THREE.MeshPhysicalMaterial({
    color: POD_MATERIALS[initialConfig.taste] ?? POD_MATERIALS.Mint,
    metalness: 0.04,
    roughness: 0.12,
    transmission: 0.84,
    thickness: 0.42,
    transparent: true,
    opacity: 0.72,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    ior: 1.38
  });
  const podShell = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.116, 0.40, 40, 1, false), podMaterial);
  podShell.position.y = 0.205;
  podGroup.add(podShell);

  const podTopCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.105, 32, 18),
    podMaterial
  );
  podTopCap.scale.set(1, 0.34, 1);
  podTopCap.position.y = 0.405;
  podGroup.add(podTopCap);

  const innerStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.024, 0.31, 16),
    new THREE.MeshPhysicalMaterial({ color: 0xf1fff6, transparent: true, opacity: 0.5, roughness: 0.18, transmission: 0.5 })
  );
  innerStem.position.set(0, 0.22, 0);
  podGroup.add(innerStem);

  const podSeam = new THREE.Mesh(
    new THREE.TorusGeometry(0.116, 0.008, 8, 40),
    new THREE.MeshStandardMaterial({ color: 0xf4fff8, transparent: true, opacity: 0.8, metalness: 0.25, roughness: 0.2 })
  );
  podSeam.rotation.x = Math.PI / 2;
  podSeam.position.y = 0.02;
  podGroup.add(podSeam);

  const mouthpiece = new THREE.Mesh(
    new THREE.CylinderGeometry(0.044, 0.069, 0.14, 32),
    new THREE.MeshPhysicalMaterial({ color: 0xdce5e0, metalness: 0.38, roughness: 0.19, transmission: 0.12, clearcoat: 1 })
  );
  mouthpiece.position.y = 0.49;
  podGroup.add(mouthpiece);
  const mouthTip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.044, 0.044, 0.045, 32),
    new THREE.MeshStandardMaterial({ color: 0x64716a, metalness: 0.55, roughness: 0.28 })
  );
  mouthTip.position.y = 0.582;
  podGroup.add(mouthTip);

  let desiredPodY = 0;
  let podPulse = 0;
  let isRunning = true;
  let frame = 0;
  let disposed = false;
  let resizeObserver;

  function resize() {
    if (disposed) return;
    const width = Math.max(1, canvas.clientWidth || canvas.parentElement?.clientWidth || 320);
    const height = Math.max(1, canvas.clientHeight || canvas.parentElement?.clientHeight || 280);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
  }

  resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas.parentElement || canvas);
  window.addEventListener('resize', resize);

  function draw() {
    if (disposed) return;
    if (!isRunning || document.hidden) { frame = 0; return; }
    frame = requestAnimationFrame(draw);
    controls.update();
    podPulse = Math.max(0, podPulse - 0.065);
    podGroup.position.y = THREE.MathUtils.lerp(podGroup.position.y, 0.775 + desiredPodY + podPulse * 0.045, 0.16);
    podGroup.scale.y = THREE.MathUtils.lerp(podGroup.scale.y, 1 + podPulse * 0.055, 0.2);
    renderer.render(scene, camera);
  }

  function onVisibilityChange() {
    isRunning = !document.hidden;
    if (isRunning && !disposed) {
      renderer.render(scene, camera);
      if (!frame) draw();
    } else if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  }

  document.addEventListener('visibilitychange', onVisibilityChange);
  resize();
  draw();

  return {
    update(config = {}) {
      if (disposed) return;
      baseMaterial.color.setHex(BASE_MATERIALS[config.baseColor] ?? BASE_MATERIALS.Silver);
      podMaterial.color.setHex(POD_MATERIALS[config.taste] ?? POD_MATERIALS.Altro);
      desiredPodY = config.deviceType === 'Kiwi Go+' ? 0.09 : 0;
      podPulse = 1;
      indicator.material.emissiveIntensity = config.deviceType === 'Kiwi Go+' ? 0.9 : 0.45;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      controls.dispose();
      scene.traverse((object) => {
        if (object.geometry) object.geometry.dispose();
        if (object.material) {
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => material.dispose());
        }
      });
      renderer.dispose();
      renderer.forceContextLoss();
    }
  };
}

async function loadThreeModules() {
  const [threeModule, controlsModule] = await Promise.all([
    import('https://esm.sh/three@0.170.0'),
    import('https://esm.sh/three@0.170.0/examples/jsm/controls/OrbitControls.js')
  ]);
  return [threeModule, controlsModule];
}
