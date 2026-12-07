/**
 * 3D globe for the home page. Loaded lazily: this module pulls in three.js, so nothing imports it eagerly.
 *
 * Adapted from the Aceternity UI "3D Globe" component (https://ui.aceternity.com/components/3d-globe, registry item
 * `3d-globe`), used in this end product under the Aceternity Licence. Changes for Worldkin:
 * - markers are small city dots from real public listings (no avatar images, no Html overlays, no remote assets);
 * - the Earth texture is self-hosted (`/globe/earth-day.jpg`, from the MIT `three-globe` examples, NASA imagery);
 * - natural Earth colours, a soft sky-blue rim and terracotta markers; the cloud layer is generated in the browser
 *   (seamless 3D value noise, see `makeCloudTexture`), so it carries no third-party image licence;
 * - no @react-three/drei: three's own OrbitControls, and none at all on touch screens so page scrolling is never captured;
 * - rendering pauses off-screen, auto-rotation is off for reduced motion, and a lost WebGL context is reported to the parent.
 */
import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { GlobePlace } from '../../lib/globePlaces'
import { facingRotation, latLngToVector3 } from '../../lib/globeMath'

const RADIUS = 2
const TEXTURE_URL = '/globe/earth-day.jpg'
const COLORS = { atmosphere: '#8cc4e8', marker: '#c8692e', halo: '#f4d7c3' }

export type WorldkinGlobeProps = {
  places: GlobePlace[]
  /** Stop drawing frames (section scrolled away). */
  paused: boolean
  /** prefers-reduced-motion: no auto-rotation, draw only on demand. */
  reducedMotion: boolean
  /** Touch screens get no drag controls, so a swipe over the globe still scrolls the page. */
  coarsePointer: boolean
  onContextLost: () => void
}

/** Seamless cloud cover drawn once on a small canvas: fractal value noise sampled on the unit sphere (no seam, no pole pinch). */
function makeCloudTexture(w = 768, h = 384) {
  const hash = (x: number, y: number, z: number) => {
    let n = (x * 374761393 + y * 668265263 + z * 2147483647) | 0
    n = Math.imul(n ^ (n >>> 13), 1274126177)
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295
  }
  const fade = (t: number) => t * t * (3 - 2 * t)
  const noise = (x: number, y: number, z: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
    const u = fade(x - xi), v = fade(y - yi), q = fade(z - zi)
    const l = (a: number, b: number, t: number) => a + (b - a) * t
    const c = (dx: number, dy: number, dz: number) => hash(xi + dx, yi + dy, zi + dz)
    return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v), l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), q)
  }
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const img = ctx.createImageData(w, h)
  for (let j = 0; j < h; j++) {
    const lat = Math.PI * (0.5 - (j + 0.5) / h)
    const cy = Math.sin(lat), cr = Math.cos(lat)
    for (let i = 0; i < w; i++) {
      const lng = 2 * Math.PI * ((i + 0.5) / w)
      const x = cr * Math.cos(lng), z = cr * Math.sin(lng)
      let f = 0, amp = 0.5, freq = 2.2
      for (let o = 0; o < 5; o++) { f += amp * noise(x * freq + 11, cy * freq * 1.6 + 7, z * freq + 3); amp *= 0.5; freq *= 2.1 }
      const t = Math.min(1, Math.max(0, (f - 0.48) / 0.26))
      const a = Math.round(255 * t * t * (3 - 2 * t) * 0.92)
      const k = (j * w + i) * 4
      img.data[k] = img.data[k + 1] = img.data[k + 2] = a; img.data[k + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return new THREE.CanvasTexture(canvas)
}

function Marker({ place, max }: { place: GlobePlace; max: number }) {
  const position = useMemo(() => { const v = latLngToVector3(place.lat, place.lng, RADIUS * 1.004); return new THREE.Vector3(v.x, v.y, v.z) }, [place.lat, place.lng])
  const total = place.opps + place.events + place.orgs
  const size = 0.022 + 0.028 * Math.sqrt(total / Math.max(1, max))
  return (
    <group position={position}>
      <mesh>
        <sphereGeometry args={[size, 16, 16]} />
        <meshBasicMaterial color={COLORS.marker} />
      </mesh>
      <mesh>
        <sphereGeometry args={[size * 1.9, 16, 16]} />
        <meshBasicMaterial color={COLORS.halo} transparent opacity={0.35} depthWrite={false} />
      </mesh>
    </group>
  )
}

function Atmosphere() {
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { atmosphereColor: { value: new THREE.Color(COLORS.atmosphere) }, intensity: { value: 0.75 }, fresnelPower: { value: 3 } },
    vertexShader: `varying vec3 vNormal; varying vec3 vPosition;
      void main() { vNormal = normalize(normalMatrix * normal); vPosition = (modelViewMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 atmosphereColor; uniform float intensity; uniform float fresnelPower; varying vec3 vNormal; varying vec3 vPosition;
      void main() { float f = pow(1.0 - abs(dot(vNormal, normalize(-vPosition))), fresnelPower); gl_FragColor = vec4(atmosphereColor, f * intensity); }`,
    side: THREE.BackSide, transparent: true, depthWrite: false,
  }), [])
  useEffect(() => () => material.dispose(), [material])
  return (
    <mesh scale={1.12}>
      <sphereGeometry args={[RADIUS, 64, 32]} />
      <primitive object={material} attach="material" />
    </mesh>
  )
}

