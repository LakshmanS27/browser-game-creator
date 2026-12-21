import * as React from "react"
import * as THREE from "three"
import {
  BoxIcon,
  Gamepad2Icon,
  Maximize2Icon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  StepForwardIcon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

type StageMode = "2d" | "3d"
type SimMode = "title" | "playing" | "paused" | "gameover"

interface EntitySnapshot {
  id: number
  kind: "orb" | "sentinel"
  x: number
  y: number
  z?: number
}

interface TelemetrySnapshot {
  title: string
  mode: SimMode
  engine: "canvas2d" | "threejs-r170"
  seed: number
  tick: number
  simTime: number
  score: number
  coords: string
  player: { x: number; y: number; z?: number; hp: number }
  entities: EntitySnapshot[]
}

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

class MiniSynth {
  private ctx: AudioContext | null = null
  public muted = true

  unlock() {
    if (typeof window === "undefined") return
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (Ctx) this.ctx = new Ctx()
    }
    if (this.ctx && this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => undefined)
    }
  }

  playTone(freqStart: number, freqEnd: number, duration = 0.12, type: OscillatorType = "triangle") {
    if (this.muted) return
    this.unlock()
    if (!this.ctx || this.ctx.state !== "running") return
    const t = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freqStart, t)
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t + duration)
    gain.gain.setValueAtTime(0.001, t)
    gain.gain.linearRampToValueAtTime(0.14, t + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration)
    osc.connect(gain).connect(this.ctx.destination)
    osc.start(t)
    osc.stop(t + duration + 0.01)
  }
}

const FIXED_DT = 1 / 60

