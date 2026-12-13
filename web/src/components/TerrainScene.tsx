import { OrbitControls, PerformanceMonitor } from '@react-three/drei'
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import type { Meta } from '../lib/api'

export const EXAG = 3.2 // vertical exaggeration
const HOME_POS = new THREE.Vector3(-30, 92, 118)
const HOME_TARGET = new THREE.Vector3(-26, -4, 4)
const MAP_POS = new THREE.Vector3(-16, 150, 0.001)
const MAP_TARGET = new THREE.Vector3(-16, 0, 0)

export interface Heightmap { w: number; h: number; data: Float32Array; max: number }

export async function loadHeightmap(meta: Meta): Promise<Heightmap> {
  const buf = await (await fetch(`/data/${meta.heightmap.file}`)).arrayBuffer()
  const u = new Uint16Array(buf)
  const data = new Float32Array(u.length)
  for (let i = 0; i < u.length; i++) data[i] = (u[i] / 65535) * meta.heightmap.max
  return { w: meta.heightmap.width, h: meta.heightmap.height, data, max: meta.heightmap.max }
}

/** Shader patch: the texture's flat grey sea (height ~0 m, no colour) becomes a soft sea blue that sits in the sky palette. */
function tintSea(s: { vertexShader: string; fragmentShader: string }) {
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nvarying float vH;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvH = position.y;')
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vH;')
    .replace('#include <map_fragment>', `#include <map_fragment>
      {
        float mx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
        float mn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        float sea = 1.0 - smoothstep(0.0005, 0.004, vH);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.79, 1.0), sea * 0.95);
      }`)
}

/** Raster (row, col) in 30 m pixels -> world coordinates (km, x east, z south). */
export function worldOf(meta: Meta, row: number, col: number, elev = 0): THREE.Vector3 {
  const wkm = (meta.width * meta.resolution_m) / 1000
  const hkm = (meta.height * meta.resolution_m) / 1000
  return new THREE.Vector3((col / meta.width - 0.5) * wkm, (elev / 1000) * EXAG, (row / meta.height - 0.5) * hkm)
}

export function sampleHeight(meta: Meta, hm: Heightmap, row: number, col: number): number {
  const f = meta.heightmap.factor
  const r = Math.min(hm.h - 1.001, Math.max(0, row / f - 0.5))
  const c = Math.min(hm.w - 1.001, Math.max(0, col / f - 0.5))
  const r0 = Math.floor(r)
  const c0 = Math.floor(c)
  const fr = r - r0
  const fc = c - c0
  const at = (i: number, j: number) => hm.data[i * hm.w + j]
  return at(r0, c0) * (1 - fr) * (1 - fc) + at(r0, c0 + 1) * (1 - fr) * fc + at(r0 + 1, c0) * fr * (1 - fc) + at(r0 + 1, c0 + 1) * fr * fc
}

/** Where a ray meets the terrain: march along the heightfield, then refine. Far cheaper than testing ~600k triangles. */
function pickTerrain(ray: THREE.Ray, meta: Meta, hm: Heightmap): THREE.Vector3 | null {
  const wkm = (meta.width * meta.resolution_m) / 1000
  const hkm = (meta.height * meta.resolution_m) / 1000
  const top = (hm.max / 1000) * EXAG + 0.01
  const o = ray.origin, d = ray.direction
  if (d.y >= 0) return null
  const t0 = Math.max(0, (top - o.y) / d.y)
  const t1 = (-0.02 - o.y) / d.y
  const p = new THREE.Vector3()
  const below = (t: number) => {
    ray.at(t, p)
    const col = (p.x / wkm + 0.5) * meta.width
    const row = (p.z / hkm + 0.5) * meta.height
    if (col < 0 || row < 0 || col >= meta.width || row >= meta.height) return false
    return p.y <= (sampleHeight(meta, hm, row, col) / 1000) * EXAG
  }
  const step = 0.12
  let prev = t0
  for (let t = t0; t <= t1; t += step) {
    if (below(t)) {
      let a = prev, b = t
      for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (below(m)) b = m; else a = m }
      ray.at(b, p)
      return p.clone()
    }
    prev = t
  }
  return null
}

