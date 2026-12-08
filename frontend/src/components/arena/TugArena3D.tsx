import { useEffect, useRef } from "react";
import * as THREE from "three";
import { DOOM_FIGHTERS, HERO_FIGHTERS, type Fighter } from "../../game/characters";

interface Props {
  /** Server rope offset: -100 (Heroes fully) .. +100 (Doom fully). */
  offset: number;
  scoreA: number;
  scoreB: number;
  winner: "A" | "B" | null;
  lastScorer: string;
}

function buildFighter(f: Fighter): THREE.Group {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: f.color, roughness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: f.accent, roughness: 0.5 });
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  // Legs, torso, arms, big toy head.
  box(0.22, 0.5, 0.24, skin, -0.14, 0.25, 0);
  box(0.22, 0.5, 0.24, skin, 0.14, 0.25, 0);
  box(0.62, 0.62, 0.4, skin, 0, 0.81, 0);
  box(0.2, 0.55, 0.22, skin, -0.42, 0.8, 0.1).rotation.x = -0.7;
  box(0.2, 0.55, 0.22, skin, 0.42, 0.8, 0.1).rotation.x = -0.7;
  box(0.56, 0.5, 0.5, skin, 0, 1.42, 0);
  // Eyes.
  const eyeMat = new THREE.MeshStandardMaterial({ color: "#101418", roughness: 0.4 });
  box(0.09, 0.12, 0.02, eyeMat, -0.13, 1.46, 0.26);
  box(0.09, 0.12, 0.02, eyeMat, 0.13, 1.46, 0.26);
  // Signature accessory.
  switch (f.accessory) {
    case "crest":
      box(0.12, 0.3, 0.4, dark, 0, 1.8, 0);
      break;
    case "visor":
      box(0.5, 0.14, 0.06, dark, 0, 1.46, 0.26);
      break;
    case "horns": {
      const cone = new THREE.ConeGeometry(0.09, 0.3, 6);
      const l = new THREE.Mesh(cone, dark);
      l.position.set(-0.24, 1.82, 0);
      l.rotation.z = 0.4;
      const r = new THREE.Mesh(cone, dark);
      r.position.set(0.24, 1.82, 0);
      r.rotation.z = -0.4;
      g.add(l, r);
      break;
    }
    case "cape": {
      const cape = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.9), new THREE.MeshStandardMaterial({ color: f.accent, side: THREE.DoubleSide, roughness: 0.8 }));
      cape.position.set(0, 0.9, -0.26);
      g.add(cape);
      break;
    }
    case "mask":
      box(0.52, 0.16, 0.04, dark, 0, 1.5, 0.27);
      break;
    case "crown":
      box(0.4, 0.12, 0.4, dark, 0, 1.74, 0);
      box(0.08, 0.14, 0.08, dark, -0.14, 1.84, 0);
      box(0.08, 0.14, 0.08, dark, 0.14, 1.84, 0);
      break;
    case "antenna": {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 6), dark);
      rod.position.set(0.2, 1.9, 0);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), new THREE.MeshStandardMaterial({ color: f.accent, emissive: f.accent, emissiveIntensity: 0.8 }));
      tip.position.set(0.2, 2.12, 0);
      g.add(rod, tip);
      break;
    }
    case "hood":
      box(0.64, 0.58, 0.56, dark, 0, 1.44, -0.04);
      break;
    case "pauldrons":
      box(0.26, 0.16, 0.3, dark, -0.44, 1.1, 0);
      box(0.26, 0.16, 0.3, dark, 0.44, 1.1, 0);
      break;
    case "core": {
      const core = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.2, 0.06),
        new THREE.MeshStandardMaterial({ color: f.accent, emissive: f.accent, emissiveIntensity: 1.2 }),
      );
      core.position.set(0, 0.85, 0.22);
      g.add(core);
      break;
    }
  }
  return g;
}

/**
 * Admin tug arena: 10 voxel fighters pulling a stress-reactive rope.
 * Server offset is authoritative; the client spring-smooths it and adds
 * velocity wobble, dust, and score pulses. Never imported by player routes.
 */
