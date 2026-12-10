import React, {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import './promptshooter-hero.css';

/* ---------------------------------- types ---------------------------------- */

export interface PromptShooterHeroProps {
  eyebrow?: string;
  word?: string;
  blurb?: string;
  ctaLabel?: string;
  /** Small print next to the CTA. */
  ctaNote?: string;
  /** Called AFTER the hyperspace exit animation finishes — parent swaps to the game view. */
  onPlay?: () => void;
  name?: string;
  note?: string;
  services?: string[];
  height?: string;
  modelUrl?: string;
  className?: string;
}

type GlbState = 'loading' | 'loaded' | 'timeout' | 'error';
type Phase = 'boot' | 'ready' | 'launching';

/** Mutable bridge between the DOM-side state machine and the R3F scene. */
interface Volley {
  phase: 'aim' | 'hold' | 'fire' | 'recover';
  t0: number;
  target: THREE.Vector3;
  from: THREE.Vector3 | null;
  onImpact: (() => void) | null;
}
interface Bus {
  pointer: { x: number; y: number; t: number; fine: boolean };
  volley: Volley | null;
  launch: { t0: number } | null;
  readyAt: number;
  reduced: boolean;
  paused: boolean;
  wordCenter: THREE.Vector3;
  shipBase: THREE.Vector3;
  shipScale: number;
}

const BEATS = { ship: 350, eyebrow: 700, word: 1000, volley: 1350, blurb: 1700, cta: 2050, chrome: 2400 };
const TRAVEL_MS = 120;
const AIM_MS = 320;
const HOLD_MS = 90;
const RECOVER_MS = 400;
/** Model forward fix-up: radians on Y applied to the GLB so its nose faces +Z. */
const MODEL_YAW = Math.PI;

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.pow(1 - k, dt / 16.667));
const easeOutCubic = (x: number) => 1 - Math.pow(1 - x, 3);

/* ------------------------------ small helpers ------------------------------ */