function Terrain({ meta, hm, onHover, onPick }: {
  meta: Meta; hm: Heightmap
  onHover?: (p: { row: number; col: number; elev: number } | null) => void
  onPick?: (p: { row: number; col: number }) => void
}) {
  const tex = useLoader(THREE.TextureLoader, `/data/${meta.overview.file}`)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  const geom = useMemo(() => {
    const wkm = (meta.width * meta.resolution_m) / 1000
    const hkm = (meta.height * meta.resolution_m) / 1000
    const g = new THREE.PlaneGeometry(wkm, hkm, hm.w - 1, hm.h - 1)
    const pos = g.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) pos.setZ(i, (hm.data[i] / 1000) * EXAG)
    g.computeVertexNormals()
    g.rotateX(-Math.PI / 2)
    return g
  }, [meta, hm])
  const { camera, gl } = useThree()
  const cb = useRef({ onHover, onPick })
  cb.current = { onHover, onPick }

  // Picking with native listeners: at most one heightfield query per animation frame, none while dragging.
  useEffect(() => {
    const el = gl.domElement
    const rc = new THREE.Raycaster()
    const ndc = new THREE.Vector2()
    const wkm = (meta.width * meta.resolution_m) / 1000
    const hkm = (meta.height * meta.resolution_m) / 1000
    const toPx = (p: THREE.Vector3) => ({ row: (p.z / hkm + 0.5) * meta.height, col: (p.x / wkm + 0.5) * meta.width })
    const pick = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      rc.setFromCamera(ndc, camera)
      return pickTerrain(rc.ray, meta, hm)
    }
    let raf = 0
    let last: PointerEvent | null = null
    let down: { x: number; y: number } | null = null
    let hovering = false
    const move = (e: PointerEvent) => {
      if (!cb.current.onHover || e.buttons) return
      last = e
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        const p = last && pick(last)
        if (p) { const { row, col } = toPx(p); hovering = true; cb.current.onHover?.({ row, col, elev: sampleHeight(meta, hm, row, col) }) }
        else if (hovering) { hovering = false; cb.current.onHover?.(null) }
      })
    }
    const leave = () => { if (hovering) { hovering = false; cb.current.onHover?.(null) } }
    const pd = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY } }
    const pu = (e: PointerEvent) => {
      if (down && cb.current.onPick && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) {
        const p = pick(e)
        if (p) cb.current.onPick(toPx(p))
      }
      down = null
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerleave', leave)
    el.addEventListener('pointerdown', pd)
    el.addEventListener('pointerup', pu)
    return () => {
      cancelAnimationFrame(raf)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerleave', leave)
      el.removeEventListener('pointerdown', pd)
      el.removeEventListener('pointerup', pu)
    }
  }, [gl, camera, meta, hm])

  return (
    <mesh geometry={geom} raycast={() => null}>
      <meshStandardMaterial map={tex} roughness={0.95} metalness={0} onBeforeCompile={tintSea} />
    </mesh>
  )
}
function Drape({ meta, hm, path, color, width = 2, lift = 0.08, opacity = 1, progress = 1 }: {
  meta: Meta; hm: Heightmap; path: [number, number][]; color: string; width?: number; lift?: number; opacity?: number; progress?: number
}) {
  const line = useMemo(() => {
    const pts: THREE.Vector3[] = []
    for (let i = 0; i < path.length - 1; i++) {
      const [r0, c0] = path[i]
      const [r1, c1] = path[i + 1]
      const steps = Math.max(1, Math.ceil(Math.hypot(r1 - r0, c1 - c0) / 6))
      for (let s = 0; s <= steps; s++) {
        const r = r0 + ((r1 - r0) * s) / steps
        const c = c0 + ((c1 - c0) * s) / steps
        const v = worldOf(meta, r, c, sampleHeight(meta, hm, r, c))
        v.y += lift
        pts.push(v)
      }
    }
    const g = new THREE.BufferGeometry().setFromPoints(pts)
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity, linewidth: width, depthTest: true })
    return { obj: new THREE.Line(g, mat), n: pts.length }
  }, [meta, hm, path, color, width, opacity, lift])
  useEffect(() => { line.obj.geometry.setDrawRange(0, Math.max(2, Math.round(line.n * progress))) }, [line, progress])
  return <primitive object={line.obj} />
}

