import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export type SceneVariant = "campus" | "portal";
export type SceneController = { dispose: () => void; setPaused: (paused: boolean) => void };

/** Shared scene lifecycle. Artwork stays local; motion pauses offscreen and when requested. */
export function mountCampus(host: HTMLElement, onReady: () => void, options: { variant?: SceneVariant; paused?: boolean } = {}): SceneController {
  const variant = options.variant ?? "campus";
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const canvas = renderer.domElement;
  canvas.setAttribute("aria-hidden", "true");
  canvas.className = "campus-canvas";
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-9, 9, 4.5, -4.5, 0.1, 100);
  if (variant === "portal") camera.position.set(8, 6, 13);
  else camera.position.set(13, 12, 16);
  camera.lookAt(0, variant === "portal" ? 1.4 : 0.6, 0);
  scene.add(new THREE.HemisphereLight(0xfff7df, 0xb0a48e, 2.3));
  const sun = new THREE.DirectionalLight(0xfff0dc, 3);
  sun.position.set(-6, 12, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 0.5, far: 35 });
  sun.shadow.normalBias = 0.035;
  sun.shadow.bias = -0.0002;
  sun.shadow.radius = 4;
  scene.add(sun);

  const model = new THREE.Group();
  model.rotation.y = -0.15;
  scene.add(model);
  const materials = {
    cream: new THREE.MeshStandardMaterial({ color: 0xf2e7ce, roughness: 0.85 }),
    roof: new THREE.MeshStandardMaterial({ color: 0xfff6e4, roughness: 0.8 }),
    coral: new THREE.MeshStandardMaterial({ color: 0xe76b4f, roughness: 0.75 }),
    path: new THREE.MeshStandardMaterial({ color: 0xdca38e, roughness: 1 }),
    slab: new THREE.MeshStandardMaterial({ color: 0xe6dcc5, roughness: 1 }),
    window: new THREE.MeshStandardMaterial({ color: 0x707d70, roughness: 0.45 }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x85936a, roughness: 0.9 }),
    leafLight: new THREE.MeshStandardMaterial({ color: 0xa2ae83, roughness: 0.9 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x9c8261, roughness: 1 }),
    bus: new THREE.MeshStandardMaterial({ color: 0xe7b876, roughness: 0.8 }),
    ink: new THREE.MeshStandardMaterial({ color: 0x303a33, roughness: 0.9 }),
  };
  const geometries = new Set<THREE.BufferGeometry>();
  function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = model) {
    geometries.add(geometry);
    const item = new THREE.Mesh(geometry, material);
    item.position.set(x, y, z);
    item.castShadow = true;
    item.receiveShadow = true;
    parent.add(item);
    return item;
  }
  function box(w: number, h: number, d: number, x: number, y: number, z: number, material = materials.cream, radius = 0.045, parent: THREE.Object3D = model) {
    return mesh(new RoundedBoxGeometry(w, h, d, 2, radius), material, x, y, z, parent);
  }
  const animate: ((time: number) => void)[] = [];
  if (variant === "campus") {
  box(10.8, 0.28, 7.3, 0, -0.15, 0, materials.slab, 0.13);
  box(10.65, 0.08, 7.15, 0, 0.025, 0, materials.roof, 0.07);
  box(8.5, 0.035, 0.8, 0, 0.085, 1.1, materials.path, 0.02);
  box(0.8, 0.04, 5.7, -0.6, 0.09, 0, materials.path, 0.02);

  box(8.8, 0.035, 0.85, 0, 0.09, 2.25, materials.path, 0.03);

  // Two classroom wings with recessed window strips and terracotta roof edges.
  box(4.7, 2.15, 1.7, -1.3, 1.15, -1.9);
  box(4.9, 0.13, 1.9, -1.3, 2.29, -1.9, materials.coral);
  box(4.5, 0.07, 1.5, -1.3, 2.38, -1.9, materials.roof);
  box(1.8, 1.65, 3.3, 2.25, 0.91, -0.85);
  box(2, 0.14, 3.5, 2.25, 1.82, -0.85, materials.coral);
  box(1.6, 0.07, 3.1, 2.25, 1.93, -0.85, materials.roof);
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 7; i++) box(0.32, 0.48, 0.035, -3.17 + i * 0.62, 0.65 + row * 0.85, -1.035, materials.window, 0.025);
  }
  for (let i = 0; i < 4; i++) {
    box(0.035, 0.62, 0.38, 3.16, 1.05, -2.02 + i * 0.78, materials.window, 0.02);
    box(0.36, 0.62, 0.035, 1.88 + (i % 2) * 0.7, 0.98, 0.815, materials.window, 0.02);
  }
  // Open archway: the brand's coral becomes the connection between the wings.
  const arch = new THREE.Shape();
  arch.moveTo(-0.95, 0); arch.lineTo(-0.95, 1.05);
  arch.absarc(0, 1.05, 0.95, Math.PI, 0, true);
  arch.lineTo(0.95, 0); arch.lineTo(0.6, 0); arch.lineTo(0.6, 1.05);
  arch.absarc(0, 1.05, 0.6, 0, Math.PI, false);
  arch.lineTo(-0.6, 0); arch.closePath();
  const archGeometry = new THREE.ExtrudeGeometry(arch, { depth: 0.38, bevelEnabled: true, bevelSegments: 2, steps: 1, bevelSize: 0.035, bevelThickness: 0.035, curveSegments: 24 });
  mesh(archGeometry, materials.coral, -0.6, 0.1, 1.4);

  // A central courtyard, a planter and a modest, geometric school bus.
  mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.16, 48), materials.slab, -0.6, 0.15, -0.1);
  mesh(new THREE.CylinderGeometry(0.64, 0.64, 0.09, 48), materials.leafLight, -0.6, 0.27, -0.1);
  function tree(x: number, z: number, scale = 1) {
    mesh(new THREE.CylinderGeometry(0.055, 0.08, 0.95 * scale, 10), materials.wood, x, 0.5 * scale, z);
    const crown = mesh(new THREE.SphereGeometry(0.42 * scale, 16, 12), materials.leaf, x, 1.15 * scale, z);
    crown.scale.y = 1.45;
    const upper = mesh(new THREE.SphereGeometry(0.31 * scale, 14, 10), materials.leafLight, x - 0.08, 1.45 * scale, z + 0.04);
    upper.scale.y = 1.2;
  }
  tree(-4.3, 1.6); tree(-3, 2.6, 0.8); tree(4.2, -1.8); tree(1.4, 2.7, 0.9); tree(-0.6, -0.1, 0.85);
  const bus = new THREE.Group();
  bus.position.set(3.45, 0.1, 2.25);
  model.add(bus);
  box(1.9, 0.65, 0.72, 0, 0.5, 0, materials.bus, 0.13, bus);
  box(1.45, 0.34, 0.74, -0.05, 0.61, 0, materials.window, 0.07, bus);
  for (const x of [-0.57, 0, 0.57]) box(0.055, 0.38, 0.77, x, 0.6, 0, materials.bus, 0.015, bus);
  for (const x of [-0.6, 0.6]) for (const z of [-0.34, 0.34]) {
    const wheel = mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 18), materials.ink, x, 0.22, z, bus);
    wheel.rotation.x = Math.PI / 2;
  }
  const route = new THREE.CatmullRomCurve3(Array.from({ length: 65 }, (_, i) => {
    const angle = i / 64 * Math.PI * 2;
    return new THREE.Vector3(Math.cos(angle) * 5, 0.16, Math.sin(angle) * 3.1);
  }), true);
  mesh(new THREE.TubeGeometry(route, 96, 0.012, 4, true), materials.coral, 0, 0, 0);
  const signals = Array.from({ length: 3 }, () => mesh(new THREE.SphereGeometry(0.075, 10, 8), materials.coral, 0, 0, 0));
  animate.push(time => {
    bus.position.x = Math.cos(time * 0.17) * 3.3;
    bus.rotation.z = Math.sin(time * 1.2) * 0.008;
    signals.forEach((signal, i) => signal.position.copy(route.getPointAt((time * 0.026 + i / 3) % 1)));
  });
  } else {
    // A sculptural gateway and floating book: the same architectural language as the campus.
    mesh(new THREE.CylinderGeometry(2.15, 2.28, 0.22, 64), materials.slab, 0, 0, 0);
    mesh(new THREE.CylinderGeometry(1.88, 1.88, 0.05, 64), materials.roof, 0, 0.15, 0);
    const gateway = new THREE.Group();
    gateway.rotation.z = -0.065;
    model.add(gateway);
    mesh(new THREE.TorusGeometry(1.25, 0.185, 14, 64, Math.PI), materials.coral, 0, 1.65, -0.1, gateway);
    box(0.37, 1.5, 0.37, -1.25, 0.9, -0.1, materials.coral, 0.1, gateway);
    box(0.37, 1.5, 0.37, 1.25, 0.9, -0.1, materials.coral, 0.1, gateway);
    const book = new THREE.Group();
    book.position.set(0, 1.35, 0.25);
    book.rotation.set(0.1, -0.18, 0.16);
    model.add(book);
    box(1.5, 0.24, 1.1, 0, 0, 0, materials.roof, 0.035, book);
    box(1.62, 0.065, 1.2, 0, 0.155, 0, materials.path, 0.04, book);
    box(1.62, 0.065, 1.2, 0, -0.155, 0, materials.coral, 0.04, book);
    box(0.08, 0.31, 1.2, -0.78, 0, 0, materials.coral, 0.02, book);
    mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.01, 24), materials.coral, 0.18, 0.193, 0, book);
    const orbit = mesh(new THREE.TorusGeometry(2.3, 0.016, 6, 96), materials.roof, 0, 1.55, 0);
    orbit.rotation.set(0.9, 0.25, 0.3);
    orbit.castShadow = false;
    const notes = Array.from({ length: 3 }, (_, i) => {
      const note = new THREE.Group();
      box(0.52, 0.68, 0.07, 0, 0, 0, materials.roof, 0.05, note);
      box(0.26, 0.035, 0.025, -0.04, 0.08, 0.05, i === 1 ? materials.coral : materials.leaf, 0.01, note);
      box(0.19, 0.025, 0.025, -0.075, -0.04, 0.05, materials.path, 0.01, note);
      model.add(note);
      return note;
    });
    animate.push(time => {
      book.position.y = 1.35 + Math.sin(time * 0.75) * 0.13;
      book.rotation.z = 0.16 + Math.sin(time * 0.5) * 0.06;
      orbit.rotation.z = 0.3 + time * 0.055;
      notes.forEach((note, i) => {
        const angle = time * 0.18 + i * Math.PI * 2 / 3;
        note.position.set(Math.cos(angle) * 2.45, 1.65 + Math.sin(angle) * 0.7, Math.sin(angle) * 1.25);
        note.rotation.set(0.04, -angle * 0.18, Math.sin(angle) * 0.13);
      });
    });
  }
  animate.forEach(update => update(0));
  // Soft contact shadows without an environment map or a post-processing pipeline.
  const ground = mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ color: 0x74634b, opacity: 0.16 }), 0, -0.31, 0, scene);
  ground.rotation.x = -Math.PI / 2;
  ground.castShadow = false;

  let visible = false;
  let stopped = false;
  let paused = options.paused ?? false;
  let targetY = -0.15;
  let targetX = 0;
  let time = 0;
  let lastTime: number | null = null;
  let lastPaint = 0;
  const draw = () => renderer.render(scene, camera);
  const stop = () => { renderer.setAnimationLoop(null); lastTime = null; };
  const tick = (now: number) => {
    if (stopped || !visible || document.hidden) { stop(); return; }
    if (lastTime !== null && !paused) time += Math.min((now - lastTime) / 1000, 0.06);
    lastTime = now;
    if (now - lastPaint < 1000 / 30) return;
    lastPaint = now;
    const sway = paused ? 0 : Math.sin(time * 0.2) * 0.018;
    model.rotation.y = THREE.MathUtils.lerp(model.rotation.y, targetY + sway, 0.12);
    model.rotation.x = THREE.MathUtils.lerp(model.rotation.x, targetX, 0.12);
    animate.forEach(update => update(time));
    draw();
    if (paused && Math.abs(model.rotation.y - targetY) < 0.0003 && Math.abs(model.rotation.x - targetX) < 0.0003) stop();
  };
  const wake = () => { if (visible && !document.hidden && !stopped) renderer.setAnimationLoop(tick); };
  // Fixed scene bounds prevent the camera from pumping as animated objects move.
  const bounds = variant === "portal"
    ? new THREE.Box3(new THREE.Vector3(-3.2, -0.25, -2.5), new THREE.Vector3(3.2, 3.35, 2.5))
    : new THREE.Box3().setFromObject(model);
  const resize = () => {
    const { width, height } = host.getBoundingClientRect();
    if (!width || !height || stopped) return;
    const ratio = Math.min(window.devicePixelRatio, 1.5);
    renderer.setSize(Math.round(width * ratio), Math.round(height * ratio), false);
    const aspect = width / height;
    camera.updateMatrixWorld();
    const viewBounds = new THREE.Box3();
    for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
      viewBounds.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse));
    }
    const center = viewBounds.getCenter(new THREE.Vector3());
    const size = viewBounds.getSize(new THREE.Vector3());
    const halfHeight = Math.max(size.y / 2, size.x / (2 * aspect)) * 1.09;
    const halfWidth = halfHeight * aspect;
    camera.left = center.x - halfWidth; camera.right = center.x + halfWidth;
    camera.top = center.y + halfHeight; camera.bottom = center.y - halfHeight;
    camera.updateProjectionMatrix();
    draw();
  };
  const move = (event: PointerEvent) => {
    if (event.pointerType !== "mouse" || paused) return;
    const rect = host.getBoundingClientRect();
    targetY = -0.15 + ((event.clientX - rect.left) / rect.width - 0.5) * 0.35;
    targetX = ((event.clientY - rect.top) / rect.height - 0.5) * 0.08;
    wake();
  };
  const leave = () => { targetY = -0.15; targetX = 0; wake(); };
  const visibility = () => { if (document.hidden) stop(); else wake(); };
  const contextLost = (event: Event) => {
    event.preventDefault(); stopped = true; stop(); delete host.dataset.ready;
  };
  const intersection = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) wake(); else stop(); });
  const observer = new ResizeObserver(resize);
  observer.observe(host); intersection.observe(host);
  host.addEventListener("pointermove", move); host.addEventListener("pointerleave", leave);
  document.addEventListener("visibilitychange", visibility);
  canvas.addEventListener("webglcontextlost", contextLost);
  resize(); onReady();
  return {
    setPaused(value) { paused = value; if (value) { targetY = -0.15; targetX = 0; } wake(); },
    dispose() {
      stopped = true; stop(); observer.disconnect(); intersection.disconnect();
      host.removeEventListener("pointermove", move); host.removeEventListener("pointerleave", leave);
      document.removeEventListener("visibilitychange", visibility);
      canvas.removeEventListener("webglcontextlost", contextLost);
      geometries.forEach(geometry => geometry.dispose());
      Object.values(materials).forEach(material => material.dispose());
      (ground.material as THREE.Material).dispose(); sun.shadow.dispose(); renderer.dispose(); canvas.remove();
    },
  };
}