export function HeroArcadeStage() {
  const [stageMode, setStageMode] = React.useState<StageMode>("3d")
  const [simMode, setSimMode] = React.useState<SimMode>("playing")
  const [soundEnabled, setSoundEnabled] = React.useState(false)
  const [standaloneOpen, setStandaloneOpen] = React.useState<StageMode | null>(null)
  const [telemetry, setTelemetry] = React.useState<TelemetrySnapshot>({
    title: "Star Beacon 3D",
    mode: "playing",
    engine: "threejs-r170",
    seed: 1337,
    tick: 0,
    simTime: 0,
    score: 0,
    coords: "right-handed meters, +y up",
    player: { x: 0, y: 0.7, z: 0, hp: 3 },
    entities: [],
  })

  const canvas2dRef = React.useRef<HTMLCanvasElement | null>(null)
  const canvas3dRef = React.useRef<HTMLCanvasElement | null>(null)
  const keysRef = React.useRef<Set<string>>(new Set())
  const pointerTargetRef = React.useRef<{ active: boolean; nx: number; ny: number }>({
    active: false,
    nx: 0,
    ny: 0,
  })
  const synthRef = React.useRef<MiniSynth>(new MiniSynth())
  const stepManualRef = React.useRef<(ticks: number) => void>(() => undefined)
  const resetSimRef = React.useRef<() => void>(() => undefined)
  const simModeRef = React.useRef<SimMode>("playing")

  React.useEffect(() => {
    simModeRef.current = simMode
  }, [simMode])

  React.useEffect(() => {
    synthRef.current.muted = !soundEnabled
    if (soundEnabled) synthRef.current.unlock()
  }, [soundEnabled])

  // Keyboard listener scoped cleanly without hijacking page outside viewport focus
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (!target?.closest("[data-game-viewport]")) return
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
        e.preventDefault()
      }
      keysRef.current.add(e.code)
      if (e.code === "KeyR") resetSimRef.current()
    }
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code)
    }
    const onBlur = () => keysRef.current.clear()

    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)
    window.addEventListener("blur", onBlur)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
      window.removeEventListener("blur", onBlur)
    }
  }, [])

  // 2D Canvas Simulation + Render Loop
  React.useEffect(() => {
    if (stageMode !== "2d") return
    const canvas = canvas2dRef.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    const W = 560
    const H = 340
    const rng = mulberry32(1337)

    const state = {
      tick: 0,
      simTime: 0,
      score: 0,
      hp: 3,
      shake: 0,
      dashCooldown: 0,
      player: { x: W * 0.5, y: H * 0.55, vx: 0, vy: 0, r: 12 },
      orb: { id: 1, x: 140 + rng() * (W - 280), y: 80 + rng() * (H - 160), r: 9 },
      sentinels: Array.from({ length: 4 }, (_, idx) => ({
        id: idx + 2,
        x: 70 + idx * 130,
        y: 65 + (idx % 2) * 190,
        vx: (idx % 2 === 0 ? 1 : -1) * (95 + idx * 18),
        vy: (idx < 2 ? 1 : -1) * (80 + idx * 14),
        r: 11,
      })),
      particles: Array.from({ length: 48 }, () => ({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
      })),
    }

    const emitBurst = (x: number, y: number, count: number) => {
      let spawned = 0
      for (let i = 0; i < state.particles.length && spawned < count; i++) {
        const p = state.particles[i]
        if (!p.active) {
          const ang = (Math.PI * 2 * spawned) / count + rng() * 0.4
          const spd = 70 + rng() * 140
          p.active = true
          p.x = x
          p.y = y
          p.vx = Math.cos(ang) * spd
          p.vy = Math.sin(ang) * spd
          p.life = 0.45
          spawned++
        }
      }
    }

    const syncTelemetry = () => {
      setTelemetry({
        title: "Orbital Pulse 2D",
        mode: simModeRef.current,
        engine: "canvas2d",
        seed: 1337,
        tick: state.tick,
        simTime: Number(state.simTime.toFixed(2)),
        score: state.score,
        coords: "top-left origin, +x right, +y down, px",
        player: {
          x: Number(state.player.x.toFixed(1)),
          y: Number(state.player.y.toFixed(1)),
          hp: state.hp,
        },
        entities: [
          { id: state.orb.id, kind: "orb", x: Math.round(state.orb.x), y: Math.round(state.orb.y) },
          ...state.sentinels.map((s) => ({
            id: s.id,
            kind: "sentinel" as const,
            x: Math.round(s.x),
            y: Math.round(s.y),
          })),
        ],
      })
    }

    const step2D = (dt: number) => {
      if (simModeRef.current !== "playing") return
      state.tick += 1
      state.simTime += dt
      state.shake = Math.max(0, state.shake - dt * 2.4)
      state.dashCooldown = Math.max(0, state.dashCooldown - dt)

      const keys = keysRef.current
      let ix = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0)
      let iy = (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0) - (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0)

      if (ix === 0 && iy === 0 && pointerTargetRef.current.active) {
        const tx = pointerTargetRef.current.nx * W
        const ty = pointerTargetRef.current.ny * H
        const dx = tx - state.player.x
        const dy = ty - state.player.y
        const d = Math.hypot(dx, dy)
        if (d > 8) {
          ix = dx / d
          iy = dy / d
        }
      }

      const len = Math.hypot(ix, iy)
      if (len > 1) {
        ix /= len
        iy /= len
      }

      let boost = 1
      if (keys.has("Space") && state.dashCooldown <= 0 && len > 0.1) {
        boost = 2.6
        state.dashCooldown = 0.75
        emitBurst(state.player.x, state.player.y, 10)
        synthRef.current.playTone(220, 620, 0.12, "triangle")
      }

      state.player.vx = state.player.vx * 0.82 + ix * 240 * boost * 0.18
      state.player.vy = state.player.vy * 0.82 + iy * 240 * boost * 0.18
      state.player.x = Math.max(20, Math.min(W - 20, state.player.x + state.player.vx * dt * 2.4))
      state.player.y = Math.max(20, Math.min(H - 20, state.player.y + state.player.vy * dt * 2.4))

      // Sentinels bounce
      for (const s of state.sentinels) {
        s.x += s.vx * dt
        s.y += s.vy * dt
        if (s.x < 18 || s.x > W - 18) s.vx *= -1
        if (s.y < 18 || s.y > H - 18) s.vy *= -1
        const d = Math.hypot(state.player.x - s.x, state.player.y - s.y)
        if (d < state.player.r + s.r) {
          state.shake = 0.7
          emitBurst(state.player.x, state.player.y, 12)
          state.player.x = W * 0.5
          state.player.y = H * 0.5
          state.hp = Math.max(1, state.hp - 1)
          if (state.hp === 1 && state.score > 0) state.score = Math.max(0, state.score - 25)
          synthRef.current.playTone(180, 65, 0.18, "sawtooth")
        }
      }

      // Collect orb
      if (Math.hypot(state.player.x - state.orb.x, state.player.y - state.orb.y) < state.player.r + state.orb.r + 6) {
        state.score += 50
        state.shake = 0.3
        emitBurst(state.orb.x, state.orb.y, 14)
        state.orb.x = 50 + rng() * (W - 100)
        state.orb.y = 50 + rng() * (H - 100)
        synthRef.current.playTone(520, 980, 0.12, "sine")
      }

      for (const p of state.particles) {
        if (!p.active) continue
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.life -= dt
        if (p.life <= 0) p.active = false
      }
    }

    const render2D = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const rect = canvas.getBoundingClientRect()
      const cw = Math.max(300, Math.floor(rect.width))
      const ch = Math.max(200, Math.floor(rect.height))
      if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
        canvas.width = Math.round(cw * dpr)
        canvas.height = Math.round(ch * dpr)
      }
      ctx.setTransform(dpr * (cw / W), 0, 0, dpr * (ch / H), 0, 0)

      const ox = Math.sin(state.simTime * 55) * state.shake * 7
      const oy = Math.cos(state.simTime * 48) * state.shake * 7

      ctx.fillStyle = "#090d16"
      ctx.fillRect(0, 0, W, H)

      ctx.save()
      ctx.translate(ox, oy)

      // Subtle arena grid
      ctx.strokeStyle = "rgba(148, 163, 184, 0.08)"
      ctx.lineWidth = 1
      for (let x = 0; x <= W; x += 40) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, H)
        ctx.stroke()
      }
      for (let y = 0; y <= H; y += 40) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(W, y)
        ctx.stroke()
      }

      // Orb
      const pulse = 1 + Math.sin(state.simTime * 6) * 0.16
      ctx.fillStyle = "#2dd4bf"
      ctx.beginPath()
      ctx.arc(state.orb.x, state.orb.y, state.orb.r * pulse, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = "rgba(45, 212, 191, 0.35)"
      ctx.lineWidth = 4
      ctx.stroke()

      // Sentinels
      for (const s of state.sentinels) {
        ctx.fillStyle = "#f43f5e"
        ctx.beginPath()
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2)
        ctx.fill()
      }

      // Particles
      for (const p of state.particles) {
        if (!p.active) continue
        ctx.globalAlpha = Math.max(0, p.life / 0.45)
        ctx.fillStyle = "#38bdf8"
        ctx.fillRect(p.x - 2, p.y - 2, 4, 4)
      }
      ctx.globalAlpha = 1

      // Player craft
      ctx.fillStyle = "#38bdf8"
      ctx.beginPath()
      ctx.arc(state.player.x, state.player.y, state.player.r, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = "#e0f2fe"
      ctx.lineWidth = 2
      ctx.stroke()

      ctx.restore()
    }

    resetSimRef.current = () => {
      state.tick = 0
      state.simTime = 0
      state.score = 0
      state.hp = 3
      state.shake = 0
      state.player.x = W * 0.5
      state.player.y = H * 0.55
      setSimMode("playing")
      syncTelemetry()
    }

    stepManualRef.current = (ticks: number) => {
      const prev = simModeRef.current
      simModeRef.current = "playing"
      for (let i = 0; i < ticks; i++) step2D(FIXED_DT)
      simModeRef.current = prev
      render2D()
      syncTelemetry()
    }

    let rafId = 0
    let lastMs = 0
    let accum = 0
    let uiCounter = 0

    const loop = (nowMs: number) => {
      rafId = requestAnimationFrame(loop)
      if (lastMs === 0) {
        lastMs = nowMs
        return
      }
      const dt = Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000))
      lastMs = nowMs
      accum += dt
      let steps = 0
      while (accum >= FIXED_DT && steps < 5) {
        step2D(FIXED_DT)
        accum -= FIXED_DT
        steps++
      }
      render2D()
      uiCounter++
      if (uiCounter % 6 === 0) syncTelemetry()
    }

    syncTelemetry()
    rafId = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(rafId)
  }, [stageMode])

  // 3D Three.js Simulation + Render Loop (with strict .dispose() cleanup!)
  React.useEffect(() => {
    if (stageMode !== "3d") return
    const canvas = canvas3dRef.current
    if (!canvas) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" })
    } catch {
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap

    const scene = new THREE.Scene()
    scene.background = new THREE.Color("#080c15")
    scene.fog = new THREE.FogExp2("#080c15", 0.042)

    const camera = new THREE.PerspectiveCamera(50, 16 / 10, 0.1, 80)
    camera.position.set(0, 7.8, 10.5)
    camera.lookAt(0, 0.4, 0)

    const hemi = new THREE.HemisphereLight("#7dd3fc", "#1e1b4b", 0.75)
    scene.add(hemi)

    const dirLight = new THREE.DirectionalLight("#f8fafc", 1.8)
    dirLight.position.set(6, 11, 7)
    dirLight.castShadow = true
    dirLight.shadow.mapSize.set(1024, 1024)
    dirLight.shadow.camera.near = 1
    dirLight.shadow.camera.far = 30
    dirLight.shadow.camera.left = -8
    dirLight.shadow.camera.right = 8
    dirLight.shadow.camera.top = 8
    dirLight.shadow.camera.bottom = -8
    scene.add(dirLight)

    const grid = new THREE.GridHelper(16, 16, 0x38bdf8, 0x1e293b)
    scene.add(grid)

    const floorGeo = new THREE.PlaneGeometry(16, 16)
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.85, metalness: 0.15 })
    const floor = new THREE.Mesh(floorGeo, floorMat)
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -0.02
    floor.receiveShadow = true
    scene.add(floor)

    // Player hover-craft
    const playerGeo = new THREE.OctahedronGeometry(0.55, 0)
    const playerMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.55,
      roughness: 0.25,
      metalness: 0.65,
    })
    const playerMesh = new THREE.Mesh(playerGeo, playerMat)
    playerMesh.castShadow = true
    scene.add(playerMesh)

    const ringGeo = new THREE.TorusGeometry(0.85, 0.045, 10, 36)
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc })
    const ringMesh = new THREE.Mesh(ringGeo, ringMat)
    ringMesh.rotation.x = Math.PI / 2
    playerMesh.add(ringMesh)

    // Collectible energy beacon
    const orbGeo = new THREE.IcosahedronGeometry(0.42, 0)
    const orbMat = new THREE.MeshStandardMaterial({
      color: 0x2dd4bf,
      emissive: 0x14b8a6,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    })
    const orbMesh = new THREE.Mesh(orbGeo, orbMat)
    orbMesh.castShadow = true
    scene.add(orbMesh)

    // Orbiting sentinels
    const sentGeo = new THREE.BoxGeometry(0.7, 0.7, 0.7)
    const sentMat = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0xbe123c,
      emissiveIntensity: 0.5,
      roughness: 0.35,
      metalness: 0.4,
    })
    const sentinels = [0, 1, 2].map((i) => {
      const m = new THREE.Mesh(sentGeo, sentMat)
      m.castShadow = true
      scene.add(m)
      return { id: i + 2, angle: (i * Math.PI * 2) / 3, radius: 3.1 + i * 1.15, speed: 1.1 + i * 0.25, mesh: m }
    })

    const rng = mulberry32(1337)
    const sim = {
      tick: 0,
      simTime: 0,
      score: 0,
      hp: 3,
      px: 0,
      pz: 1.2,
      vx: 0,
      vz: 0,
      ox: 2.6,
      oz: -2.2,
    }

    const syncTelemetry = () => {
      setTelemetry({
        title: "Star Beacon 3D",
        mode: simModeRef.current,
        engine: "threejs-r170",
        seed: 1337,
        tick: sim.tick,
        simTime: Number(sim.simTime.toFixed(2)),
        score: sim.score,
        coords: "right-handed meters, +y up",
        player: {
          x: Number(sim.px.toFixed(2)),
          y: 0.7,
          z: Number(sim.pz.toFixed(2)),
          hp: sim.hp,
        },
        entities: [
          { id: 1, kind: "orb", x: Number(sim.ox.toFixed(2)), y: 0.7, z: Number(sim.oz.toFixed(2)) },
          ...sentinels.map((s) => ({
            id: s.id,
            kind: "sentinel" as const,
            x: Number(s.mesh.position.x.toFixed(2)),
            y: 0.65,
            z: Number(s.mesh.position.z.toFixed(2)),
          })),
        ],
      })
    }

    const step3D = (dt: number) => {
      if (simModeRef.current !== "playing") return
      sim.tick += 1
      sim.simTime += dt

      const keys = keysRef.current
      let ix = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0)
      let iz = (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0) - (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0)

      if (ix === 0 && iz === 0 && pointerTargetRef.current.active) {
        const tx = (pointerTargetRef.current.nx - 0.5) * 12
        const tz = (pointerTargetRef.current.ny - 0.5) * 12
        const dx = tx - sim.px
        const dz = tz - sim.pz
        const d = Math.hypot(dx, dz)
        if (d > 0.25) {
          ix = dx / d
          iz = dz / d
        }
      }

      const len = Math.hypot(ix, iz)
      if (len > 1) {
        ix /= len
        iz /= len
      }

      sim.vx = sim.vx * 0.85 + ix * 5.8 * 0.15
      sim.vz = sim.vz * 0.85 + iz * 5.8 * 0.15
      sim.px = Math.max(-6.5, Math.min(6.5, sim.px + sim.vx * dt * 2.2))
      sim.pz = Math.max(-6.5, Math.min(6.5, sim.pz + sim.vz * dt * 2.2))

      for (const s of sentinels) {
        s.angle += s.speed * dt
        const sx = Math.cos(s.angle) * s.radius
        const sz = Math.sin(s.angle) * s.radius
        s.mesh.position.set(sx, 0.65 + Math.sin(sim.simTime * 3 + s.id) * 0.12, sz)
        s.mesh.rotation.y += dt * 1.4
        s.mesh.rotation.x += dt * 0.9
        if (Math.hypot(sim.px - sx, sim.pz - sz) < 0.95) {
          sim.px = 0
          sim.pz = 0
          sim.hp = Math.max(1, sim.hp - 1)
          synthRef.current.playTone(170, 60, 0.18, "sawtooth")
        }
      }

      if (Math.hypot(sim.px - sim.ox, sim.pz - sim.oz) < 1.05) {
        sim.score += 100
        sim.ox = (rng() - 0.5) * 11
        sim.oz = (rng() - 0.5) * 11
        synthRef.current.playTone(540, 1020, 0.12, "sine")
      }
    }

    const render3D = () => {
      const w = Math.max(280, Math.floor(canvas.clientWidth))
      const h = Math.max(200, Math.floor(canvas.clientHeight))
      if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) {
        camera.aspect = w / h
        camera.updateProjectionMatrix()
        renderer.setSize(w, h, false)
      }

      playerMesh.position.set(sim.px, 0.72 + Math.sin(sim.simTime * 4) * 0.1, sim.pz)
      playerMesh.rotation.y = sim.simTime * 1.3
      playerMesh.rotation.z = -sim.vx * 0.08
      playerMesh.rotation.x = sim.vz * 0.08

      orbMesh.position.set(sim.ox, 0.68 + Math.sin(sim.simTime * 5) * 0.16, sim.oz)
      orbMesh.rotation.y = -sim.simTime * 2.1

      camera.position.x += (sim.px * 0.35 - camera.position.x) * 0.06
      camera.lookAt(sim.px * 0.25, 0.4, sim.pz * 0.25)

      renderer.render(scene, camera)
    }

    resetSimRef.current = () => {
      sim.tick = 0
      sim.simTime = 0
      sim.score = 0
      sim.hp = 3
      sim.px = 0
      sim.pz = 1.2
      setSimMode("playing")
      syncTelemetry()
    }

    stepManualRef.current = (ticks: number) => {
      const prev = simModeRef.current
      simModeRef.current = "playing"
      for (let i = 0; i < ticks; i++) step3D(FIXED_DT)
      simModeRef.current = prev
      render3D()
      syncTelemetry()
    }

    const ro = new ResizeObserver(() => render3D())
    ro.observe(canvas)

    let rafId = 0
    let lastMs = 0
    let accum = 0
    let uiCounter = 0

    const loop = (nowMs: number) => {
      rafId = requestAnimationFrame(loop)
      if (lastMs === 0) {
        lastMs = nowMs
        return
      }
      const dt = Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000))
      lastMs = nowMs
      accum += dt
      let steps = 0
      while (accum >= FIXED_DT && steps < 5) {
        step3D(FIXED_DT)
        accum -= FIXED_DT
        steps++
      }
      render3D()
      uiCounter++
      if (uiCounter % 6 === 0) syncTelemetry()
    }

    syncTelemetry()
    rafId = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(rafId)
      ro.disconnect()
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (mesh.geometry) mesh.geometry.dispose()
        if (mesh.material) {
          if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose())
          else mesh.material.dispose()
        }
      })
      renderer.dispose()
    }
  }, [stageMode])

  const handlePointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    pointerTargetRef.current = {
      active: e.buttons > 0 || e.pointerType === "touch",
      nx: (e.clientX - rect.left) / Math.max(1, rect.width),
      ny: (e.clientY - rect.top) / Math.max(1, rect.height),
    }
  }

  return (
    <>
      <Card className="overflow-hidden border-border/80 shadow-xl">
        <CardHeader className="flex flex-col gap-3 border-b sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Badge variant="secondary">Live Interactive Output</Badge>
              <Badge variant="outline">{stageMode === "3d" ? "Three.js r170" : "Canvas 2D"}</Badge>
            </div>
            <CardTitle className="text-base">Playable Engine + Live QA Telemetry</CardTitle>
            <CardDescription>
              Click viewport and steer with WASD / Arrows (or drag). Inspect live{" "}
              <code className="text-foreground">render_game_to_text()</code> state.
            </CardDescription>
          </div>

          <ToggleGroup
            type="single"
            value={stageMode}
            onValueChange={(v) => {
              if (v === "2d" || v === "3d") setStageMode(v)
            }}
            variant="outline"
            size="sm"
          >
            <ToggleGroupItem value="3d" aria-label="Switch to 3D Three.js stage">
              <BoxIcon data-icon="inline-start" />
              3D Three.js
            </ToggleGroupItem>
            <ToggleGroupItem value="2d" aria-label="Switch to 2D Canvas stage">
              <Gamepad2Icon data-icon="inline-start" />
              2D Canvas
            </ToggleGroupItem>
          </ToggleGroup>
        </CardHeader>

        <CardContent className="grid gap-4 p-4 lg:grid-cols-[1.35fr_1fr]">
          <div
            data-game-viewport
            tabIndex={0}
            className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden rounded-lg border bg-background outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={(e) => {
              e.currentTarget.focus()
              synthRef.current.unlock()
            }}
          >
            {stageMode === "2d" ? (
              <canvas
                ref={canvas2dRef}
                className="size-full cursor-crosshair touch-none"
                onPointerDown={handlePointer}
                onPointerMove={handlePointer}
                onPointerUp={() => {
                  pointerTargetRef.current.active = false
                }}
              />
            ) : (
              <canvas
                ref={canvas3dRef}
                className="size-full cursor-crosshair touch-none"
                onPointerDown={handlePointer}
                onPointerMove={handlePointer}
                onPointerUp={() => {
                  pointerTargetRef.current.active = false
                }}
              />
            )}

            <div className="pointer-events-none absolute top-2.5 left-2.5 flex items-center gap-2">
              <Badge variant="secondary">Score: {telemetry.score}</Badge>
              <Badge variant="outline">Tick: {telemetry.tick}</Badge>
            </div>
            <div className="pointer-events-none absolute bottom-2.5 left-2.5">
              <Badge variant="outline">
                {stageMode === "2d" ? "WASD / Drag • Space Dash" : "WASD / Drag • Click Viewport"}
              </Badge>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-lg border bg-muted/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-medium text-foreground">
                window.render_game_to_text()
              </span>
              <Badge variant={simMode === "playing" ? "default" : "secondary"}>{simMode}</Badge>
            </div>

            <ScrollArea className="h-44 rounded-md border bg-background p-2.5">
              <pre className="font-mono text-xs leading-relaxed text-muted-foreground">
                {JSON.stringify(telemetry, null, 2)}
              </pre>
            </ScrollArea>

            <div className="flex flex-wrap items-center gap-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSimMode((m) => (m === "playing" ? "paused" : "playing"))
                    }}
                  >
                    {simMode === "playing" ? (
                      <PauseIcon data-icon="inline-start" />
                    ) : (
                      <PlayIcon data-icon="inline-start" />
                    )}
                    {simMode === "playing" ? "Pause" : "Resume"}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Toggle fixed-timestep loop</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => stepManualRef.current(10)}
                  >
                    <StepForwardIcon data-icon="inline-start" />
                    advanceTime(167ms)
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Step exactly 10 deterministic fixed ticks (1/60s)</TooltipContent>
              </Tooltip>

              <Button size="sm" variant="ghost" onClick={() => resetSimRef.current()}>
                <RotateCcwIcon data-icon="inline-start" />
                Reset
              </Button>
            </div>
          </div>
        </CardContent>

        <Separator />

        <CardFooter className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex items-center gap-2">
            <Switch
              id="stage-audio-switch"
              checked={soundEnabled}
              onCheckedChange={setSoundEnabled}
            />
            <label
              htmlFor="stage-audio-switch"
              className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground"
            >
              {soundEnabled ? <Volume2Icon className="size-3.5" /> : <VolumeXIcon className="size-3.5" />}
              Web Audio SFX {soundEnabled ? "On" : "Muted"}
            </label>
          </div>

          <Button size="sm" variant="outline" onClick={() => setStandaloneOpen(stageMode)}>
            <Maximize2Icon data-icon="inline-start" />
            Launch Full Standalone Template
          </Button>
        </CardFooter>
      </Card>

      <Dialog open={standaloneOpen !== null} onOpenChange={(open) => !open && setStandaloneOpen(null)}>
        <DialogContent className="max-w-5xl">
          <DialogHeader>
            <DialogTitle>
              {standaloneOpen === "3d" ? "Star Beacon 3D — Zero-Build Three.js Template" : "Orbital Pulse 2D — Zero-Build Canvas Template"}
            </DialogTitle>
            <DialogDescription>
              Unmodified output scaffolded directly by{" "}
              <code>scripts/scaffold_game.py</code> with zero build tools.
            </DialogDescription>
          </DialogHeader>
          {standaloneOpen && (
            <div className="aspect-[16/10] w-full overflow-hidden rounded-lg border bg-background">
              <iframe
                title={`Standalone ${standaloneOpen} browser game demo`}
                src={`${import.meta.env.BASE_URL}demos/${standaloneOpen === "3d" ? "3d-orbital.html" : "2d-arcade.html"}`}
                className="size-full border-0"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