function ProfileRibbon({ meta, hm, start, heading, samples }: {
  meta: Meta; hm: Heightmap; start: [number, number]; heading: number; samples?: number
}) {
  const N = samples ?? meta.profile.samples
  const geom = useMemo(() => {
    const th = (heading * Math.PI) / 4
    const sp = meta.profile.spacing_m / meta.resolution_m
    const top: THREE.Vector3[] = []
    for (let i = 0; i < N; i++) {
      const r = start[0] + i * sp * Math.sin(th)
      const c = start[1] + i * sp * Math.cos(th)
      top.push(worldOf(meta, r, c, sampleHeight(meta, hm, r, c)))
    }
    const verts: number[] = []
    const idx: number[] = []
    top.forEach((p, i) => {
      verts.push(p.x, p.y + 0.05, p.z, p.x, p.y + 1.6, p.z)
      if (i > 0) {
        const a = (i - 1) * 2
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      }
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
    const alpha: number[] = []
    top.forEach(() => alpha.push(0.85, 0.1))
    g.setAttribute('alpha', new THREE.Float32BufferAttribute(alpha, 1))
    g.setIndex(idx)
    return { g, top }
  }, [meta, hm, start, heading, N])
  const mat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { color: { value: new THREE.Color('#ffffff') } },
    vertexShader: 'attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 color; varying float vA; void main(){ gl_FragColor = vec4(color, vA); }',
  }), [])
  const line = useMemo(() => {
    const g = new THREE.BufferGeometry().setFromPoints(geom.top.map((p) => p.clone().setY(p.y + 0.06)))
    return new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#5b8fc7' }))
  }, [geom])
  // draw-in animation runs inside the render loop, so it never re-renders the React tree
  const t0 = useRef(0)
  useEffect(() => { t0.current = performance.now() }, [geom])
  useFrame(() => {
    const p = Math.min(1, (performance.now() - t0.current) / 900)
    const e = 1 - Math.pow(1 - p, 3)
    geom.g.setDrawRange(0, Math.max(0, Math.round((N - 1) * e)) * 6)
    line.geometry.setDrawRange(0, Math.max(2, Math.round(N * e)))
  })
  return (
    <group>
      <mesh geometry={geom.g} material={mat} />
      <primitive object={line} />
    </group>
  )
}

export interface Pin { key: string; row: number; col: number; color: string; size?: number }

/** A map pin standing on the terrain: thin stem and a ball head, dropping in when it appears. */
function PinMark({ meta, hm, pin, delay }: { meta: Meta; hm: Heightmap; pin: Pin; delay: number }) {
  const ref = useRef<THREE.Group>(null)
  const t0 = useRef(performance.now() + delay)
  const base = useMemo(() => worldOf(meta, pin.row, pin.col, sampleHeight(meta, hm, pin.row, pin.col)), [meta, hm, pin.row, pin.col])
  const s = pin.size ?? 1
  useFrame(() => {
    if (!ref.current) return
    const p = Math.max(0, Math.min(1, (performance.now() - t0.current) / 650))
    const e = p === 0 ? 0 : 1 - Math.pow(2, -10 * p) * Math.cos(p * 9)  // springy drop
    ref.current.scale.set(1, Math.max(0.001, e), 1)
    ref.current.visible = p > 0
  })
  return (
    <group ref={ref} position={base}>
      <mesh position={[0, 2.2 * s, 0]}>
        <cylinderGeometry args={[0.06 * s, 0.06 * s, 4.4 * s, 6]} />
        <meshBasicMaterial color={pin.color} />
      </mesh>
      <mesh position={[0, 4.6 * s, 0]}>
        <sphereGeometry args={[0.55 * s, 20, 14]} />
        <meshStandardMaterial color={pin.color} roughness={0.35} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.08, 0]}>
        <ringGeometry args={[0.35 * s, 0.6 * s, 28]} />
        <meshBasicMaterial color={pin.color} transparent opacity={0.6} />
      </mesh>
    </group>
  )
}