function Earth({ places, spin }: { places: GlobePlace[]; spin: boolean }) {
  const invalidate = useThree((s) => s.invalidate)
  // Ocean blue until the Earth image arrives (never a black sphere on a slow connection); the map is attached on load.
  const ground = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color: '#2c5f8e', roughness: 0.9, metalness: 0 })
    const t = new THREE.TextureLoader().load(TEXTURE_URL, () => { m.map = t; m.color.set('#ffffff'); m.needsUpdate = true; invalidate() })
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 4
    return { m, t }
  }, [invalidate])
  const clouds = useMemo(() => makeCloudTexture(), [])
  useEffect(() => () => { ground.t.dispose(); ground.m.dispose(); clouds?.dispose() }, [ground, clouds])
  const spinRef = useRef<THREE.Group>(null)
  const cloudRef = useRef<THREE.Mesh>(null)
  const first = places[0]
  const start = useMemo(() => (first ? facingRotation(first.lat, first.lng) : { x: 0.25, y: 0 }), [first])
  const max = places.reduce((m, p) => Math.max(m, p.opps + p.events + p.orgs), 1)
  useFrame((_, delta) => {
    if (!spin) return
    if (spinRef.current) spinRef.current.rotation.y += delta * 0.06
    // Clouds drift a little faster than the ground, as they appear to from orbit.
    if (cloudRef.current) cloudRef.current.rotation.y += delta * 0.012
  })
  return (
    <group rotation={[start.x, 0, 0]}>
      <group ref={spinRef} rotation={[0, start.y, 0]}>
        <mesh>
          <sphereGeometry args={[RADIUS, 64, 48]} />
          <primitive object={ground.m} attach="material" />
        </mesh>
        {clouds && <mesh ref={cloudRef} scale={1.012}>
          <sphereGeometry args={[RADIUS, 48, 32]} />
          <meshStandardMaterial color="#ffffff" alphaMap={clouds} transparent opacity={0.85} depthWrite={false} roughness={1} metalness={0} />
        </mesh>}
        {places.map((p) => <Marker key={p.key} place={p} max={max} />)}
      </group>
    </group>
  )
}

/** Drag to turn the globe (mouse and pen only). Zoom and pan stay off, like the original defaults. */
function DragControls({ demand }: { demand: boolean }) {
  const { camera, gl, invalidate } = useThree()
  const controls = useMemo(() => {
    const c = new OrbitControls(camera, gl.domElement)
    c.enableZoom = false
    c.enablePan = false
    c.enableDamping = !demand
    c.dampingFactor = 0.1
    c.rotateSpeed = 0.4
    return c
  }, [camera, gl, demand])
  useEffect(() => {
    const onChange = () => invalidate()
    controls.addEventListener('change', onChange)
    return () => { controls.removeEventListener('change', onChange); controls.dispose() }
  }, [controls, demand, invalidate])
  useFrame(() => controls.update())
  return null
}

export default function WorldkinGlobe({ places, paused, reducedMotion, coarsePointer, onContextLost }: WorldkinGlobeProps) {
  const frameloop = paused ? 'never' : reducedMotion ? 'demand' : 'always'
  return (
    <Canvas
      aria-hidden
      frameloop={frameloop}
      dpr={[1, 1.5]}
      gl={{ antialias: true, alpha: true, powerPreference: 'default' }}
      camera={{ fov: 45, near: 0.1, far: 100, position: [0, 0, RADIUS * 3.3] }}
      style={{ touchAction: coarsePointer ? 'pan-y' : 'none' }}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onContextLost() }, { once: true })
      }}
    >
      <ambientLight intensity={0.9} />
      <directionalLight position={[RADIUS * 5, RADIUS * 2.5, RADIUS * 6]} intensity={1.7} />
      <Earth places={places} spin={!reducedMotion} />
      <Atmosphere />
      {!coarsePointer && <DragControls demand={reducedMotion} />}
    </Canvas>
  )
}
