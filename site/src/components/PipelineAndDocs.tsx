import * as React from "react"
import { ArrowRightIcon, CheckCircle2Icon, FileCode2Icon, LayersIcon } from "lucide-react"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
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
import { Separator } from "@/components/ui/separator"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  ECOSYSTEM_SYNTHESIS,
  GITHUB_REPO_URL,
  REFERENCE_MODULES,
  WORKFLOW_PHASES,
} from "@/data/skill-data"

export function PipelineAndDocs() {
  const [activePhase, setActivePhase] = React.useState(WORKFLOW_PHASES[0].id)
  const [activeRef, setActiveRef] = React.useState(REFERENCE_MODULES[0].file)

  const currentPhase = React.useMemo(
    () => WORKFLOW_PHASES.find((p) => p.id === activePhase) ?? WORKFLOW_PHASES[0],
    [activePhase]
  )

  const currentRef = React.useMemo(
    () => REFERENCE_MODULES.find((r) => r.file === activeRef) ?? REFERENCE_MODULES[0],
    [activeRef]
  )

  return (
    <div className="flex flex-col gap-24">
      {/* 7-Phase Operating Procedure */}
      <section id="pipeline" className="flex flex-col gap-6 pt-4">
        <div className="flex flex-col gap-2">
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Seven phases from prompt to verified build
          </h2>
          <p className="max-w-[65ch] text-base text-muted-foreground">
            <code>SKILL.md</code> stays lean at 152 lines and pulls in only the 2D or 3D reference files required by the active step.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-[0.85fr_1.35fr]">
          <div className="flex flex-col gap-1.5">
            {WORKFLOW_PHASES.map((phase) => (
              <Button
                key={phase.id}
                variant={phase.id === currentPhase.id ? "secondary" : "ghost"}
                className="h-auto justify-between px-3 py-2.5 text-left"
                onClick={() => setActivePhase(phase.id)}
              >
                <span className="flex items-center gap-3 truncate">
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    0{phase.step}
                  </span>
                  <span className="truncate text-sm font-medium">{phase.title}</span>
                </span>
                <ArrowRightIcon data-icon="inline-end" />
              </Button>
            ))}
          </div>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="outline" className="font-mono tabular-nums">
                  Phase 0{currentPhase.step}
                </Badge>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="secondary" className="font-mono">
                    {currentPhase.reference}
                  </Badge>
                  {currentPhase.script && (
                    <Badge variant="default" className="font-mono">
                      {currentPhase.script}
                    </Badge>
                  )}
                </div>
              </div>
              <CardTitle className="text-xl">{currentPhase.title}</CardTitle>
              <CardDescription>{currentPhase.summary}</CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
                  Phase Outputs
                </span>
                <div className="flex flex-col gap-2">
                  {currentPhase.outputs.map((out) => (
                    <div key={out} className="flex items-center gap-2 text-sm">
                      <CheckCircle2Icon className="size-4 shrink-0 text-primary" />
                      <span>{out}</span>
                    </div>
                  ))}
                </div>
              </div>

              <Separator />

              <div className="rounded-lg border bg-muted/40 p-3.5 text-xs leading-relaxed text-muted-foreground">
                <span className="font-semibold text-foreground">Guardrail: </span>
                {currentPhase.guardrail}
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Progressive-Disclosure Reference Specification Index */}
      <section id="references" className="flex flex-col gap-6 pt-4">
        <div className="flex flex-col gap-2">
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
            On-demand reference modules
          </h2>
          <p className="max-w-[65ch] text-base text-muted-foreground">
            2,344 lines of practitioner specifications organized one level deep, loaded conditionally so context windows stay clean.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Module</TableHead>
                    <TableHead>Loaded In</TableHead>
                    <TableHead className="text-right">Size</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {REFERENCE_MODULES.map((mod) => (
                    <TableRow
                      key={mod.file}
                      className="cursor-pointer"
                      data-state={mod.file === currentRef.file ? "selected" : undefined}
                      onClick={() => setActiveRef(mod.file)}
                    >
                      <TableCell className="font-medium">
                        <div className="flex flex-col gap-0.5">
                          <span className="text-sm">{mod.title}</span>
                          <span className="font-mono text-xs text-muted-foreground">{mod.file}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{mod.whenToLoad}</TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums">
                        {mod.lines} ln
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card className="flex flex-col justify-between">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <Badge variant="secondary" className="font-mono tabular-nums">
                  {currentRef.lines} lines
                </Badge>
                <Badge variant="outline">{currentRef.whenToLoad}</Badge>
              </div>
              <CardTitle className="text-xl">{currentRef.title}</CardTitle>
              <CardDescription className="font-mono text-xs">{currentRef.file}</CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-2.5">
              {currentRef.highlights.map((item) => (
                <div key={item} className="flex items-center gap-2.5 text-sm text-muted-foreground">
                  <LayersIcon className="size-4 shrink-0 text-primary" />
                  <span>{item}</span>
                </div>
              ))}
            </CardContent>

            <CardFooter className="border-t pt-4">
              <Button asChild size="sm" variant="outline">
                <a
                  href={`${GITHUB_REPO_URL}/blob/main/browser-game-creator/${currentRef.file}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <FileCode2Icon data-icon="inline-start" />
                  Read Module on GitHub
                </a>
              </Button>
            </CardFooter>
          </Card>
        </div>
      </section>

      {/* Ecosystem Synthesis */}
      <section id="synthesis" className="flex flex-col gap-6 pt-4">
        <div className="flex flex-col gap-2">
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Synthesized from five web-game skill ecosystems
          </h2>
          <p className="max-w-[65ch] text-base text-muted-foreground">
            Combines deterministic browser QA, zero-build portability, game feel, and graphics API guards without multi-skill router collisions.
          </p>
        </div>

        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ecosystem Inspiration</TableHead>
                  <TableHead>Strength Adopted</TableHead>
                  <TableHead>Gap Solved Here</TableHead>
                  <TableHead className="text-right">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ECOSYSTEM_SYNTHESIS.map((row) => (
                  <TableRow key={row.source}>
                    <TableCell className="font-mono text-xs font-medium">{row.source}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{row.strengthAdopted}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{row.gapSolved}</TableCell>
                    <TableCell className="text-right">
                      <Badge variant="secondary">{row.status}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </section>

      {/* Architectural Q&A */}
      <section id="faq" className="flex flex-col gap-6 pt-4">
        <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Architecture and usage notes
        </h2>

        <Card>
          <CardContent className="pt-2">
            <Accordion type="single" collapsible>
              <AccordionItem value="item-1">
                <AccordionTrigger>
                  Why is the inner skill inside a browser-game-creator/ subfolder?
                </AccordionTrigger>
                <AccordionContent className="max-w-[70ch] text-sm text-muted-foreground">
                  Following the Agent Skills spec, the skill folder itself stays free of repository-level docs like README.md so agents never spend context tokens reading installation notes. Copy or symlink the inner folder directly into your agent skills directory.
                </AccordionContent>
              </AccordionItem>
              <AccordionItem value="item-2">
                <AccordionTrigger>
                  Does it require Node.js or external APIs to generate assets?
                </AccordionTrigger>
                <AccordionContent className="max-w-[70ch] text-sm text-muted-foreground">
                  No. All bundled Python CLI scripts use only the Python 3 standard library, zero-build templates run via native ES modules over any HTTP server, and procedural Canvas/SVG textures plus the Web Audio SoundEngine synthesize visuals and SFX offline.
                </AccordionContent>
              </AccordionItem>
              <AccordionItem value="item-3">
                <AccordionTrigger>
                  How do agents playtest games deterministically?
                </AccordionTrigger>
                <AccordionContent className="max-w-[70ch] text-sm text-muted-foreground">
                  Every template exposes window.render_game_to_text() and window.advanceTime(ms) backed by a Mulberry32 seeded PRNG and fixed 1/60s simulation ticks, allowing Playwright or browser subagents to step exact frames and inspect coordinates without flaky timers.
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </CardContent>
          <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <span className="text-xs text-muted-foreground">
              Validated with skill-creator, skill-auditor (A+), and skill-security-auditor (OK TO INSTALL).
            </span>
            <Button asChild size="sm" variant="outline">
              <a href={`${GITHUB_REPO_URL}/blob/main/browser-game-creator/SKILL.md`} target="_blank" rel="noreferrer">
                <FileCode2Icon data-icon="inline-start" />
                Inspect SKILL.md on GitHub
              </a>
            </Button>
          </CardFooter>
        </Card>
      </section>
    </div>
  )
}
