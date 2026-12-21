import * as React from "react"
import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  Gamepad2Icon,
  GitBranchIcon,
  MoonIcon,
  PlayIcon,
  SunIcon,
  TerminalIcon,
} from "lucide-react"
import { toast } from "sonner"

import { HeroArcadeStage } from "@/components/HeroArcadeStage"
import { InteractiveSkillLab } from "@/components/InteractiveSkillLab"
import { PipelineAndDocs } from "@/components/PipelineAndDocs"
import { useTheme } from "@/components/theme-provider"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { GITHUB_REPO_URL, INSTALL_TARGETS } from "@/data/skill-data"

export function App() {
  const { theme, setTheme } = useTheme()
  const [installId, setInstallId] = React.useState<"antigravity" | "agents" | "claude">("antigravity")
  const [copied, setCopied] = React.useState(false)

  const currentInstall = React.useMemo(
    () => INSTALL_TARGETS.find((t) => t.id === installId) ?? INSTALL_TARGETS[0],
    [installId]
  )

  const copyInstall = () => {
    void navigator.clipboard.writeText(currentInstall.command).then(() => {
      setCopied(true)
      toast.success(`Copied ${currentInstall.label} install command`)
      window.setTimeout(() => setCopied(false), 1800)
    })
  }

  return (
    <div className="relative min-h-screen bg-background text-foreground">
      <div className="pointer-events-none absolute inset-0 studio-grid opacity-35" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[520px] studio-radial" />

      {/* Sticky Studio Header */}
      <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <a href="#" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <span className="flex size-8 items-center justify-center rounded-lg border bg-card">
              <Gamepad2Icon className="size-4 text-primary" />
            </span>
            <span className="text-sm sm:text-base">browser-game-creator</span>
            <Badge variant="secondary" className="hidden sm:inline-flex">
              A+ Skill
            </Badge>
          </a>

          <nav className="hidden items-center gap-5 text-sm text-muted-foreground md:flex">
            <a href="#lab" className="transition-colors hover:text-foreground">
              Interactive Lab
            </a>
            <a href="#pipeline" className="transition-colors hover:text-foreground">
              7-Phase Flow
            </a>
            <a href="#references" className="transition-colors hover:text-foreground">
              References
            </a>
            <a href="#synthesis" className="transition-colors hover:text-foreground">
              Synthesis
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Toggle color theme"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? <SunIcon /> : <MoonIcon />}
            </Button>

            <Button asChild size="sm" variant="outline">
              <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer">
                <GitBranchIcon data-icon="inline-start" />
                GitHub
              </a>
            </Button>
          </div>
        </div>
      </header>

      <main className="relative mx-auto flex max-w-6xl flex-col gap-20 px-4 py-12 sm:px-6 lg:py-16">
        {/* Hero Split */}
        <section className="grid items-start gap-8 lg:grid-cols-[0.95fr_1.15fr]">
          <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="default">Agent Skill + CLI Kit</Badge>
              <Badge variant="outline">2D Canvas • Phaser • PixiJS</Badge>
              <Badge variant="outline">3D Three.js • Babylon.js</Badge>
            </div>

            <div className="flex flex-col gap-3">
              <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
                Ship deterministic 60 fps browser games on the first run.
              </h1>
              <p className="text-base leading-relaxed text-muted-foreground sm:text-lg">
                A progressive-disclosure Agent Skill with Python physics calculators, zero-build &amp; Vite+TS templates, procedural Web Audio SFX, a 9-rule static preflight auditor, and live <code>render_game_to_text()</code> playtesting.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button asChild size="lg">
                <a href="#lab">
                  <PlayIcon data-icon="inline-start" />
                  Open Interactive Skill Lab
                </a>
              </Button>
              <Button asChild size="lg" variant="outline">
                <a href={`${GITHUB_REPO_URL}/tree/main/browser-game-creator`} target="_blank" rel="noreferrer">
                  Browse Skill Folder
                  <ExternalLinkIcon data-icon="inline-end" />
                </a>
              </Button>
            </div>

            {/* Quick Install Card */}
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <TerminalIcon className="size-4 text-primary" />
                    <CardTitle className="text-sm">Quick Install</CardTitle>
                  </div>
                  <ToggleGroup
                    type="single"
                    value={installId}
                    onValueChange={(v) => {
                      if (v === "antigravity" || v === "agents" || v === "claude") setInstallId(v)
                    }}
                    variant="outline"
                    size="sm"
                  >
                    {INSTALL_TARGETS.map((t) => (
                      <ToggleGroupItem key={t.id} value={t.id}>
                        {t.label}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </div>
                <CardDescription className="font-mono text-xs">{currentInstall.path}</CardDescription>
              </CardHeader>
              <CardContent className="flex items-center justify-between gap-2">
                <code className="truncate rounded-md border bg-muted/50 px-3 py-2 font-mono text-xs text-foreground">
                  {currentInstall.command}
                </code>
                <Button size="icon" variant="secondary" aria-label="Copy install command" onClick={copyInstall}>
                  {copied ? <CheckIcon /> : <CopyIcon />}
                </Button>
              </CardContent>
            </Card>

            {/* Key Metrics Strip */}
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-lg border bg-card p-3">
                <div className="text-xl font-bold">152</div>
                <div className="text-xs text-muted-foreground">Lean SKILL.md lines</div>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <div className="text-xl font-bold">9 Checks</div>
                <div className="text-xs text-muted-foreground">Static preflight gate</div>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <div className="text-xl font-bold">0 Deps</div>
                <div className="text-xs text-muted-foreground">Python stdlib scripts</div>
              </div>
            </div>
          </div>

          <HeroArcadeStage />
        </section>

        <Separator />

        {/* Interactive Skill Workbench */}
        <section id="lab" className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <Badge variant="outline" className="w-fit">Interactive Tooling Workbench</Badge>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Test the Skill&apos;s Bundled Scripts Live
            </h2>
            <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
              Experiment with jump kinematics, build scaffold commands, and inspect how the preflight auditor catches broken AI game patterns.
            </p>
          </div>

          <InteractiveSkillLab />
        </section>

        <Separator />

        <PipelineAndDocs />
      </main>

      <footer className="border-t bg-card/50">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 py-8 text-xs text-muted-foreground sm:flex-row sm:items-center sm:px-6">
          <span>
            Built with React, Vite, Three.js, and <code>shadcn/ui</code> — deployed via GitHub Pages.
          </span>
          <div className="flex items-center gap-4">
            <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer" className="hover:text-foreground">
              Repository
            </a>
            <a
              href={`${GITHUB_REPO_URL}/blob/main/browser-game-creator/SKILL.md`}
              target="_blank"
              rel="noreferrer"
              className="hover:text-foreground"
            >
              SKILL.md
            </a>
          </div>
        </div>
      </footer>
    </div>
  )
}

export default App
