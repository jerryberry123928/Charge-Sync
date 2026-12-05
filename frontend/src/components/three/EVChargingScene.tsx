import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

export interface EVSceneHotspotData {
  batteryTitle: string;
  batteryValue: string;
  batterySub: string;
  portTitle: string;
  portValue: string;
  portSub: string;
  thermalTitle: string;
  thermalValue: string;
  thermalSub: string;
}

export interface EVChargingSceneProps {
  mode: 'idle' | 'charging' | 'completed';
  powerKw?: number;
  anomaly?: boolean;
  height?: number;
  hotspots: EVSceneHotspotData;
}

type HotspotKey = 'battery' | 'port' | 'thermal';

const HOTSPOT_ANCHORS: Record<HotspotKey, { pos: THREE.Vector3; camYaw: number; label: string }> = {
  battery: { pos: new THREE.Vector3(-0.15, 0.25, 1.02), camYaw: 0.48, label: 'Battery Pack' },
  port: { pos: new THREE.Vector3(-1.48, 0.88, -0.95), camYaw: -0.95, label: 'CCS2 Port' },
  thermal: { pos: new THREE.Vector3(1.65, 0.72, 0.32), camYaw: 1.05, label: 'Thermal / Inverter' },
};

export default function EVChargingScene({
  mode,
  powerKw = 0,
  anomaly = false,
  height = 380,
  hotspots,
}: EVChargingSceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [activeSpot, setActiveSpot] = useState<HotspotKey | null>(null);
  const [projected, setProjected] = useState<Record<HotspotKey, { x: number; y: number; visible: boolean }>>({
    battery: { x: 50, y: 55, visible: true },
    port: { x: 32, y: 45, visible: true },
    thermal: { x: 68, y: 48, visible: true },
  });

  const stateRef = useRef({ mode, powerKw, anomaly, targetYaw: 0.55 });
  stateRef.current.mode = mode;
  stateRef.current.powerKw = powerKw;
  stateRef.current.anomaly = anomaly;

  useEffect(() => {
    if (activeSpot) {
      stateRef.current.targetYaw = HOTSPOT_ANCHORS[activeSpot].camYaw;
    }
  }, [activeSpot]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const width = container.clientWidth || 640;
    const h = container.clientHeight || height;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x070a10, 0.052);

    const camera = new THREE.PerspectiveCamera(34, width / h, 0.1, 80);
    camera.position.set(4.5, 2.35, 5.4);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, h);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    // Lighting — restrained studio automotive rig
    const ambient = new THREE.AmbientLight(0x9fb8d8, 0.65);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xe6f4ff, 2.0);
    keyLight.position.set(5, 8, 6);
    scene.add(keyLight);

    const rimCyan = new THREE.PointLight(0x00d4ff, 2.6, 14);
    rimCyan.position.set(-4.2, 2.5, -2.5);
    scene.add(rimCyan);

    const fillBlue = new THREE.PointLight(0x3b82f6, 1.5, 12);
    fillBlue.position.set(4.0, 1.6, 3.2);
    scene.add(fillBlue);

    // Precision architectural floor grid + charging bay ring
    const grid = new THREE.GridHelper(18, 36, 0x1e3a5f, 0x111a28);
    grid.position.y = 0.0;
    scene.add(grid);

    const ringGeo = new THREE.RingGeometry(2.35, 2.43, 72);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x00d4ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.48,
    });
    const bayRing = new THREE.Mesh(ringGeo, ringMat);
    bayRing.rotation.x = -Math.PI / 2;
    bayRing.position.y = 0.01;
    scene.add(bayRing);

    // =========================================================================
    // SCULPTED FUTURISTIC EV FASTBACK COUPE
    // =========================================================================
    const carGroup = new THREE.Group();
    scene.add(carGroup);

    // Aerodynamic side profile extruded along Z
    const shape = new THREE.Shape();
    shape.moveTo(-2.05, 0.34);
    shape.lineTo(-1.95, 0.68);
    shape.quadraticCurveTo(-1.55, 0.86, -0.95, 0.92);
    shape.quadraticCurveTo(-0.35, 1.28, 0.42, 1.26);
    shape.quadraticCurveTo(1.12, 1.24, 1.62, 0.86);
    shape.quadraticCurveTo(2.02, 0.78, 2.12, 0.56);
    shape.lineTo(2.06, 0.34);
    shape.closePath();

    const bodyGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 1.54,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.09,
      bevelSegments: 4,
    });
    bodyGeo.translate(0, 0, -0.77);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x151d2b,
      metalness: 0.78,
      roughness: 0.22,
    });
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    carGroup.add(bodyMesh);

    // Tinted panoramic glass canopy
    const glassShape = new THREE.Shape();
    glassShape.moveTo(-0.88, 0.91);
    glassShape.quadraticCurveTo(-0.3, 1.25, 0.42, 1.23);
    glassShape.quadraticCurveTo(1.02, 1.21, 1.44, 0.88);
    glassShape.closePath();
    const glassGeo = new THREE.ExtrudeGeometry(glassShape, {
      depth: 1.36,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.04,
      bevelSegments: 3,
    });
    glassGeo.translate(0, 0, -0.68);
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x060b14,
      metalness: 0.92,
      roughness: 0.08,
    });
    const glassMesh = new THREE.Mesh(glassGeo, glassMat);
    carGroup.add(glassMesh);

    // Glowing underbody battery pack core (visible subtly beneath chassis)
    const battGeo = new THREE.BoxGeometry(2.1, 0.08, 1.28);
    const battMat = new THREE.MeshStandardMaterial({
      color: 0x00d4ff,
      emissive: 0x00d4ff,
      emissiveIntensity: 0.9,
      roughness: 0.3,
    });
    const battMesh = new THREE.Mesh(battGeo, battMat);
    battMesh.position.set(0.0, 0.27, 0);
    carGroup.add(battMesh);

    // Front full-width cyan DRL lightbar
    const drlGeo = new THREE.BoxGeometry(0.06, 0.06, 1.56);
    const drlMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9 });
    const frontDrl = new THREE.Mesh(drlGeo, drlMat);
    frontDrl.position.set(2.14, 0.62, 0);
    carGroup.add(frontDrl);

    // Rear full-width taillight bar
    const tailMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e });
    const rearTail = new THREE.Mesh(drlGeo, tailMat);
    rearTail.position.set(-2.06, 0.69, 0);
    carGroup.add(rearTail);

    // 4 Machined Alloy Wheels
    const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 28);
    wheelGeo.rotateX(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x0b0e14, roughness: 0.82, metalness: 0.1 });
    const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.255, 18);
    rimGeo.rotateX(Math.PI / 2);
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.88, roughness: 0.2 });

    const wheelPositions = [
      [1.28, 0.36, 0.84],
      [1.28, 0.36, -0.84],
      [-1.25, 0.36, 0.84],
      [-1.25, 0.36, -0.84],
    ];
    wheelPositions.forEach(([x, y, z]) => {
      const wGroup = new THREE.Group();
      wGroup.position.set(x, y, z);
      wGroup.add(new THREE.Mesh(wheelGeo, tireMat));
      wGroup.add(new THREE.Mesh(rimGeo, rimMat));
      carGroup.add(wGroup);
    });

    // =========================================================================
    // DC ULTRA-FAST CHARGING PEDESTAL + 3D POWER CONDUIT + PARTICLES
    // =========================================================================
    const kioskGroup = new THREE.Group();
    kioskGroup.position.set(-2.25, 0, -1.78);
    scene.add(kioskGroup);

    const towerGeo = new THREE.BoxGeometry(0.54, 1.85, 0.38);
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x161f2e, metalness: 0.65, roughness: 0.3 });
    const tower = new THREE.Mesh(towerGeo, towerMat);
    tower.position.y = 0.925;
    kioskGroup.add(tower);

    const stripGeo = new THREE.BoxGeometry(0.06, 1.52, 0.41);
    const stripMat = new THREE.MeshStandardMaterial({
      color: 0x00d4ff,
      emissive: 0x00d4ff,
      emissiveIntensity: 1.4,
    });
    const kioskStrip = new THREE.Mesh(stripGeo, stripMat);
    kioskStrip.position.set(0.24, 0.95, 0);
    kioskGroup.add(kioskStrip);

    // 3D Bezier Power Cable from Kiosk -> EV CCS2 Port
    const cableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.02, 1.25, -1.62),
      new THREE.Vector3(-1.82, 0.62, -1.42),
      new THREE.Vector3(-1.55, 0.56, -1.08),
      new THREE.Vector3(-1.32, 0.72, -0.82),
    ]);
    const cableGeo = new THREE.TubeGeometry(cableCurve, 40, 0.032, 10, false);
    const cableMat = new THREE.MeshStandardMaterial({
      color: 0x1f2937,
      emissive: 0x00d4ff,
      emissiveIntensity: 0.25,
      roughness: 0.4,
    });
    const cableMesh = new THREE.Mesh(cableGeo, cableMat);
    scene.add(cableMesh);

    // Energy Flow Particles traveling along the Bezier cable
    const PARTICLE_COUNT = 32;
    const pPositions = new Float32Array(PARTICLE_COUNT * 3);
    const pOffsets = new Float32Array(PARTICLE_COUNT);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      pOffsets[i] = i / PARTICLE_COUNT;
      const pt = cableCurve.getPoint(pOffsets[i]);
      pPositions[i * 3] = pt.x;
      pPositions[i * 3 + 1] = pt.y;
      pPositions[i * 3 + 2] = pt.z;
    }
    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const particleMat = new THREE.PointsMaterial({
      color: 0x00e5ff,
      size: 0.11,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const particlePoints = new THREE.Points(particleGeo, particleMat);
    scene.add(particlePoints);

    // Controlled drag-to-orbit camera interaction
    let yaw = 0.55;
    let pitch = 0.34;
    let isDragging = false;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      stateRef.current.targetYaw -= dx * 0.008;
      pitch = Math.max(0.18, Math.min(0.75, pitch + dy * 0.004));
    };
    const onPointerUp = () => {
      isDragging = false;
    };

    const dom = renderer.domElement;
    dom.style.cursor = 'grab';
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    // ResizeObserver for crisp responsiveness
    const ro = new ResizeObserver(() => {
      if (!container) return;
      const nw = container.clientWidth || 640;
      const nh = container.clientHeight || height;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    ro.observe(container);

    // Animation Loop
    let raf = 0;
    let lastTime = performance.now();
    let frameTick = 0;

    const animate = (now: number) => {
      raf = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const { mode: curMode, powerKw: curKw, anomaly: curAnom } = stateRef.current;

      // Subtle idle orbit if user isn't dragging or inspecting a hotspot
      if (!isDragging && !reducedMotion) {
        stateRef.current.targetYaw += dt * 0.1;
      }
      yaw += (stateRef.current.targetYaw - yaw) * Math.min(1, dt * 5.0);

      const radius = 6.6;
      camera.position.set(
        Math.sin(yaw) * Math.cos(pitch) * radius,
        Math.sin(pitch) * radius + 0.65,
        Math.cos(yaw) * Math.cos(pitch) * radius
      );
      camera.lookAt(-0.2, 0.68, -0.2);

      // Sync visual state with real backend mode & anomaly state
      const accentHex = curAnom
        ? 0xf43f5e
        : curMode === 'charging'
          ? 0xa3e635
          : curMode === 'completed'
            ? 0x22c55e
            : 0x00d4ff;

      const pulse = reducedMotion ? 1.0 : 0.78 + 0.22 * Math.sin(now * 0.004);
      stripMat.color.setHex(accentHex);
      stripMat.emissive.setHex(accentHex);
      stripMat.emissiveIntensity = curMode === 'charging' ? 1.8 * pulse : 1.0;
      battMat.color.setHex(accentHex);
      battMat.emissive.setHex(accentHex);
      battMat.emissiveIntensity = curMode === 'charging' ? 1.4 * pulse : 0.55;
      ringMat.color.setHex(accentHex);
      ringMat.opacity = curMode === 'charging' ? 0.65 * pulse : 0.34;
      cableMat.emissive.setHex(accentHex);
      cableMat.emissiveIntensity = curMode === 'charging' ? 0.75 * pulse : 0.15;
      particleMat.color.setHex(accentHex);
      particleMat.opacity = curMode === 'charging' ? 0.95 : 0.4;

      // Animate particle speed proportional to actual kW when charging
      if (!reducedMotion) {
        const safeKw = Number.isFinite(curKw) ? Math.max(0, curKw) : 0;
        const speed = curMode === 'charging' ? Math.max(0.35, Math.min(1.8, safeKw / 75)) : 0.14;
        const posAttr = particleGeo.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < PARTICLE_COUNT; i++) {
          let nextT = (pOffsets[i] + dt * speed) % 1.0;
          if (!Number.isFinite(nextT) || nextT < 0) nextT = 0;
          if (nextT >= 1.0) nextT = 0.999;
          pOffsets[i] = nextT;
          const pt = cableCurve.getPoint(nextT);
          if (pt) posAttr.setXYZ(i, pt.x, pt.y, pt.z);
        }
        posAttr.needsUpdate = true;
      }

      renderer.render(scene, camera);

      // Update projected 2D hotspot coordinates every 4th frame to avoid excess React renders
      frameTick++;
      if (frameTick % 4 === 0) {
        const nextProj = {} as Record<HotspotKey, { x: number; y: number; visible: boolean }>;
        (Object.keys(HOTSPOT_ANCHORS) as HotspotKey[]).forEach((k) => {
          const v = HOTSPOT_ANCHORS[k].pos.clone().project(camera);
          nextProj[k] = {
            x: (v.x * 0.5 + 0.5) * 100,
            y: (-v.y * 0.5 + 0.5) * 100,
            visible: v.z < 1,
          };
        });
        setProjected(nextProj);
      }
    };

    raf = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      renderer.dispose();
      if (dom.parentElement === container) container.removeChild(dom);
    };
  }, [height]);

  const spotInfo =
    activeSpot === 'battery'
      ? { title: hotspots.batteryTitle, val: hotspots.batteryValue, sub: hotspots.batterySub }
      : activeSpot === 'port'
        ? { title: hotspots.portTitle, val: hotspots.portValue, sub: hotspots.portSub }
        : activeSpot === 'thermal'
          ? { title: hotspots.thermalTitle, val: hotspots.thermalValue, sub: hotspots.thermalSub }
          : null;

  return (
    <div className="cs-3d-frame" style={{ height }}>
      <div ref={mountRef} style={{ width: '100%', height: '100%' }} aria-label="Interactive 3D Electric Vehicle and Charger Visualization" />

      {/* Top-left Mode Status Pill */}
      <div style={{ position: 'absolute', top: 14, left: 14, display: 'flex', gap: 8, pointerEvents: 'none', zIndex: 5 }}>
        <span
          className={`cs-badge ${
            anomaly
              ? 'cs-badge--red'
              : mode === 'charging'
                ? 'cs-badge--lime'
                : mode === 'completed'
                  ? 'cs-badge--lime'
                  : 'cs-badge--cyan'
          }`}
        >
          {anomaly
            ? 'THERMAL / FAULT ALERT'
            : mode === 'charging'
              ? `ACTIVE ENERGY FLOW · ${powerKw.toFixed(1)} kW`
              : mode === 'completed'
                ? 'SESSION COMPLETE'
                : '3D INTERACTIVE · STANDBY'}
        </span>
      </div>

      {/* Bottom-left Drag hint */}
      <div
        className="mono"
        style={{
          position: 'absolute',
          bottom: 12,
          left: 14,
          fontSize: '0.68rem',
          color: 'var(--steel)',
          pointerEvents: 'none',
          zIndex: 5,
        }}
      >
        DRAG TO ORBIT · CLICK HOTSPOTS TO INSPECT
      </div>

      {/* Interactive 3D-Projected Hotspots */}
      {(Object.keys(HOTSPOT_ANCHORS) as HotspotKey[]).map((key) => {
        const pt = projected[key];
        if (!pt.visible) return null;
        return (
          <button
            key={key}
            type="button"
            className={`cs-hotspot-btn ${activeSpot === key ? 'cs-hotspot-btn--active' : ''}`}
            style={{ left: `${pt.x}%`, top: `${pt.y}%` }}
            onClick={() => setActiveSpot((cur) => (cur === key ? null : key))}
          >
            <span className="cs-hotspot-dot" />
            {HOTSPOT_ANCHORS[key].label}
          </button>
        );
      })}

      {/* Hotspot Detail Telemetry Card */}
      {spotInfo && (
        <div
          style={{
            position: 'absolute',
            right: 14,
            bottom: 14,
            width: 230,
            padding: '12px 14px',
            borderRadius: 12,
            background: 'rgba(8, 12, 19, 0.9)',
            backdropFilter: 'blur(12px)',
            border: '1px solid rgba(0, 212, 255, 0.35)',
            zIndex: 6,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="mono" style={{ fontSize: '0.68rem', color: 'var(--cyan)', textTransform: 'uppercase' }}>
              {spotInfo.title}
            </span>
            <button
              type="button"
              onClick={() => setActiveSpot(null)}
              style={{ background: 'none', border: 'none', color: 'var(--steel)', cursor: 'pointer', fontSize: '0.8rem' }}
              aria-label="Close hotspot"
            >
              ✕
            </button>
          </div>
          <div className="mono" style={{ fontSize: '1.25rem', fontWeight: 700, color: '#fff', marginTop: 4 }}>
            {spotInfo.val}
          </div>
          <div style={{ fontSize: '0.76rem', color: 'var(--steel)', marginTop: 2 }}>{spotInfo.sub}</div>
        </div>
      )}
    </div>
  );
}