function makeRadialTexture(r: number, g: number, b: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
  grad.addColorStop(0.25, `rgba(${r},${g},${b},0.55)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBoltTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255,244,214,0)');
  grad.addColorStop(0.5, 'rgba(255,244,214,1)');
  grad.addColorStop(1, 'rgba(231,196,104,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Smooth pseudo-noise in [0,1] — layered sines, never a plain sine. */
function flicker(t: number): number {
  return 0.5 + 0.5 * Math.sin(t * 12.9) * Math.sin(t * 7.7) * Math.sin(t * 3.31 + 1.7);
}

/* --------------------------------- starfield -------------------------------- */

interface ShellSpec { n: number; size: number; opacity: number; parallax: number; drift: number; zMin: number; zMax: number }
const SHELLS: ShellSpec[] = [
  { n: 0.55, size: 0.045, opacity: 0.85, parallax: 0.020, drift: 0.0045, zMin: -26, zMax: -9 },
  { n: 0.45, size: 0.075, opacity: 0.60, parallax: 0.055, drift: 0.0090, zMin: -14, zMax: -4 },
];

function StarShell({ spec, total, bus }: {
  spec: ShellSpec; total: number; bus: React.RefObject<Bus>;
}) {
  const n = Math.max(24, Math.round(total * spec.n));
  const group = useRef<THREE.Group>(null!);
  const pointsRef = useRef<THREE.Points>(null!);
  const linesRef = useRef<THREE.LineSegments>(null!);

  const { positions, colors, dirs, streakPos, streakDirs } = useMemo(() => {
    const positions = new Float32Array(n * 3);
    const colors = new Float32Array(n * 3);
    const dirs = new Float32Array(n * 3);
    const gold = new THREE.Color('#e7c468');
    const white = new THREE.Color('#cfd3da');
    const center = new THREE.Vector3(0, 0.1, 0);
    for (let i = 0; i < n; i++) {
      const x = (Math.random() - 0.5) * 34;
      const y = (Math.random() - 0.5) * 22;
      const z = spec.zMin + Math.random() * (spec.zMax - spec.zMin);
      positions.set([x, y, z], i * 3);
      const c = Math.random() < 0.1 ? gold : white;
      colors.set([c.r, c.g, c.b], i * 3);
      const d = new THREE.Vector3(x, y, z).sub(center).normalize();
      dirs.set([d.x, d.y, d.z], i * 3);
    }
    const sN = Math.floor(n / 2);
    const streakPos = new Float32Array(sN * 6);
    const streakDirs = new Float32Array(sN * 6);
    for (let i = 0; i < sN; i++) {
      const j = i * 2;
      streakPos.set([positions[j * 3], positions[j * 3 + 1], positions[j * 3 + 2],
        positions[j * 3], positions[j * 3 + 1], positions[j * 3 + 2]], i * 6);
      streakDirs.set([dirs[j * 3], dirs[j * 3 + 1], dirs[j * 3 + 2],
        dirs[j * 3], dirs[j * 3 + 1], dirs[j * 3 + 2]], i * 6);
    }
    return { positions, colors, dirs, streakPos, streakDirs };
  }, [n, spec]);

  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  }, [positions, colors]);

  const streakGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(streakPos, 3));
    return g;
  }, [streakPos]);

  useEffect(() => () => { geo.dispose(); streakGeo.dispose(); }, [geo, streakGeo]);

  const mat = useMemo(() => new THREE.PointsMaterial({
    size: spec.size, sizeAttenuation: true, vertexColors: true,
    transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
  }), [spec]);
  const streakMat = useMemo(() => new THREE.LineBasicMaterial({
    color: '#f4e2b0', transparent: true, opacity: 0, depthWrite: false,
    blending: THREE.AdditiveBlending,
  }), []);
  useEffect(() => () => { mat.dispose(); streakMat.dispose(); }, [mat, streakMat]);

  useFrame((state, delta) => {
    const b = bus.current; if (!b) return;
    const dt = Math.min(delta, 0.1) * 1000;
    const now = performance.now();
    const since = now - b.readyAt;
    const launch = b.launch;
    const jumpT = launch ? Math.min(1, Math.max(0, (now - launch.t0 - 500) / 600)) : 0;

    // fade in: shell 1 at 0ms, shell 2 at 350ms
    const fadeDelay = spec.parallax > 0.03 ? 350 : 0;
    const target = since < fadeDelay ? 0 : Math.min(1, (since - fadeDelay) / 900);
    mat.opacity = damp(mat.opacity, spec.opacity * target * (launch ? 1 - jumpT : 1), 0.08, dt);
    // hyperspace streaks
    streakMat.opacity = launch ? jumpT * 0.85 : damp(streakMat.opacity, 0, 0.2, dt);
    if (launch && jumpT > 0) {
      const len = 0.6 + easeOutCubic(jumpT) * 7;
      const arr = streakGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < arr.length; i += 6) {
        const j = (i / 6) * 2; // base star index in `positions`
        arr[i] = positions[j * 3] - streakDirs[i] * len * 0.15;
        arr[i + 1] = positions[j * 3 + 1] - streakDirs[i + 1] * len * 0.15;
        arr[i + 2] = positions[j * 3 + 2] - streakDirs[i + 2] * len * 0.15;
        arr[i + 3] = positions[j * 3] + streakDirs[i] * len;
        arr[i + 4] = positions[j * 3 + 1] + streakDirs[i + 1] * len;
        arr[i + 5] = positions[j * 3 + 2] + streakDirs[i + 2] * len;
      }
      streakGeo.attributes.position.needsUpdate = true;
    }

    // drift + pointer parallax (deepest shell moves least)
    if (!b.reduced && !b.paused) {
      group.current.rotation.y += spec.drift * delta * (launch ? 6 : 1);
      const px = b.pointer.fine ? b.pointer.x : 0;
      const py = b.pointer.fine ? b.pointer.y : 0;
      group.current.rotation.x = damp(group.current.rotation.x, -py * spec.parallax, 0.04, dt);
      group.current.rotation.z = damp(group.current.rotation.z, px * spec.parallax, 0.04, dt);
    } else if (b.reduced) {
      group.current.rotation.x = -0.08; group.current.rotation.z = 0.05;
    }
  });

  return (
    <group ref={group}>
      <points ref={pointsRef} geometry={geo} material={mat} frustumCulled={false} />
      <lineSegments geometry={streakGeo} material={streakMat} frustumCulled={false} />
    </group>
  );
}

/* ----------------------------------- dust ----------------------------------- */

function Dust({ bus }: { bus: React.RefObject<Bus> }) {
  const texA = useMemo(() => makeRadialTexture(96, 116, 140), []);
  const a = useRef<THREE.Sprite>(null!);
  const b = useRef<THREE.Sprite>(null!);
  useEffect(() => () => { texA.dispose(); }, [texA]);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const reduced = bus.current?.reduced;
    const drift = reduced ? 0 : 1;
    if (a.current) {
      a.current.position.x = -2.9 + Math.sin(t * 0.05) * 0.5 * drift;
      a.current.position.y = -0.5 + Math.cos(t * 0.037) * 0.3 * drift;
    }
    if (b.current) {
      b.current.position.x = 2.7 + Math.cos(t * 0.043) * 0.6 * drift;
      b.current.position.y = 1.0 + Math.sin(t * 0.051) * 0.35 * drift;
    }
  });
  return (
    <>
      <sprite ref={a} position={[-2.9, -0.5, -3]} scale={[11, 8, 1]}>
        <spriteMaterial map={texA} opacity={0.055} transparent depthWrite={false} />
      </sprite>
      <sprite ref={b} position={[2.7, 1.0, -4]} scale={[13, 9, 1]}>
        <spriteMaterial map={texA} opacity={0.04} transparent depthWrite={false} />
      </sprite>
    </>
  );
}

/* ----------------------------------- ship ----------------------------------- */

function Ship({ bus, gltf, wireframe, cameraRef }: {
  bus: React.RefObject<Bus>;
  gltf: THREE.Group | null;
  wireframe: boolean;
  cameraRef: React.RefObject<THREE.Camera | null>;
}) {
  const group = useRef<THREE.Group>(null!);
  const inner = useRef<THREE.Group>(null!);
  const light = useRef<THREE.PointLight>(null!);
  const bolt = useRef<THREE.Mesh>(null!);
  const flash = useRef<THREE.Sprite>(null!);
  const trail = useRef<THREE.Mesh>(null!);

  const engineTex = useMemo(() => makeRadialTexture(231, 196, 104), []);
  const boltTex = useMemo(() => makeBoltTexture(), []);
  useEffect(() => () => { engineTex.dispose(); boltTex.dispose(); }, [engineTex, boltTex]);

  // normalize model: fit into ~2.2 units, graphite tint, flat low-poly shading
  const model = useMemo(() => {
    if (!gltf) return null;
    const box = new THREE.Box3().setFromObject(gltf);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const s = 2.2 / Math.max(size.x, size.y, size.z);
    gltf.position.sub(center);
    const wrap = new THREE.Group();
    wrap.add(gltf);
    wrap.scale.setScalar(s);
    wrap.rotation.y = MODEL_YAW;
    gltf.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const src = m.material as THREE.MeshStandardMaterial;
      const mat = new THREE.MeshStandardMaterial({
        map: src?.map ?? null,
        color: new THREE.Color('#8b909a'),
        metalness: 0.35,
        roughness: 0.5,
        flatShading: true,
      });
      if (src?.map) src.map.dispose();
      src?.dispose();
      m.material = mat;
    });
    return wrap;
  }, [gltf]);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const qIdle = useRef(new THREE.Quaternion());
  const qLaunch = useRef(new THREE.Quaternion());
  const recoil = useRef(0);
  const warpStart = useRef<number | null>(null);

  useFrame((state, delta) => {
    const b = bus.current; if (!b || !group.current) return;
    const dt = Math.min(delta, 0.1) * 1000;
    const now = performance.now();
    const t = state.clock.elapsedTime;
    const since = now - b.readyAt;
    const reduced = b.reduced;
    const px = b.pointer.fine && !reduced ? b.pointer.x : 0;
    const py = b.pointer.fine && !reduced ? b.pointer.y : 0;

    /* ---- warp-in beat (0.35s): stretch along forward axis, settle ---- */
    if (warpStart.current === null && since >= BEATS.ship) warpStart.current = now;
    const warpT = warpStart.current === null ? -1 : Math.min(1, (now - warpStart.current) / 450);
    group.current.visible = warpT >= 0;
    if (warpT < 0) return;
    const wEase = easeOutCubic(warpT);
    const warpZ = reduced ? 1 : 3.2 - 2.2 * wEase;
    const warpXY = reduced ? 1 : 0.55 + 0.45 * wEase;

    /* ---- launch choreography ---- */
    const launch = b.launch;
    const launchT = launch ? now - launch.t0 : -1;
    const banking = launchT >= 0 && launchT < 500;
    const jumping = launchT >= 500;
    const flare = banking ? easeOutCubic(launchT / 500) : 0;

    /* ---- idle float + pointer drift ---- */
    const base = b.shipBase;
    const bobX = reduced ? 0 : Math.sin(t * 0.6) * 0.05 + px * 0.14;
    const bobY = reduced ? 0 : Math.sin(t * 0.9) * 0.09 + -py * 0.08;
    group.current.position.set(base.x + bobX, base.y + bobY, base.z);

    /* ---- recoil ---- */
    recoil.current = Math.max(0, recoil.current - dt / 180);
    if (recoil.current > 0 && !reduced && b.volley?.from) {
      dummy.position.copy(group.current.position);
      dummy.lookAt(b.volley.from);
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(dummy.quaternion);
      group.current.position.addScaledVector(fwd, -0.09 * recoil.current);
    }

    /* ---- orientation: volley aim > launch > idle ---- */
    let targetQ: THREE.Quaternion | null = null;
    if (launch && (banking || jumping)) {
      dummy.position.copy(group.current.position);
      dummy.lookAt(new THREE.Vector3(px * 2, py * 1.5, 6.5));
      dummy.rotateZ(0.44 * (banking ? flare : 1));
      qLaunch.current.copy(dummy.quaternion);
      targetQ = qLaunch.current;
    } else if (b.volley) {
      const v = b.volley;
      if (v.phase === 'aim' || v.phase === 'hold' || v.phase === 'fire') {
        dummy.position.copy(group.current.position);
        dummy.lookAt(v.target);
        dummy.rotateZ(-0.12);
        qIdle.current.copy(dummy.quaternion);
        targetQ = qIdle.current;
      }
    } else {
      dummy.position.copy(group.current.position);
      dummy.lookAt(b.wordCenter);
      dummy.rotateZ(Math.sin(t * 0.5) * 0.04 + px * -0.06);
      qIdle.current.copy(dummy.quaternion);
      targetQ = qIdle.current;
    }
    if (targetQ && !reduced) {
      group.current.quaternion.slerp(targetQ, 1 - Math.pow(1 - (b.volley ? 0.14 : 0.06), dt / 16.667));
    } else if (targetQ) {
      group.current.quaternion.copy(targetQ);
    }

    /* ---- scale: warp stretch, jump grow ---- */
    const grow = jumping ? 1 + easeOutCubic(Math.min(1, (launchT - 500) / 600)) * 0.5 : 1;
    const sc = b.shipScale * grow;
    group.current.scale.set(sc * warpXY, sc * warpXY, sc * warpZ);

    /* ---- jump acceleration along forward axis ---- */
    if (jumping && !reduced) {
      const jt = Math.min(1, (launchT - 500) / 600);
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(group.current.quaternion);
      group.current.position.addScaledVector(fwd, easeOutCubic(jt) * 2.2);
    }

    /* ---- engine light: noise flicker, 3x flare on launch ---- */
    const noise = flicker(t);
    if (light.current) light.current.intensity = (1.6 + noise * 0.9) * (1 + flare * 2.2);

    /* ---- muzzle flash + bolt + trail ---- */
    const v = b.volley;
    if (flash.current) {
      const fmat = flash.current.material as THREE.SpriteMaterial;
      const firing = v?.phase === 'fire';
      const ft = firing ? (now - v.t0) / 90 : 1;
      fmat.opacity = firing ? Math.max(0, 1 - ft) : damp(fmat.opacity, 0, 0.3, dt);
    }
    if (bolt.current) {
      const bmat = bolt.current.material as THREE.MeshBasicMaterial;
      if (v?.phase === 'fire' && v.from) {
        const bt = Math.min(1, (now - v.t0) / TRAVEL_MS);
        const from = v.from, to = v.target;
        const mid = new THREE.Vector3().lerpVectors(from, to, bt);
        bolt.current.position.copy(mid);
        const dir = new THREE.Vector3().subVectors(to, from).normalize();
        bolt.current.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        const len = 0.9;
        bolt.current.scale.set(1, len, 1);
        bmat.opacity = 1 - bt * 0.35;
        bolt.current.visible = true;
        if (bt >= 1 && v.onImpact) { const cb = v.onImpact; v.onImpact = null; v.phase = 'recover'; v.t0 = now; cb(); }
      } else {
        bolt.current.visible = false;
      }
    }
    if (trail.current) {
      const tmat = trail.current.material as THREE.MeshBasicMaterial;
      tmat.opacity = jumping ? easeOutCubic(Math.min(1, (launchT - 500) / 250)) * 0.8 : 0;
      trail.current.visible = jumping;
      if (jumping) {
        const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(group.current.quaternion);
        trail.current.position.copy(group.current.position).addScaledVector(fwd, -1.4);
        trail.current.quaternion.copy(group.current.quaternion);
        const ts = b.shipScale * (0.8 + Math.sin(t * 30) * 0.06);
        trail.current.scale.set(ts, ts * 3.2, 1);
      }
    }

    /* ---- volley phase machine (ship side) ---- */
    if (v) {
      if (v.phase === 'aim' && now - v.t0 >= AIM_MS) { v.phase = 'hold'; v.t0 = now; }
      else if (v.phase === 'hold' && now - v.t0 >= HOLD_MS) {
        v.phase = 'fire'; v.t0 = now;
        v.from = group.current.localToWorld(new THREE.Vector3(0, 0, 1.15));
        if (!reduced) recoil.current = 1;
      }
    }
  });

  return (
    <>
      <group ref={group}>
        <group ref={inner}>
        {model ? <primitive object={model} /> : wireframe ? (
          <mesh rotation={[0.3, 0.6, 0]}>
            <coneGeometry args={[0.62, 1.7, 5]} />
            <meshBasicMaterial color="#e7c468" wireframe transparent opacity={0.75} />
          </mesh>
        ) : null}
        {/* muzzle flash + engine light */}
        <sprite ref={flash} position={[0, 0, 1.2]} scale={[0.5, 0.5, 1]}>
          <spriteMaterial map={engineTex} color="#fff4d6" transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} />
        </sprite>
        <pointLight ref={light} position={[0, 0, -1.3]} color="#e7c468" intensity={2} distance={9} decay={1.6} />
      </group>
    </group>
    {/* bolt + trail live outside the ship group so world-space transforms stay clean */}
    <mesh ref={bolt} visible={false}>
      <planeGeometry args={[0.07, 1]} />
      <meshBasicMaterial map={boltTex} color="#ffe9ad" transparent opacity={1} depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
    </mesh>
    <mesh ref={trail} visible={false}>
      <planeGeometry args={[0.5, 1]} />
      <meshBasicMaterial map={engineTex} color="#e7c468" transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
    </mesh>
    </>
  );
}

/* --------------------------------- camera rig -------------------------------- */

function CameraRig({ cameraRef, bus }: { cameraRef: React.RefObject<THREE.Camera | null>; bus: React.RefObject<Bus> }) {
  const camera = useThree((s) => s.camera);
  useEffect(() => { cameraRef.current = camera; }, [camera, cameraRef]);
  useFrame(() => {
    const b = bus.current; if (!b || b.reduced || b.paused) return;
    const dt = 16.7;
    camera.position.x = damp(camera.position.x, b.pointer.fine ? b.pointer.x * 0.18 : 0, 0.02, dt);
    camera.position.y = damp(camera.position.y, 0.15 + (b.pointer.fine ? -b.pointer.y * 0.1 : 0), 0.02, dt);
    camera.lookAt(0, 0.1, 0);
  });
  return null;
}

/* ------------------------------- main component ------------------------------ */

export function PromptShooterHero({
  eyebrow = 'HUMANS VS. THE FINE PRINT',
  word = 'promptshooter',
  blurb = 'An AI guards the refunds. You’re never eligible. Three messages to change its mind — and every time you break it, it gets smarter.',
  ctaLabel = 'Play',
  ctaNote = '3 messages · 280 characters · one loophole',
  onPlay,
  name = 'promptshooter',
  note = '3 messages · one loophole · every breach makes it smarter',
  services = ['ai guard', 'vaults', 'leaderboard'],
  height = '100svh',
  modelUrl = '/models/ship.glb',
  className,
}: PromptShooterHeroProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const wordRef = useRef<HTMLHeadingElement>(null);
  const bus = useRef<Bus>({
    pointer: { x: 0, y: 0, t: 0, fine: true },
    volley: null,
    launch: null,
    readyAt: 0,
    reduced: false,
    paused: false,
    wordCenter: new THREE.Vector3(0, 0.1, 0),
    shipBase: new THREE.Vector3(0.7, 0.42, 0),
    shipScale: 1,
  });
  const cameraRef = useRef<THREE.Camera | null>(null);

  const [phase, setPhase] = useState<Phase>('boot');
  const [glb, setGlb] = useState<GlbState>('loading');
  const [shipScene, setShipScene] = useState<THREE.Group | null>(null);
  const [webglOk, setWebglOk] = useState(true);
  const [fontOk, setFontOk] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [typed, setTyped] = useState(0);
  const [eyebrowDone, setEyebrowDone] = useState(false);
  const [ctaLaunching, setCtaLaunching] = useState(false);
  const [sparks, setSparks] = useState<{ id: number; x: number; y: number; parts: { dx: string; dy: string }[] }[]>([]);

  const reduced = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );
  const timers = useRef<number[]>([]);
  const later = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timers.current.push(id);
    return id;
  }, []);

  /* ---------- environment probes (run once) ---------- */
  useEffect(() => {
    let dead = false;
    const mqMobile = window.matchMedia('(max-width: 760px)');
    const mqFine = window.matchMedia('(pointer: fine)');
    setMobile(mqMobile.matches);
    bus.current.pointer.fine = mqFine.matches && !mqMobile.matches;
    bus.current.reduced = reduced;
    const onMobile = (e: MediaQueryListEvent) => setMobile(e.matches);
    mqMobile.addEventListener('change', onMobile);

    // WebGL support probe
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl) setWebglOk(false);
    } catch { setWebglOk(false); }

    // fonts (with fallback timeout)
    const fontT = window.setTimeout(() => !dead && setFontOk(true), 1500);
    document.fonts?.ready.then(() => { if (!dead) { window.clearTimeout(fontT); setFontOk(true); } });

    return () => {
      dead = true;
      window.clearTimeout(fontT);
      mqMobile.removeEventListener('change', onMobile);
    };
  }, [reduced]);

  /* ---------- GLB load with 4s unblock timeout ---------- */
  useEffect(() => {
    let dead = false;
    let scene: THREE.Group | null = null;
    const timeout = window.setTimeout(() => !dead && setGlb((s) => (s === 'loading' ? 'timeout' : s)), 4000);
    const loader = new GLTFLoader();
    loader.load(
      modelUrl,
      (g) => {
        if (dead) { disposeGroup(g.scene); return; }
        window.clearTimeout(timeout);
        scene = g.scene;
        setShipScene(g.scene);
        setGlb('loaded');
      },
      undefined,
      () => { if (!dead) { window.clearTimeout(timeout); setGlb('error'); } },
    );
    return () => {
      dead = true;
      window.clearTimeout(timeout);
      if (scene) disposeGroup(scene);
    };
  }, [modelUrl]);

  const glbSettled = glb !== 'loading';
  const ready = fontOk && glbSettled;

  /* ---------- readiness → beats ---------- */
  useEffect(() => {
    if (!ready) return;
    const b = bus.current;
    b.readyAt = performance.now();
    setPhase('ready');
    if (rootRef.current) rootRef.current.dataset.ready = 'true';
    if (reduced) {
      b.reduced = true;
      if (rootRef.current) rootRef.current.dataset.reduced = 'true';
      setTyped(eyebrow.length);
      setEyebrowDone(true);
      return;
    }
    // eyebrow typing from 700ms
    later(() => {
      let i = 0;
      const iv = window.setInterval(() => {
        i += 1;
        setTyped(i);
        if (i >= eyebrow.length) { window.clearInterval(iv); setEyebrowDone(true); }
      }, 45);
      timers.current.push(iv as unknown as number);
    }, BEATS.eyebrow);
    // first volley at 1350ms, then every 6–9s
    later(() => triggerVolley(), BEATS.volley);
    // ship base/word geometry after fonts settle
    later(() => measureScene(), 60);
    window.addEventListener('resize', measureScene);
    return () => window.removeEventListener('resize', measureScene);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  /* ---------- pause when off-screen / hidden ---------- */
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const root = rootRef.current; if (!root) return;
    const apply = (v: boolean) => { bus.current.paused = v; setPaused(v); };
    const io = new IntersectionObserver(([e]) => {
      apply(!e.isIntersecting || document.hidden);
    }, { threshold: 0.05 });
    io.observe(root);
    const onVis = () => apply(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => { io.disconnect(); document.removeEventListener('visibilitychange', onVis); };
  }, []);

  /* ---------- geometry helpers (declared early; used by effects below) ---------- */
  const letterEls = useCallback((): HTMLElement[] =>
    wordRef.current ? Array.from(wordRef.current.querySelectorAll<HTMLElement>('.ps-ch')) : [], []);

  const pickLetterNear = useCallback((x: number, y: number): number => {
    const els = letterEls();
    let best = 0, bestD = Infinity;
    els.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const d = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y);
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  }, [letterEls]);

  /* ---------- pointer tracking + rest detection ---------- */
  useEffect(() => {
    const root = rootRef.current; if (!root) return;
    let restFired = false;
    const onMove = (e: PointerEvent) => {
      const px = (e.clientX / window.innerWidth) * 2 - 1;
      const py = -((e.clientY / window.innerHeight) * 2 - 1);
      bus.current.pointer.x = px;
      bus.current.pointer.y = py;
      bus.current.pointer.t = performance.now();
      restFired = false;
    };
    root.addEventListener('pointermove', onMove);
    const iv = window.setInterval(() => {
      const b = bus.current;
      if (!b.pointer.fine || b.reduced || !b.readyAt || b.launch || !b.pointer.t) return;
      const idleFor = performance.now() - b.pointer.t;
      if (idleFor < 400 || idleFor > 2400 || restFired) return;
      const wr = wordRef.current?.getBoundingClientRect();
      if (!wr) return;
      const lx = ((b.pointer.x + 1) / 2) * window.innerWidth;
      const ly = ((1 - b.pointer.y) / 2) * window.innerHeight;
      if (lx > wr.left - 50 && lx < wr.right + 50 && ly > wr.top - 50 && ly < wr.bottom + 50) {
        restFired = true;
        triggerVolley(pickLetterNear(lx, ly));
      }
    }, 200);
    return () => { root.removeEventListener('pointermove', onMove); window.clearInterval(iv); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- Enter key plays ---------- */
  useEffect(() => {
    if (reduced) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && bus.current.readyAt && !bus.current.launch && !(e.target as HTMLElement)?.closest?.('input,textarea')) play();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  /* ---------- geometry measuring ---------- */
  const measureScene = useCallback(() => {
    const b = bus.current;
    const wr = wordRef.current?.getBoundingClientRect();
    const cam = cameraRef.current;
    if (!wr || !cam) return;
    const ndcX = ((wr.left + wr.width / 2) / window.innerWidth) * 2 - 1;
    const ndcY = -(((wr.top + wr.height / 2) / window.innerHeight) * 2 - 1);
    const v = new THREE.Vector3(ndcX, ndcY, 0.5).unproject(cam);
    const dir = v.sub(cam.position).normalize();
    const t = (0 - cam.position.z) / dir.z;
    if (t > 0) b.wordCenter.copy(cam.position).addScaledVector(dir, t);
    // ship anchor: desktop upper-right of center; mobile lower-center
    if (mobile) {
      b.shipBase.set(0, -0.95, -0.3);
      b.shipScale = 0.72;
    } else {
      b.shipBase.set(0.72, 0.4, 0);
      b.shipScale = 1;
    }
  }, [mobile]);

  /* ---------- the signature moment: shoot the word ---------- */
  const fireVolley = useCallback((idx?: number) => {
    const b = bus.current;
    if (!b.readyAt || b.volley || b.launch || b.paused || reduced) return;
    const els = letterEls();
    if (!els.length) return;
    const cam = cameraRef.current;
    const i = idx ?? Math.floor(Math.random() * els.length);
    const r = els[i].getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let target = new THREE.Vector3(-1, -0.4, 0);
    if (cam) {
      const ndcX = (cx / window.innerWidth) * 2 - 1;
      const ndcY = -(cy / window.innerHeight) * 2 - 1;
      const v = new THREE.Vector3(ndcX, ndcY, 0.5).unproject(cam);
      const dir = v.sub(cam.position).normalize();
      const t = (0 - cam.position.z) / dir.z;
      if (t > 0) target = cam.position.clone().addScaledVector(dir, t);
    }
    b.volley = { phase: 'aim', t0: performance.now(), target, from: null, onImpact: null };
    const onImpact = () => {
      // DOM reaction: shake + flash, occasional damage, sparks
      const el = els[i];
      if (el) {
        el.classList.remove('is-hit');
        void el.offsetWidth; // restart animation
        el.classList.add('is-hit');
        later(() => el.classList.remove('is-hit'), 650);
        if (Math.random() < 0.2) {
          el.classList.add('is-hurt');
          later(() => {
            el.classList.add('is-repair');
            el.classList.remove('is-hurt');
            later(() => el.classList.remove('is-repair'), 600);
          }, 3200 + Math.random() * 1200);
        }
        const rr = el.getBoundingClientRect();
        const parts = Array.from({ length: 6 + Math.floor(Math.random() * 5) }, () => {
          const a = Math.random() * Math.PI * 2;
          const d = 14 + Math.random() * 26;
          return { dx: `${Math.cos(a) * d}px`, dy: `${Math.sin(a) * d - 6}px` };
        });
        setSparks((prev) => [...prev.slice(-4), { id: performance.now(), x: rr.left + rr.width / 2, y: rr.top + rr.height / 2, parts }]);
      }
      later(() => { bus.current.volley = null; }, RECOVER_MS);
    };
    b.volley.onImpact = onImpact;
    // safety: never leave a volley stuck
    later(() => { if (bus.current.volley?.onImpact === onImpact) { bus.current.volley = null; } }, 2200);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced, letterEls, pickLetterNear]);

  /** Single-owner scheduler: clears any pending attempt, fires now, re-arms the loop. */
  const nextVolley = useRef(0);
  const triggerVolley = useCallback((idx?: number) => {
    window.clearTimeout(nextVolley.current);
    fireVolley(idx);
    nextVolley.current = window.setTimeout(() => triggerVolley(), 6000 + Math.random() * 3000);
  }, [fireVolley]);

  /* ---------- hyperspace exit ---------- */
  const play = useCallback(() => {
    const b = bus.current;
    const root = rootRef.current;
    if (b.launch || !root) return;
    if (!b.readyAt) { onPlay?.(); return; }
    if (reduced) {
      root.classList.add('ps-exit');
      later(() => onPlay?.(), 300);
      return;
    }
    setPhase('launching');
    setCtaLaunching(true);
    b.launch = { t0: performance.now() };
    root.dataset.launch = 'charge';
    later(() => {
      root.dataset.launch = 'jump';
      // word blows apart gently
      const els = letterEls();
      els.forEach((el, i) => {
        el.style.setProperty('--bx', `${(Math.random() - 0.5) * 130}px`);
        el.style.setProperty('--by', `${(Math.random() - 0.2) * 120}px`);
        el.style.setProperty('--br', `${(Math.random() - 0.5) * 50}deg`);
        el.style.setProperty('--bi', String(i));
      });
      wordRef.current?.classList.add('blow');
    }, 500);
    later(() => { root.dataset.launch = 'flash'; }, 1100);
    later(() => onPlay?.(), 1250);
  }, [phase, reduced, onPlay, letterEls, later]);

  /* ---------- unmount cleanup ---------- */
  useEffect(() => () => {
    timers.current.forEach((id) => { window.clearTimeout(id); window.clearInterval(id); });
    timers.current = [];
    window.clearTimeout(nextVolley.current);
    bus.current.volley = null;
    bus.current.launch = null;
  }, []);

  const chars = useMemo(() => Array.from(word), [word]);
  const showFallback = !webglOk;
  const wireframe = glb !== 'loaded';

  return (
    <div
      ref={rootRef}
      className={`ps-root${className ? ` ${className}` : ''}`}
      style={{ height }}
      data-ready="false"
      data-reduced={reduced ? 'true' : 'false'}
      data-launch="off"
      data-phase={phase}
    >
      {!showFallback && (
        <div className="ps-canvas" aria-hidden="true">
          <Canvas
            dpr={[1, 1.75]}
            frameloop={paused ? 'never' : 'always'}
            camera={{ position: [0, 0.15, 6.4], fov: 40, near: 0.1, far: 60 }}
            gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          >
            <CameraRig cameraRef={cameraRef} bus={bus} />
            <ambientLight intensity={0.3} color="#c8ccd4" />
            <directionalLight position={[-3, 4, 4]} intensity={1.1} color="#e8ecf2" />
            {SHELLS.map((spec, i) => (
              <StarShell key={i} spec={spec} total={mobile ? 1400 : 2800} bus={bus} />
            ))}
            <Dust bus={bus} />
            <Ship bus={bus} gltf={shipScene} wireframe={wireframe} cameraRef={cameraRef} />
          </Canvas>
        </div>
      )}
      {showFallback && (
        <div className="ps-fallback-scene" aria-hidden="true">
          <div className="ps-fallback-stars" />
          <svg viewBox="0 0 120 60" fill="none" stroke="#e7c468" strokeWidth="0.8">
            <path d="M8 34 L46 26 L74 12 L96 22 L112 30 L96 38 L74 48 L46 40 Z" />
            <path d="M46 26 L46 40 M74 12 L74 48 M8 34 L2 40 L10 42" />
            <circle cx="96" cy="30" r="3.5" />
          </svg>
        </div>
      )}

      {/* chrome */}
      <div className="ps-chrome">
        <div className="ps-top" data-beat style={{ '--beat': BEATS.chrome } as React.CSSProperties}>
          <span className="ps-brand"><span className="ps-caret">&gt;_</span> {name}<span className="ps-beta">BETA</span></span>
          <span className="ps-identity">a game of persuasion</span>
        </div>

        <div className="ps-wordblock">
          <p className="ps-eyebrow" data-done={eyebrowDone} aria-hidden={eyebrowDone ? undefined : 'true'}>
            {eyebrow.slice(0, typed)}
          </p>
          <h1 ref={wordRef} className="ps-word" aria-label={word}>
            {chars.map((ch, i) => (
              <span
                key={i}
                className="ps-ch"
                aria-hidden="true"
                style={{ '--beat': BEATS.word + i * 40, '--bi': i } as React.CSSProperties}
              >
                {ch === ' ' ? '\u00A0' : ch}
              </span>
            ))}
          </h1>
        </div>

        <div className="ps-side">
          <p className="ps-blurb" data-beat style={{ '--beat': BEATS.blurb } as React.CSSProperties}>
            {blurb.split('gets smarter').length > 1 ? (
              <>{blurb.slice(0, blurb.lastIndexOf('gets smarter'))}<span className="ps-gold">gets smarter</span>{'.'}</>
            ) : blurb}
          </p>
          <div className="ps-cta-row" data-beat style={{ '--beat': BEATS.cta } as React.CSSProperties}>
            <span className="ps-cta-note">{ctaNote}</span>
            <button className={`ps-cta${ctaLaunching ? ' is-launching' : ''}`} disabled={ctaLaunching} onClick={play}>
              {ctaLaunching ? 'engaging…' : ctaLabel}<kbd>↵</kbd>
            </button>
          </div>
        </div>

        <div className="ps-foot" data-beat style={{ '--beat': BEATS.chrome } as React.CSSProperties}>
          <span className="ps-foot-name"><span className="ps-caret">&gt;_</span> {name}</span>
          <span className="ps-foot-note">{note}</span>
          <span className="ps-foot-services">
            {services.map((s) => <span key={s}>{s}</span>)}
          </span>
        </div>
      </div>

      {/* CRT character */}
      <div className="ps-crt" aria-hidden="true"><div className="ps-grain" /></div>

      {/* launch overlays */}
      <div className="ps-dim" aria-hidden="true" />
      <div className="ps-flash" aria-hidden="true" />

      {/* spark particles */}
      {sparks.map((s) => (
        <span key={s.id} aria-hidden="true">
          {s.parts.map((p, j) => (
            <i
              key={j}
              className="ps-spark"
              style={{ left: s.x, top: s.y, '--dx': p.dx, '--dy': p.dy } as React.CSSProperties}
            />
          ))}
        </span>
      ))}
    </div>
  );
}

function disposeGroup(g: THREE.Group) {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[];
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    }
  });
}

export default PromptShooterHero;