export function TugArena3D({ offset, scoreA, scoreB, winner, lastScorer }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ offset, winner, scoreA, scoreB });
  stateRef.current = { offset, winner, scoreA, scoreB };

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
    scene.fog = new THREE.Fog("#141a21", 20, 38);

    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 5.6, 13.4);
    camera.lookAt(0, 1.4, 0);

    scene.add(new THREE.AmbientLight(0xffffff, 0.8));
    const key = new THREE.DirectionalLight(0xfff2dd, 1.6);
    key.position.set(4, 10, 6);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fd8ff, 0.5);
    rim.position.set(-6, 4, -6);
    scene.add(rim);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(32, 16),
      new THREE.MeshStandardMaterial({ color: "#1d242e", roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    const grid = new THREE.GridHelper(30, 30, "#3a4552", "#262e39");
    grid.position.y = 0.01;
    scene.add(grid);
    const centerLine = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.06, 7),
      new THREE.MeshStandardMaterial({ color: "#f6f4ec", emissive: "#f6f4ec", emissiveIntensity: 0.35 }),
    );
    centerLine.position.set(0, 0.03, 0);
    scene.add(centerLine);

    // 10 fighters: 5 per side along the rope, alternating flanks.
    const rigs: { g: THREE.Group; side: "A" | "B"; phase: number }[] = [];
    const place = (list: Fighter[], side: "A" | "B") => {
      list.forEach((f, i) => {
        const g = buildFighter(f);
        const dir = side === "A" ? -1 : 1;
        g.position.set(dir * (2.1 + i * 1.05), 0, i % 2 === 0 ? 0.62 : -0.62);
        g.rotation.y = side === "A" ? Math.PI / 2 : -Math.PI / 2;
        scene.add(g);
        rigs.push({ g, side, phase: i * 1.1 + (side === "B" ? 2.3 : 0) });
      });
    };
    place(HERO_FIGHTERS, "A");
    place(DOOM_FIGHTERS, "B");

    // Rope: instanced beads, per-frame matrix updates, stress wobble.
    const BEADS = 25;
    const beadGeo = new THREE.SphereGeometry(0.2, 12, 10);
    const beadMat = new THREE.MeshStandardMaterial({ roughness: 0.55 });
    const beads = new THREE.InstancedMesh(beadGeo, beadMat, BEADS);
    beads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const tmp = new THREE.Object3D();
    const col = new THREE.Color();
    const teamA = new THREE.Color("#c8442c");
    const teamB = new THREE.Color("#1f6f8b");
    for (let i = 0; i < BEADS; i++) {
      col.copy(teamA).lerp(teamB, i / (BEADS - 1));
      beads.setColorAt(i, col);
    }
    if (beads.instanceColor) beads.instanceColor.needsUpdate = true;
    scene.add(beads);

    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 0.6),
      new THREE.MeshStandardMaterial({ color: "#d9a441", side: THREE.DoubleSide, emissive: "#d9a441", emissiveIntensity: 0.25 }),
    );
    scene.add(flag);

    // Dust puffs on pulls.
    const DUST = 90;
    const dustGeo = new THREE.BufferGeometry();
    const dustPos = new Float32Array(DUST * 3);
    const dustLife = new Float32Array(DUST);
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3).setUsage(THREE.DynamicDrawUsage));
    const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ size: 0.12, color: "#9aa4b2", transparent: true, opacity: 0.8 }));
    dust.visible = false;
    scene.add(dust);
    let dustT = -1;

    // Confetti on game over.
    const CONFETTI = 260;
    const confGeo = new THREE.BufferGeometry();
    const confPos = new Float32Array(CONFETTI * 3);
    confGeo.setAttribute("position", new THREE.BufferAttribute(confPos, 3).setUsage(THREE.DynamicDrawUsage));
    const confetti = new THREE.Points(confGeo, new THREE.PointsMaterial({ size: 0.16, color: "#ffd97a" }));
    confetti.visible = false;
    scene.add(confetti);
    let confettiT = -1;
    let lastWinner: Props["winner"] = null;
    let lastA = scoreA;
    let lastB = scoreB;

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

    let current = offset;
    let prevPull = current / 100;
    let burst = 0;
    let raf = 0;
    let last = performance.now();
    let running = true;

    const frame = (t: number) => {
      if (!running) return;
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const st = stateRef.current;
      const target = THREE.MathUtils.clamp(st.offset, -100, 100);
      current += (target - current) * Math.min(1, dt * 5);
      const pull = current / 100;
      const vel = dt > 0 ? Math.abs(pull - prevPull) / dt : 0;
      prevPull = pull;

      // Score change => dust + wobble burst.
      if ((st.scoreA !== lastA || st.scoreB !== lastB) && !reduced) {
        lastA = st.scoreA;
        lastB = st.scoreB;
        burst = 1;
        dust.visible = true;
        dustT = 0;
        for (let i = 0; i < DUST; i++) {
          dustPos[i * 3] = pull * 2.2 + (Math.random() - 0.5) * 2;
          dustPos[i * 3 + 1] = 0.2 + Math.random() * 1.2;
          dustPos[i * 3 + 2] = (Math.random() - 0.5) * 1.6;
          dustLife[i] = 0.4 + Math.random() * 0.5;
        }
        dustGeo.attributes.position.needsUpdate = true;
      }
      burst = Math.max(0, burst - dt * 1.6);
      const tension = Math.min(1, vel * 2.2 + burst + Math.abs(pull) * 0.35);
      const sway = reduced ? 0 : Math.sin(t / 700) * (0.05 + tension * 0.1);

      for (let i = 0; i < BEADS; i++) {
        const u = i / (BEADS - 1);
        const x = THREE.MathUtils.lerp(-6, 6, u) + pull * 2.2;
        const wob = reduced ? 0 : Math.sin(t / 160 + i * 1.3) * 0.09 * tension;
        const y = 1.35 - Math.sin(Math.PI * u) * 0.3 + sway * Math.sin(Math.PI * u) + wob;
        tmp.position.set(x, y, wob * 0.6);
        tmp.scale.setScalar(reduced ? 1 : 1 + 0.1 * Math.sin(t / 300 + i) + tension * 0.06);
        tmp.updateMatrix();
        beads.setMatrixAt(i, tmp.matrix);
      }
      beads.instanceMatrix.needsUpdate = true;

      const midX = pull * 2.2;
      flag.position.set(midX, 2.5 + (reduced ? 0 : Math.sin(t / 500) * 0.05), 0);
      flag.rotation.y = reduced ? 0 : Math.sin(t / 900) * 0.25;

      // Fighters lean into the pull, bob while straining, slump on loss.
      const wonA = st.winner === "A";
      const wonB = st.winner === "B";
      for (const r of rigs) {
        const dirSign = r.side === "A" ? 1 : -1;
        const lost = (r.side === "A" && wonB) || (r.side === "B" && wonA);
        const lean = reduced ? 0 : dirSign * pull * 0.16;
        r.g.rotation.z = THREE.MathUtils.clamp(lean, -0.3, 0.3);
        r.g.position.y = lost ? -0.35 : reduced ? 0 : Math.abs(Math.sin(t / 380 + r.phase)) * (0.03 + tension * 0.08);
        r.g.rotation.x = lost ? 0.45 : 0;
      }

      if (dust.visible && dustT >= 0 && !reduced) {
        dustT += dt;
        for (let i = 0; i < DUST; i++) {
          dustLife[i] -= dt;
          dustPos[i * 3 + 1] += dt * 0.9;
          if (dustLife[i] < 0) {
            dustPos[i * 3 + 1] = -10;
          }
        }
        dustGeo.attributes.position.needsUpdate = true;
        if (dustT > 1.1) dust.visible = false;
      }

      if (st.winner && st.winner !== lastWinner) {
        lastWinner = st.winner;
        confetti.visible = true;
        confettiT = 0;
        for (let i = 0; i < CONFETTI; i++) {
          confPos[i * 3] = midX + (Math.random() - 0.5) * 3;
          confPos[i * 3 + 1] = 2.5 + Math.random() * 2;
          confPos[i * 3 + 2] = (Math.random() - 0.5) * 4;
        }
        confGeo.attributes.position.needsUpdate = true;
      }
      if (confetti.visible && confettiT >= 0 && !reduced) {
        confettiT += dt;
        for (let i = 0; i < CONFETTI; i++) {
          confPos[i * 3 + 1] -= dt * (1.5 + (i % 5));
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
      <div className="fighter-legend" aria-label="Fighters">
        <span>
          <span className="team-a-tag">Heroes {scoreA}</span>{" "}
          {HERO_FIGHTERS.map((f) => f.name).join(" · ")}
        </span>
        <span>
          <span className="team-b-tag">Doom {scoreB}</span>{" "}
          {DOOM_FIGHTERS.map((f) => f.name).join(" · ")}
        </span>
      </div>
      <div className="kv">
        <span>{lastScorer ? `last pull: ${lastScorer}` : "no pulls yet"}</span>
      </div>
    </div>
  );
}
