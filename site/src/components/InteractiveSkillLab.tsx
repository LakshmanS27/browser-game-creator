import * as React from "react"
import { CheckIcon, CopyIcon, ShieldAlertIcon, ShieldCheckIcon, TerminalIcon } from "lucide-react"
import { toast } from "sonner"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Slider } from "@/components/ui/slider"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { AUDIT_RULES, ENGINE_OPTIONS } from "@/data/skill-data"

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/

export function InteractiveSkillLab() {
  const [apex, setApex] = React.useState(128)
  const [timeToApex, setTimeToApex] = React.useState(0.32)
  const [fallMultiplier, setFallMultiplier] = React.useState(1.7)
  const arcCanvasRef = React.useRef<HTMLCanvasElement | null>(null)

  const mathResult = React.useMemo(() => {
    const gravityUp = (2 * apex) / (timeToApex * timeToApex)
    const jumpVelocity = (2 * apex) / timeToApex
    const gravityDown = gravityUp * fallMultiplier
    const fallTime = timeToApex / Math.sqrt(fallMultiplier)
    const totalAirTime = timeToApex + fallTime
    return {
      jumpVelocity: Number(jumpVelocity.toFixed(1)),
      gravityUp: Number(gravityUp.toFixed(1)),
      gravityDown: Number(gravityDown.toFixed(1)),
      fallTime: Number(fallTime.toFixed(3)),
      totalAirTime: Number(totalAirTime.toFixed(3)),
    }
  }, [apex, timeToApex, fallMultiplier])

  const calcCommand = `python3 scripts/calc_game_math.py jump --apex ${apex} --time-to-apex ${timeToApex.toFixed(2)} --fall-multiplier ${fallMultiplier.toFixed(1)}`

  React.useEffect(() => {
    const canvas = arcCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    let rafId = 0
    const start = performance.now()
    const render = (now: number) => {
      rafId = requestAnimationFrame(render)
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(260, Math.floor(canvas.clientWidth))
      const h = 196
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr)
        canvas.height = Math.round(h * dpr)
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.fillStyle = "#0a0f1a"
      ctx.fillRect(0, 0, w, h)

      const groundY = h - 30
      ctx.strokeStyle = "rgba(148, 163, 184, 0.25)"
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(18, groundY)
      ctx.lineTo(w - 18, groundY)
      ctx.stroke()

      const maxScale = Math.min(126, apex * 0.56 + 18)
      const heightPx = (yUnits: number) => (yUnits / Math.max(1, apex)) * maxScale

      ctx.strokeStyle = "#38bdf8"
      ctx.lineWidth = 2.2
      ctx.beginPath()
      const samples = 48
      for (let i = 0; i <= samples; i++) {
        const u = i / samples
        const t = u * mathResult.totalAirTime
        const y =
          t <= timeToApex
            ? mathResult.jumpVelocity * t - 0.5 * mathResult.gravityUp * t * t
            : apex - 0.5 * mathResult.gravityDown * (t - timeToApex) * (t - timeToApex)
        const px = 36 + u * (w - 72)
        const py = groundY - Math.max(0, heightPx(y))
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.stroke()

      const apexX = 36 + (timeToApex / mathResult.totalAirTime) * (w - 72)
      const apexY = groundY - maxScale
      ctx.setLineDash([4, 4])
      ctx.strokeStyle = "rgba(45, 212, 191, 0.45)"
      ctx.beginPath()
      ctx.moveTo(apexX, groundY)
      ctx.lineTo(apexX, apexY)
      ctx.stroke()
      ctx.setLineDash([])

      const cycle = ((now - start) / 1000) % (mathResult.totalAirTime + 0.35)
      const t = Math.min(cycle, mathResult.totalAirTime)
      const curY =
        cycle >= mathResult.totalAirTime
          ? 0
          : t <= timeToApex
            ? mathResult.jumpVelocity * t - 0.5 * mathResult.gravityUp * t * t
            : apex - 0.5 * mathResult.gravityDown * (t - timeToApex) * (t - timeToApex)
      const jx = 36 + (t / mathResult.totalAirTime) * (w - 72)
      const jy = groundY - Math.max(0, heightPx(curY))
      ctx.fillStyle = "#2dd4bf"
      ctx.beginPath()
      ctx.arc(jx, jy - 6.5, 6.5, 0, Math.PI * 2)
      ctx.fill()
    }

    rafId = requestAnimationFrame(render)
    return () => cancelAnimationFrame(rafId)
  }, [apex, timeToApex, mathResult])

  const [dim, setDim] = React.useState<"2d" | "3d">("2d")
  const [engine, setEngine] = React.useState("canvas2d")
  const [mode, setMode] = React.useState<"zero-build" | "vite-ts">("zero-build")
  const [slug, setSlug] = React.useState("pulse-runner")
  const [title, setTitle] = React.useState("Pulse Runner")

  const filteredEngines = React.useMemo(
    () => ENGINE_OPTIONS.filter((e) => e.dim === dim),
    [dim]
  )

  const slugValid = SLUG_RE.test(slug)
  const scaffoldCmd = `python3 scripts/scaffold_game.py --dim ${dim} --engine ${engine} --mode ${mode} --name ${slug || "my-game"} --title "${title || "My Game"}" --out ./${slug || "my-game"}`

  const [selectedRuleId, setSelectedRuleId] = React.useState(AUDIT_RULES[0].id)
  const [showFix, setShowFix] = React.useState(true)
  const selectedRule = React.useMemo(
    () => AUDIT_RULES.find((r) => r.id === selectedRuleId) ?? AUDIT_RULES[0],
    [selectedRuleId]
  )

  const copyText = (text: string, label: string) => {
    void navigator.clipboard.writeText(text).then(() => {
      toast.success(`Copied ${label}`)
    })
  }

  return (
    <Tabs defaultValue="math" className="flex flex-col gap-5">
      <TabsList className="grid w-full grid-cols-3">
        <TabsTrigger value="math">Physics Math Lab</TabsTrigger>
        <TabsTrigger value="scaffold">Scaffolder CLI</TabsTrigger>
        <TabsTrigger value="audit">13-Rule Static Auditor</TabsTrigger>
      </TabsList>

      <TabsContent value="math">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col gap-1">
                <CardTitle>Deterministic Jump Kinematics</CardTitle>
                <CardDescription>
                  Tune feel parameters and compute exact initial velocities and asymmetric gravities via{" "}
                  <code>calc_game_math.py</code>.
                </CardDescription>
              </div>
              <Badge variant="outline">Exact Math Script</Badge>
            </div>
          </CardHeader>

          <CardContent className="grid gap-6 md:grid-cols-[0.9fr_1.15fr]">
            <FieldGroup>
              <Field>
                <div className="flex items-center justify-between">
                  <FieldLabel>Apex Height</FieldLabel>
                  <Badge variant="secondary" className="font-mono tabular-nums">
                    {apex} px
                  </Badge>
                </div>
                <Slider
                  value={[apex]}
                  min={48}
                  max={220}
                  step={4}
                  onValueChange={(v) => setApex(v[0] ?? 128)}
                />
                <FieldDescription>Peak vertical height reached on full jump press.</FieldDescription>
              </Field>

              <Field>
                <div className="flex items-center justify-between">
                  <FieldLabel>Time to Apex</FieldLabel>
                  <Badge variant="secondary" className="font-mono tabular-nums">
                    {timeToApex.toFixed(2)} s
                  </Badge>
                </div>
                <Slider
                  value={[Math.round(timeToApex * 100)]}
                  min={18}
                  max={55}
                  step={2}
                  onValueChange={(v) => setTimeToApex((v[0] ?? 32) / 100)}
                />
                <FieldDescription>Snappier platformers sit between 0.28 s and 0.36 s.</FieldDescription>
              </Field>

              <Field>
                <div className="flex items-center justify-between">
                  <FieldLabel>Fall Gravity Multiplier</FieldLabel>
                  <Badge variant="secondary" className="font-mono tabular-nums">
                    {fallMultiplier.toFixed(1)}x
                  </Badge>
                </div>
                <Slider
                  value={[Math.round(fallMultiplier * 10)]}
                  min={10}
                  max={25}
                  step={1}
                  onValueChange={(v) => setFallMultiplier((v[0] ?? 17) / 10)}
                />
                <FieldDescription>Higher fall gravity eliminates floaty platformer arcs.</FieldDescription>
              </Field>
            </FieldGroup>

            <div className="flex flex-col gap-3">
              <div className="overflow-hidden rounded-lg border bg-background">
                <canvas ref={arcCanvasRef} className="h-[196px] w-full" />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <div className="rounded-md border bg-muted/40 p-2.5">
                  <div className="text-muted-foreground">jump_velocity</div>
                  <div className="font-mono text-sm font-semibold tabular-nums">
                    {mathResult.jumpVelocity}
                  </div>
                </div>
                <div className="rounded-md border bg-muted/40 p-2.5">
                  <div className="text-muted-foreground">gravity_up</div>
                  <div className="font-mono text-sm font-semibold tabular-nums">
                    {mathResult.gravityUp}
                  </div>
                </div>
                <div className="rounded-md border bg-muted/40 p-2.5">
                  <div className="text-muted-foreground">gravity_down</div>
                  <div className="font-mono text-sm font-semibold tabular-nums">
                    {mathResult.gravityDown}
                  </div>
                </div>
                <div className="rounded-md border bg-muted/40 p-2.5">
                  <div className="text-muted-foreground">air_time</div>
                  <div className="font-mono text-sm font-semibold tabular-nums">
                    {mathResult.totalAirTime} s
                  </div>
                </div>
              </div>
            </div>
          </CardContent>

          <Separator />

          <CardFooter className="flex flex-col items-stretch justify-between gap-3 py-3 sm:flex-row sm:items-center">
            <code className="truncate font-mono text-xs text-muted-foreground">{calcCommand}</code>
            <Button size="sm" variant="outline" onClick={() => copyText(calcCommand, "calc_game_math command")}>
              <CopyIcon data-icon="inline-start" />
              Copy CLI
            </Button>
          </CardFooter>
        </Card>
      </TabsContent>

      <TabsContent value="scaffold">
        <Card>
          <CardHeader>
            <CardTitle>Parameterized Project Scaffolder</CardTitle>
            <CardDescription>
              Pick dimension, engine, and delivery mode to generate a starter pre-wired with fixed-step timing and debug hooks.
            </CardDescription>
          </CardHeader>

          <CardContent className="grid gap-6 md:grid-cols-2">
            <FieldGroup>
              <Field>
                <FieldLabel>Dimension</FieldLabel>
                <ToggleGroup
                  type="single"
                  value={dim}
                  onValueChange={(v) => {
                    if (v === "2d" || v === "3d") {
                      setDim(v)
                      setEngine(v === "2d" ? "canvas2d" : "threejs")
                    }
                  }}
                  variant="outline"
                >
                  <ToggleGroupItem value="2d">2D Game</ToggleGroupItem>
                  <ToggleGroupItem value="3d">3D WebGL</ToggleGroupItem>
                </ToggleGroup>
              </Field>

              <Field>
                <FieldLabel htmlFor="engine-select">Engine</FieldLabel>
                <Select value={engine} onValueChange={setEngine}>
                  <SelectTrigger id="engine-select" className="w-full">
                    <SelectValue placeholder="Choose engine" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {filteredEngines.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel>Delivery Mode</FieldLabel>
                <ToggleGroup
                  type="single"
                  value={mode}
                  onValueChange={(v) => {
                    if (v === "zero-build" || v === "vite-ts") setMode(v)
                  }}
                  variant="outline"
                >
                  <ToggleGroupItem value="zero-build">zero-build ESM</ToggleGroupItem>
                  <ToggleGroupItem value="vite-ts">vite-ts modular</ToggleGroupItem>
                </ToggleGroup>
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field data-invalid={!slugValid || undefined}>
                  <FieldLabel htmlFor="slug-input">Project Slug</FieldLabel>
                  <Input
                    id="slug-input"
                    value={slug}
                    aria-invalid={!slugValid}
                    onChange={(e) => setSlug(e.target.value)}
                  />
                  {!slugValid && (
                    <FieldDescription className="text-destructive">
                      Use lowercase kebab-case (a-z, 0-9, -).
                    </FieldDescription>
                  )}
                </Field>

                <Field>
                  <FieldLabel htmlFor="title-input">Display Title</FieldLabel>
                  <Input
                    id="title-input"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </Field>
              </div>
            </FieldGroup>

            <div className="flex flex-col justify-between gap-4 rounded-lg border bg-muted/40 p-4">
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-medium">Generated Output Tree</span>
                  <Badge variant="secondary">{mode}</Badge>
                </div>
                <pre className="font-mono text-xs leading-relaxed text-muted-foreground">
                  {mode === "zero-build"
                    ? `${slug || "my-game"}/\n└── index.html   # Self-contained ${dim.toUpperCase()} (${engine})\n                 # Fixed 60Hz loop + Audio + Debug hooks`
                    : `${slug || "my-game"}/\n├── package.json     # Pinned Vite 6 + TS 5.7\n├── tsconfig.json\n├── index.html\n└── src/\n    ├── sim/engine.ts    # Pure deterministic sim\n    ├── render/view.ts   # Read-only renderer\n    └── main.ts          # Input + Audio + Hooks`}
                </pre>
              </div>

              <Alert>
                <TerminalIcon />
                <AlertTitle>Ready to run locally</AlertTitle>
                <AlertDescription>
                  Run <code>audit_game.py --strict</code> and serve over HTTP to playtest.
                </AlertDescription>
              </Alert>
            </div>
          </CardContent>

          <Separator />

          <CardFooter className="flex flex-col items-stretch justify-between gap-3 py-3 sm:flex-row sm:items-center">
            <code className="truncate font-mono text-xs text-muted-foreground">{scaffoldCmd}</code>
            <Button size="sm" variant="default" onClick={() => copyText(scaffoldCmd, "scaffold_game command")}>
              <CopyIcon data-icon="inline-start" />
              Copy Scaffold Command
            </Button>
          </CardFooter>
        </Card>
      </TabsContent>

      <TabsContent value="audit">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col gap-1">
                <CardTitle>9-Rule Static Preflight Linter</CardTitle>
                <CardDescription>
                  Inspect how <code>audit_game.py --strict</code> catches common browser-game bugs before launch.
                </CardDescription>
              </div>
              <ToggleGroup
                type="single"
                value={showFix ? "fix" : "broken"}
                onValueChange={(v) => {
                  if (v === "fix" || v === "broken") setShowFix(v === "fix")
                }}
                variant="outline"
                size="sm"
              >
                <ToggleGroupItem value="broken">LLM Failure</ToggleGroupItem>
                <ToggleGroupItem value="fix">Skill Fix</ToggleGroupItem>
              </ToggleGroup>
            </div>
          </CardHeader>

          <CardContent className="grid gap-4 md:grid-cols-[0.95fr_1.45fr]">
            <div className="flex flex-col gap-1">
              {AUDIT_RULES.map((rule) => (
                <Button
                  key={rule.id}
                  variant={selectedRule.id === rule.id ? "secondary" : "ghost"}
                  size="sm"
                  className="justify-between"
                  onClick={() => setSelectedRuleId(rule.id)}
                >
                  <span className="truncate font-mono text-xs">{rule.id}</span>
                  <Badge variant={rule.severity === "error" ? "destructive" : "outline"}>
                    {rule.severity}
                  </Badge>
                </Button>
              ))}
            </div>

            <div className="flex flex-col justify-between gap-4 rounded-lg border bg-muted/40 p-4">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{selectedRule.title}</span>
                  <Badge variant={showFix ? "default" : "destructive"}>
                    {showFix ? (
                      <>
                        <ShieldCheckIcon data-icon="inline-start" />
                        Passed Check
                      </>
                    ) : (
                      <>
                        <ShieldAlertIcon data-icon="inline-start" />
                        Flagged
                      </>
                    )}
                  </Badge>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">{selectedRule.summary}</p>
              </div>

              <pre className="overflow-x-auto rounded-md border bg-background p-3.5 font-mono text-xs leading-relaxed text-foreground">
                {showFix ? selectedRule.fixedSnippet : selectedRule.brokenSnippet}
              </pre>

              <p className="text-xs text-muted-foreground">
                All bundled templates in <code>assets/templates/</code> pass all 9 checks with 0 errors and 0 warnings.
              </p>
            </div>
          </CardContent>

          <Separator />

          <CardFooter className="flex items-center justify-between py-3">
            <code className="font-mono text-xs text-muted-foreground">
              python3 scripts/audit_game.py ./my-game --strict
            </code>
            <Button
              size="sm"
              variant="outline"
              onClick={() => copyText("python3 scripts/audit_game.py ./my-game --strict", "audit_game command")}
            >
              <CheckIcon data-icon="inline-start" />
              Copy Audit Command
            </Button>
          </CardFooter>
        </Card>
      </TabsContent>
    </Tabs>
  )
}
