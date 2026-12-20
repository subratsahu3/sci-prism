import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RotateCcw } from 'lucide-react';
import type { DiagnosticsReport, ExperimentConfig } from '../types';
import { colormapGradientCss, sampleColormap } from '../engine/colormaps';
import { buildScope, tryCompileExpression } from '../engine/mathEngine';

interface Viewport3DProps {
  config: ExperimentConfig;
  gridZ: number[];
  validMask: boolean[];
  report: DiagnosticsReport;
}

function disposeObject(obj: THREE.Object3D) {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => m.dispose());
      } else {
        mesh.material.dispose();
      }
    }
  });
}

export function Viewport3D({ config, gridZ, validMask, report }: Viewport3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const contentGroupRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const surfaceMeshRef = useRef<THREE.Mesh | null>(null);
  const [hoverCoord, setHoverCoord] = useState<{ x: number; y: number; z: number } | null>(null);

  // Initialize Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070b14');
    scene.fog = new THREE.Fog('#070b14', 22, 48);
    sceneRef.current = scene;

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(10, 8.5, 11);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 2.5;
    controls.maxDistance = 40;
    controlsRef.current = controls;

    // Lighting
    const ambient = new THREE.AmbientLight('#cbd5e1', 0.85);
    scene.add(ambient);
    const keyLight = new THREE.DirectionalLight('#f8fafc', 1.15);
    keyLight.position.set(10, 14, 8);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight('#38bdf8', 0.45);
    fillLight.position.set(-10, -4, -10);
    scene.add(fillLight);

    // Reference grid & axes
    const grid = new THREE.GridHelper(12, 12, '#334155', '#1e293b');
    grid.position.y = -3.2;
    scene.add(grid);

    const axes = new THREE.AxesHelper(6.5);
    axes.position.y = -3.19;
    scene.add(axes);

    const contentGroup = new THREE.Group();
    scene.add(contentGroup);
    contentGroupRef.current = contentGroup;

    // Raycaster for hover coordinates
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    const handlePointerMove = (e: PointerEvent) => {
      const targetMesh = surfaceMeshRef.current;
      if (!targetMesh) {
        setHoverCoord(null);
        return;
      }
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObject(targetMesh, false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        // Three.js Y is math Z; Three.js Z is math -Y
        setHoverCoord({ x: pt.x, y: -pt.z, z: pt.y });
      } else {
        setHoverCoord(null);
      }
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(animId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      controls.dispose();
      disposeObject(contentGroup);
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Rebuild 3D geometry when config or evaluated data changes
  useEffect(() => {
    const group = contentGroupRef.current;
    if (!group) return;

    // Clear previous objects
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      disposeObject(child);
    }
    surfaceMeshRef.current = null;

    const addSingularityMarkers = (points: [number, number, number][]) => {
      if (!config.showSingularities || points.length === 0) return;
      const markerGeo = new THREE.SphereGeometry(0.14, 12, 12);
      const markerMat = new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#991b1b',
        emissiveIntensity: 0.7,
        roughness: 0.25,
      });
      for (const [x, y, z] of points) {
        const clampedZ = Math.max(-5, Math.min(5, z));
        const m = new THREE.Mesh(markerGeo, markerMat);
        m.position.set(x, clampedZ, -y);
        group.add(m);
      }
    };

    if (config.mode === 'surface' && report.valid) {
      const N = Math.max(8, Math.min(80, Math.round(config.resolution)));
      const [xMin, xMax] = config.xRange;
      const [yMin, yMax] = config.yRange;
      const dx = (xMax - xMin) / (N - 1);
      const dy = (yMax - yMin) / (N - 1);

      const minZ = report.minVal;
      const maxZ = report.maxVal;
      const span = Math.max(1e-6, maxZ - minZ);
      // Softly clamp visual heights so singularities don't explode viewport
      const clampZ = (z: number) => Math.max(-5.5, Math.min(5.5, z));

      const positions: number[] = [];
      const colors: number[] = [];
      const indices: number[] = [];

      for (let iy = 0; iy < N; iy++) {
        const y = yMin + iy * dy;
        for (let ix = 0; ix < N; ix++) {
          const x = xMin + ix * dx;
          const idx = iy * N + ix;
          const valid = validMask[idx];
          const z = valid ? clampZ(gridZ[idx]) : 0;
          positions.push(x, z, -y);
          if (valid) {
            const t = (gridZ[idx] - minZ) / span;
            const [r, g, b] = sampleColormap(config.colormap, t);
            colors.push(r, g, b);
          } else {
            colors.push(0.9, 0.2, 0.2);
          }
        }
      }

      for (let iy = 0; iy < N - 1; iy++) {
        for (let ix = 0; ix < N - 1; ix++) {
          const a = iy * N + ix;
          const b = a + 1;
          const c = a + N;
          const d = c + 1;
          if (validMask[a] && validMask[b] && validMask[c] && validMask[d]) {
            indices.push(a, b, d, a, d, c);
          }
        }
      }

      if (indices.length > 0) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();

        const mat = new THREE.MeshStandardMaterial({
          vertexColors: true,
          side: THREE.DoubleSide,
          roughness: 0.35,
          metalness: 0.1,
        });
        const mesh = new THREE.Mesh(geo, mat);
        group.add(mesh);
        surfaceMeshRef.current = mesh;

        if (config.wireframe) {
          const wireMat = new THREE.MeshBasicMaterial({
            color: '#e2e8f0',
            wireframe: true,
            transparent: true,
            opacity: 0.18,
          });
          const wireMesh = new THREE.Mesh(geo.clone(), wireMat);
          wireMesh.position.y = 0.005;
          group.add(wireMesh);
        }
      }

      addSingularityMarkers(report.singularityPoints);
    } else if (config.mode === 'parametric' && report.valid) {
      const cx = tryCompileExpression(config.parametricX).fn;
      const cy = tryCompileExpression(config.parametricY).fn;
      const cz = tryCompileExpression(config.parametricZ).fn;
      if (!cx || !cy || !cz) return;

      const N = Math.max(16, Math.min(64, Math.round(config.resolution)));
      const [uMin, uMax] = config.uRange;
      const [vMin, vMax] = config.vRange;
      const positions: number[] = [];
      const zVals: number[] = [];
      const indices: number[] = [];
      let minZ = Infinity;
      let maxZ = -Infinity;

      for (let iv = 0; iv < N; iv++) {
        const v = vMin + (iv / (N - 1)) * (vMax - vMin);
        for (let iu = 0; iu < N; iu++) {
          const u = uMin + (iu / (N - 1)) * (uMax - uMin);
          const scope = buildScope(config.parameters, { u, v });
          const x = Number(cx.evaluate(scope)) || 0;
          const y = Number(cy.evaluate(scope)) || 0;
          const z = Number(cz.evaluate(scope)) || 0;
          positions.push(x, z, -y);
          zVals.push(z);
          if (z < minZ) minZ = z;
          if (z > maxZ) maxZ = z;
        }
      }

      const span = Math.max(1e-6, maxZ - minZ);
      const colors: number[] = [];
      for (const z of zVals) {
        const [r, g, b] = sampleColormap(config.colormap, (z - minZ) / span);
        colors.push(r, g, b);
      }

      for (let iv = 0; iv < N - 1; iv++) {
        for (let iu = 0; iu < N - 1; iu++) {
          const a = iv * N + iu;
          const b = a + 1;
          const c = a + N;
          const d = c + 1;
          indices.push(a, b, d, a, d, c);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();

      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          side: THREE.DoubleSide,
          roughness: 0.3,
          metalness: 0.15,
        }),
      );
      group.add(mesh);

      if (config.wireframe) {
        const wire = new THREE.Mesh(
          geo.clone(),
          new THREE.MeshBasicMaterial({
            color: '#e2e8f0',
            wireframe: true,
            transparent: true,
            opacity: 0.16,
          }),
        );
        group.add(wire);
      }
    } else if (config.mode === 'vector' && report.valid) {
      const fx = tryCompileExpression(config.vectorX).fn;
      const fy = tryCompileExpression(config.vectorY).fn;
      const fz = tryCompileExpression(config.vectorZ).fn;
      if (!fx || !fy || !fz) return;

      const N = Math.max(4, Math.min(8, Math.round(config.resolution)));
      const [min, max] = [-3.5, 3.5];
      const arrows: { origin: THREE.Vector3; dir: THREE.Vector3; mag: number }[] = [];
      let maxMag = 0;

      for (let iz = 0; iz < N; iz++) {
        const z = -2 + (iz / (N - 1)) * 4;
        for (let iy = 0; iy < N; iy++) {
          const y = min + (iy / (N - 1)) * (max - min);
          for (let ix = 0; ix < N; ix++) {
            const x = min + (ix / (N - 1)) * (max - min);
            const scope = buildScope(config.parameters, { x, y, z });
            const vx = Number(fx.evaluate(scope)) || 0;
            const vy = Number(fy.evaluate(scope)) || 0;
            const vz = Number(fz.evaluate(scope)) || 0;
            const dir = new THREE.Vector3(vx, vz, -vy);
            const mag = dir.length();
            if (mag > 1e-4 && Number.isFinite(mag)) {
              if (mag > maxMag) maxMag = mag;
              arrows.push({ origin: new THREE.Vector3(x, z, -y), dir, mag });
            }
          }
        }
      }

      const normMax = Math.max(1e-4, maxMag);
      for (const item of arrows) {
        const t = item.mag / normMax;
        const [r, g, b] = sampleColormap(config.colormap, t);
        const color = new THREE.Color(r, g, b).getHex();
        const len = 0.25 + t * 0.72;
        const helper = new THREE.ArrowHelper(
          item.dir.clone().normalize(),
          item.origin,
          len,
          color,
          0.18 * len,
          0.11 * len,
        );
        group.add(helper);
      }
    } else if (config.mode === 'dataset' && config.datasetPoints.length > 0) {
      const pts = config.datasetPoints;
      const zs = pts.map((p) => p.z);
      const minZ = Math.min(...zs);
      const maxZ = Math.max(...zs);
      const span = Math.max(1e-6, maxZ - minZ);

      const sphereGeo = new THREE.SphereGeometry(0.18, 16, 16);
      for (const p of pts) {
        const [r, g, b] = sampleColormap(config.colormap, (p.z - minZ) / span);
        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(r, g, b),
          emissive: new THREE.Color(r * 0.25, g * 0.25, b * 0.25),
          roughness: 0.25,
        });
        const mesh = new THREE.Mesh(sphereGeo, mat);
        mesh.position.set(p.x, p.z, -p.y);
        group.add(mesh);

        // Drop line to base plane for depth perception
        const lineGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(p.x, p.z, -p.y),
          new THREE.Vector3(p.x, -3.2, -p.y),
        ]);
        const lineMat = new THREE.LineBasicMaterial({ color: '#334155', transparent: true, opacity: 0.5 });
        group.add(new THREE.Line(lineGeo, lineMat));
      }

      addSingularityMarkers(report.singularityPoints);
    }
  }, [config, gridZ, validMask, report]);

  const handleResetCamera = () => {
    if (cameraRef.current && controlsRef.current) {
      cameraRef.current.position.set(10, 8.5, 11);
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    }
  };

  return (
    <div className="viewport-wrapper">
      <div ref={containerRef} className="viewport-canvas" />

      {/* Top HUD */}
      <div className="viewport-hud-top">
        <div className="hud-pill">
          <span className={`status-dot ${report.valid ? 'ok' : 'err'}`} />
          <span className="hud-title">{config.title}</span>
          <span className="hud-badge">{config.mode.toUpperCase()}</span>
        </div>
        <button className="hud-btn" onClick={handleResetCamera} title="Reset 3D Camera">
          <RotateCcw size={14} /> Reset view
        </button>
      </div>

      {/* Bottom HUD: Colorbar + hover coords */}
      <div className="viewport-hud-bottom">
        <div className="colorbar-card">
          <div className="colorbar-labels">
            <span>{report.minVal.toFixed(2)}</span>
            <span className="colorbar-name">{config.colormap}</span>
            <span>{report.maxVal.toFixed(2)}</span>
          </div>
          <div
            className="colorbar-gradient"
            style={{ background: colormapGradientCss(config.colormap) }}
          />
        </div>

        <div className="coords-pill">
          {hoverCoord ? (
            <>
              <span>x: {hoverCoord.x.toFixed(2)}</span>
              <span>y: {hoverCoord.y.toFixed(2)}</span>
              <span>z: {hoverCoord.z.toFixed(2)}</span>
            </>
          ) : (
            <span className="muted">Drag to orbit · Scroll to zoom · Hover surface</span>
          )}
        </div>
      </div>
    </div>
  );
}