/** A small aircraft that flies the profile line at constant altitude, with a radar beam down to the ground. */
/** Flight time for a line of n samples: 1.7 s for one 3.8 km profile, a little longer for longer flights. */
export const flightMs = (n: number) => 1700 + Math.max(0, n - 64) * 8

function Plane({ meta, hm, start, heading, samples }: { meta: Meta; hm: Heightmap; start: [number, number]; heading: number; samples?: number }) {
  const N = samples ?? meta.profile.samples
  const path = useMemo(() => {
    const th = (heading * Math.PI) / 4
    const sp = meta.profile.spacing_m / meta.resolution_m
    const pts: THREE.Vector3[] = []
    for (let i = 0; i < N; i++) {
      const r = start[0] + i * sp * Math.sin(th)
      const c = start[1] + i * sp * Math.cos(th)
      pts.push(worldOf(meta, r, c, sampleHeight(meta, hm, r, c)))
    }
    return { ground: pts, alt: Math.max(...pts.map((p) => p.y)) + 4 }
  }, [meta, hm, start, heading, N])
  const body = useRef<THREE.Group>(null)
  const beam = useRef<THREE.Mesh>(null)
  const t0 = useRef(performance.now())
  useFrame(() => {
    const g = body.current, b = beam.current
    if (!g || !b) return
    const n = path.ground.length
    // fly the line, then carry on a little past its end
    const p = Math.min(1.25, (performance.now() - t0.current) / flightMs(N))
    const f = Math.min(n - 1, p * (n - 1))
    const i = Math.min(n - 2, Math.floor(f)), k = f - i
    const a = path.ground[i], c = path.ground[i + 1]
    const over = Math.max(0, p - 1) * (n - 1)
    const x = a.x + (c.x - a.x) * (k + over), z = a.z + (c.z - a.z) * (k + over)
    const gy = a.y + (c.y - a.y) * Math.min(1, k)
    g.position.set(x, path.alt, z)
    g.lookAt(x + (c.x - a.x), path.alt, z + (c.z - a.z))
    b.visible = p <= 1
    b.scale.set(1, Math.max(0.01, path.alt - gy), 1)
    b.position.set(x, (path.alt + gy) / 2, z)
  })
  return (
    <group>
      <group ref={body} scale={0.9}>
        <mesh rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.16, 0.1, 2.2, 10]} /><meshStandardMaterial color="#2a2620" /></mesh>
        <mesh position={[0, 0, 0.15]}><boxGeometry args={[2.4, 0.06, 0.5]} /><meshStandardMaterial color="#3a6b9f" /></mesh>
        <mesh position={[0, 0.02, -0.95]}><boxGeometry args={[0.9, 0.05, 0.28]} /><meshStandardMaterial color="#3a6b9f" /></mesh>
        <mesh position={[0, 0.25, -0.95]}><boxGeometry args={[0.05, 0.45, 0.3]} /><meshStandardMaterial color="#2a2620" /></mesh>
      </group>
      <mesh ref={beam}><cylinderGeometry args={[0.05, 0.05, 1, 6]} /><meshBasicMaterial color="#c4622d" transparent opacity={0.7} /></mesh>
    </group>
  )
}

function CameraRig({ meta, hm, mode, controls, focus, zoom = 1 }: { meta: Meta; hm: Heightmap; mode: '3d' | '2d'; controls: React.RefObject<OrbitControlsImpl | null>; focus?: THREE.Vector3 | null; zoom?: number }) {
  const { camera, scene } = useThree()
  const target = useRef<THREE.Vector3 | null>(null)
  const look = useRef<THREE.Vector3>(HOME_TARGET.clone())
  useEffect(() => {
    if (focus) {
      target.current = focus.clone().add(new THREE.Vector3(-14, 30, 34).multiplyScalar(zoom))
      look.current = focus.clone()
    } else {
      target.current = mode === '2d' ? MAP_POS.clone() : HOME_POS.clone()
      look.current = mode === '2d' ? MAP_TARGET.clone() : HOME_TARGET.clone()
    }
  }, [mode, focus, zoom])
  // the moment the user grabs the map, stop steering the camera so it is theirs
  useEffect(() => {
    const c = controls.current
    if (!c) return
    const stop = () => { target.current = null }
    c.addEventListener('start', stop)
    return () => c.removeEventListener('start', stop)
  }, [controls])
  useFrame((_, dt) => {
    // optional external driver (used to record the showcase video); inert in normal use
    const drv = (window as unknown as { __terrainDriver?: (c: object) => void }).__terrainDriver
    if (drv) {
      drv({ camera, scene, controls: controls.current, THREE, at: (r: number, c: number, lift = 0) => worldOf(meta, r, c, sampleHeight(meta, hm, r, c) + lift) })
      return
    }
    if (!target.current) return
    const k = 1 - Math.exp(-dt * (focus ? 1.8 : 3.2))
    camera.position.lerp(target.current, k)
    controls.current?.target.lerp(look.current, k)
    controls.current?.update()
    if (camera.position.distanceTo(target.current) < 0.5) target.current = null
  })
  return null
}

