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
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[560px] studio-radial" />

      {/* Studio Navigation Bar */}
      <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <a href="#" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <span className="flex size-8 items-center justify-center rounded-lg border bg-card">
              <Gamepad2Icon className="size-4 text-primary" />
            </span>
            <span className="text-sm sm:text-base">browser-game-creator</span>
          </a>

          <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
            <a href="#lab" className="transition-colors hover:text-foreground">
              Tooling Lab
            </a>
            <a href="#pipeline" className="transition-colors hover:text-foreground">
              Workflow
            </a>
            <a href="#references" className="transition-colors hover:text-foreground">
              References
            </a>
            <a href="#synthesis" className="transition-colors hover:text-foreground">
              Ecosystem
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

      <main className="relative mx-auto flex max-w-6xl flex-col gap-24 px-4 py-10 sm:px-6 lg:py-14">
        {/* First Viewport: Editorial Thesis + Full-Width Live Playable Stage */}
        <section className="flex flex-col gap-8">
          <div className="grid items-end gap-6 lg:grid-cols-[1.35fr_0.8fr]">
            <h1 className="text-4xl leading-[1.03] font-bold tracking-[-0.035em] sm:text-5xl lg:text-[3.5rem]">
              Deterministic 60 fps browser games, verified live.
            </h1>

            <div className="flex flex-col gap-4">
              <p className="max-w-[52ch] text-base leading-relaxed text-muted-foreground">
                An Agent Skill and zero-dependency Python CLI kit for Canvas 2D, Phaser, PixiJS, Three.js, and Babylon.js—complete with procedural Web Audio and live{" "}
                <code>render_game_to_text()</code> verification.
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <Button asChild size="lg">
                  <a href="#lab">
                    <PlayIcon data-icon="inline-start" />
                    Open Tooling Lab
                  </a>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <a href={`${GITHUB_REPO_URL}/tree/main/browser-game-creator`} target="_blank" rel="noreferrer">
                    Skill Source
                    <ExternalLinkIcon data-icon="inline-end" />
                  </a>
                </Button>
              </div>
            </div>
          </div>

          <HeroArcadeStage />

          {/* Grounded Quick-Install Bar */}
          <div className="flex flex-col justify-between gap-3 rounded-xl border bg-card p-3.5 sm:flex-row sm:items-center">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <TerminalIcon className="size-4 text-primary" />
                <span className="text-sm font-medium">Install Skill</span>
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
              <Badge variant="outline" className="hidden font-mono text-xs xl:inline-flex">
                {currentInstall.path}
              </Badge>
            </div>

            <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
              <code className="max-w-full truncate rounded-md border bg-muted/50 px-3 py-1.5 font-mono text-xs text-foreground">
                {currentInstall.command}
              </code>
              <Button size="icon" variant="secondary" aria-label="Copy install command" onClick={copyInstall}>
                {copied ? <CheckIcon /> : <CopyIcon />}
              </Button>
            </div>
          </div>
        </section>

        {/* Interactive Tooling Workbench */}
        <section id="lab" className="flex flex-col gap-6 pt-4">
          <div className="flex flex-col gap-2">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Test the bundled scripts interactively
            </h2>
            <p className="max-w-[65ch] text-base text-muted-foreground">
              Simulate jump kinematics, assemble exact scaffold commands, and compare broken AI patterns against the 9-rule preflight auditor.
            </p>
          </div>

          <InteractiveSkillLab />
        </section>

        <PipelineAndDocs />
      </main>

      <footer className="mt-20 border-t bg-card/50">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 py-8 text-xs text-muted-foreground sm:flex-row sm:items-center sm:px-6">
          <span>
            browser-game-creator — 152-line SKILL.md, 6 progressive references, 3 Python stdlib scripts, 3 starter templates.
          </span>
          <div className="flex items-center gap-5">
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
