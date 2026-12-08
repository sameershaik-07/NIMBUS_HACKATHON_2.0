import { useEffect, useRef } from "react";
import * as THREE from "three";

interface Props {
  /** Server rope offset: -100 (A fully) .. +100 (B fully). */
  offset: number;
  scoreA: number;
  scoreB: number;
  winner: "A" | "B" | null;
  lastScorer: string;
}

const BEADS = 25;
const TEAM_A = new THREE.Color("#c8442c");
const TEAM_B = new THREE.Color("#1f6f8b");

/**
 * Admin-only 3D tug arena. Rope state is server-authoritative (`offset`);
 * the client only spring-smooths toward it and adds idle sway. Never
 * imported by player routes — loaded via React.lazy.
 */
export function TugArena3D({ offset, scoreA, scoreB, winner, lastScorer }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ offset, winner });
  stateRef.current = { offset, winner };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch {
      host.dataset.webgl = "missing";
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#141a21");
    scene.fog = new THREE.Fog("#141a21", 18, 34);

    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 5.4, 12.2);
    camera.lookAt(0, 1.5, 0);

    scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    const key = new THREE.DirectionalLight(0xfff2dd, 1.6);
    key.position.set(4, 10, 6);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fd8ff, 0.5);
    rim.position.set(-6, 4, -6);
    scene.add(rim);

    // Ground + center line.
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 16),
      new THREE.MeshStandardMaterial({ color: "#1d242e", roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    const grid = new THREE.GridHelper(28, 28, "#3a4552", "#262e39");
    grid.position.y = 0.01;
    scene.add(grid);
    const centerLine = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.06, 7),
      new THREE.MeshStandardMaterial({ color: "#f6f4ec", emissive: "#f6f4ec", emissiveIntensity: 0.35 }),
    );
    centerLine.position.set(0, 0.03, 0);
    scene.add(centerLine);

    // Team totems lean into the pull.
    const totemGeo = new THREE.BoxGeometry(1.4, 2.6, 1.4);
    const totemA = new THREE.Mesh(totemGeo, new THREE.MeshStandardMaterial({ color: TEAM_A, roughness: 0.6 }));
    totemA.position.set(-7.2, 1.3, 0);
    const totemB = new THREE.Mesh(totemGeo, new THREE.MeshStandardMaterial({ color: TEAM_B, roughness: 0.6 }));
    totemB.position.set(7.2, 1.3, 0);
    scene.add(totemA, totemB);

    // Rope: 25 instanced beads along a sagging curve. Cheap per-frame matrix
    // updates, smooth spring motion, no geometry rebuilds.
    const beadGeo = new THREE.SphereGeometry(0.22, 12, 10);
    const beadMat = new THREE.MeshStandardMaterial({ roughness: 0.55 });
    const beads = new THREE.InstancedMesh(beadGeo, beadMat, BEADS);
    beads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const tmp = new THREE.Object3D();
    const col = new THREE.Color();
    for (let i = 0; i < BEADS; i++) {
      col.copy(TEAM_A).lerp(TEAM_B, i / (BEADS - 1));
      beads.setColorAt(i, col);
    }
    if (beads.instanceColor) beads.instanceColor.needsUpdate = true;
    scene.add(beads);

    // Center flag rides the middle bead.
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 0.6),
      new THREE.MeshStandardMaterial({ color: "#d9a441", side: THREE.DoubleSide, emissive: "#d9a441", emissiveIntensity: 0.25 }),
    );
    scene.add(flag);

    // Confetti burst on game over.
    const CONFETTI = 260;
    const confGeo = new THREE.BufferGeometry();
    const confPos = new Float32Array(CONFETTI * 3);
    const confVel: number[] = [];
    confGeo.setAttribute("position", new THREE.BufferAttribute(confPos, 3).setUsage(THREE.DynamicDrawUsage));
    const confetti = new THREE.Points(
      confGeo,
      new THREE.PointsMaterial({ size: 0.16, vertexColors: false, color: "#ffd97a" }),
    );
    confetti.visible = false;
    scene.add(confetti);
    let confettiT = -1;
    let lastWinner: Props["winner"] = null;

    const resize = () => {
      const w = host.clientWidth || 640;
      const h = Math.round(w * 0.56);
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    let current = offset; // spring-smoothed pull, in offset units
    let raf = 0;
    let last = performance.now();
    let running = true;

    const frame = (t: number) => {
      if (!running) return;
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const target = stateRef.current.offset;
      current += (THREE.MathUtils.clamp(target, -100, 100) - current) * Math.min(1, dt * 5);
      const pull = current / 100; // -1..1
      const sway = reduced ? 0 : Math.sin(t / 700) * 0.06;

      for (let i = 0; i < BEADS; i++) {
        const u = i / (BEADS - 1);
        const x = THREE.MathUtils.lerp(-6, 6, u) + pull * 2.2;
        const y = 1.7 - Math.sin(Math.PI * u) * 0.45 + sway * Math.sin(Math.PI * u);
        tmp.position.set(x, y, 0);
        const s = 1 + 0.12 * Math.sin(t / 300 + i);
        tmp.scale.setScalar(reduced ? 1 : s);
        tmp.updateMatrix();
        beads.setMatrixAt(i, tmp.matrix);
      }
      beads.instanceMatrix.needsUpdate = true;

      const midX = pull * 2.2;
      flag.position.set(midX, 2.75 + (reduced ? 0 : Math.sin(t / 500) * 0.05), 0);
      flag.rotation.y = Math.sin(t / 900) * (reduced ? 0 : 0.25);

      totemA.rotation.z = 0.08 + pull * 0.12;
      totemB.rotation.z = -0.08 + pull * 0.12;

      // Launch confetti once when a winner appears.
      if (stateRef.current.winner && stateRef.current.winner !== lastWinner) {
        lastWinner = stateRef.current.winner;
        confetti.visible = true;
        confettiT = 0;
        for (let i = 0; i < CONFETTI; i++) {
          confPos[i * 3] = midX + (Math.random() - 0.5) * 3;
          confPos[i * 3 + 1] = 2.5 + Math.random() * 2;
          confPos[i * 3 + 2] = (Math.random() - 0.5) * 4;
          confVel[i] = 1.5 + Math.random() * 3;
        }
        confGeo.attributes.position.needsUpdate = true;
      }
      if (confetti.visible && confettiT >= 0 && !reduced) {
        confettiT += dt;
        for (let i = 0; i < CONFETTI; i++) {
          confPos[i * 3 + 1] -= confVel[i] * dt;
          confPos[i * 3] += Math.sin(t / 200 + i) * dt * 0.8;
          if (confPos[i * 3 + 1] < 0) confPos[i * 3 + 1] = 4 + Math.random();
        }
        confGeo.attributes.position.needsUpdate = true;
        if (confettiT > 6) confetti.visible = false;
      }

      renderer.render(scene, camera);
      if (!reduced) raf = requestAnimationFrame(frame);
    };

    const onVis = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(raf);
      } else if (!reduced) {
        running = true;
        last = performance.now();
        raf = requestAnimationFrame(frame);
      } else {
        frame(performance.now());
      }
    };
    document.addEventListener("visibilitychange", onVis);
    raf = requestAnimationFrame(frame);
    if (reduced) {
      // One static frame; no loop.
      cancelAnimationFrame(raf);
      frame(performance.now() + 16);
    }

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
      ro.disconnect();
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
      renderer.dispose();
      host.removeChild(renderer.domElement);
    };
    // Re-create the scene only on mount; live values flow via stateRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <div ref={hostRef} style={{ width: "100%", borderRadius: 12, overflow: "hidden" }} data-webgl="ok" />
      <div className="kv">
        <span>
          <span className="team-a-tag">A {scoreA}</span> vs <span className="team-b-tag">B {scoreB}</span>
        </span>
        <span>{lastScorer ? `last pull: ${lastScorer}` : "no pulls yet"}</span>
      </div>
    </div>
  );
}