export interface TerrainSceneProps {
  meta: Meta
  hm: Heightmap
  mode: '3d' | '2d'
  showBlocks: boolean
  selected?: { start: [number, number]; heading: number; samples?: number } | null
  onHover?: (p: { row: number; col: number; elev: number } | null) => void
  onPick?: (p: { row: number; col: number }) => void
  pins?: Pin[]
  focus?: [number, number] | null
  zoom?: number
  plane?: { start: [number, number]; heading: number; key: string; samples?: number } | null
}

function TerrainScene(props: TerrainSceneProps) {
  const { meta, hm, mode, showBlocks, selected, pins, focus } = props
  const controls = useRef<OrbitControlsImpl>(null)
  const [interacted, setInteracted] = useState(false)
  const focusVec = useMemo(() => (focus ? worldOf(meta, focus[0], focus[1], sampleHeight(meta, hm, focus[0], focus[1])) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [meta, hm, focus?.[0], focus?.[1]])
  const [dpr, setDpr] = useState(() => Math.min(1.5, window.devicePixelRatio || 1))
  const selKey = selected ? `${selected.start[0]},${selected.start[1]},${selected.heading},${selected.samples ?? 0}` : ''
  const splitColor = { train: '#9aa39b', val: '#e0a21a', test: '#3a6b9f' } as const
  return (
    <Canvas
      camera={{ position: HOME_POS.toArray(), fov: 30, near: 0.5, far: 900 }}
      dpr={dpr}
      gl={{ antialias: true, alpha: true }}
      onPointerDown={() => setInteracted(true)}
    >
      <PerformanceMonitor onDecline={() => setDpr(1)} />
      <fog attach="fog" args={['#e6f0fa', 170, 360]} />
      <hemisphereLight args={['#ffffff', '#b8b3a6', 1.25]} />
      <directionalLight position={[-60, 80, -40]} intensity={1.5} />
      <Terrain meta={meta} hm={hm} onHover={props.onHover} onPick={props.onPick} />
      {showBlocks && meta.blocks.map((b) => {
        const s = b.size
        const path: [number, number][] = [[b.row, b.col], [b.row, b.col + s], [b.row + s, b.col + s], [b.row + s, b.col], [b.row, b.col]]
        return <Drape key={b.id} meta={meta} hm={hm} path={path} color={splitColor[b.split]} lift={0.12} opacity={0.95} />
      })}
      {selected && <ProfileRibbon key={selKey} meta={meta} hm={hm} start={selected.start} heading={selected.heading} samples={selected.samples} />}
      {props.plane && <Plane key={props.plane.key} meta={meta} hm={hm} start={props.plane.start} heading={props.plane.heading} samples={props.plane.samples} />}
      {pins?.map((p, i) => <PinMark key={p.key} meta={meta} hm={hm} pin={p} delay={i * 180} />)}
      <OrbitControls
        ref={controls}
        enableDamping
        dampingFactor={0.08}
        minDistance={12}
        maxDistance={240}
        maxPolarAngle={Math.PI * 0.46}
        autoRotate={!interacted && mode === '3d' && !focus}
        autoRotateSpeed={0.55}
        enableRotate={mode === '3d'}
        screenSpacePanning
      />
      <CameraRig meta={meta} hm={hm} mode={mode} controls={controls} focus={focusVec} zoom={props.zoom} />
    </Canvas>
  )
}

export default memo(TerrainScene)
