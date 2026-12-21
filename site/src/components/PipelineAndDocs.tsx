import * as React from "react"
import { ArrowRightIcon, BookOpenIcon, CheckCircle2Icon, FileCode2Icon, LayersIcon } from "lucide-react"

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
  const currentPhase = React.useMemo(
    () => WORKFLOW_PHASES.find((p) => p.id === activePhase) ?? WORKFLOW_PHASES[0],
    [activePhase]
  )

  return (
    <div className="flex flex-col gap-16">
      {/* 7-Phase Progressive Disclosure Workflow */}
      <section id="pipeline" className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Badge variant="outline">7-Phase Operating Procedure</Badge>
            <Badge variant="secondary">Progressive Disclosure</Badge>
          </div>
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            From Prompt to Verified Playable Build
          </h2>
          <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
            <code>SKILL.md</code> stays lean at 152 lines and loads only the exact 2D or 3D reference needed for each phase.
          </p>
        </div>

        <div className="grid gap-4 lg:grid-cols-[0.9fr_1.3fr]">
          <div className="flex flex-col gap-2">
            {WORKFLOW_PHASES.map((phase) => (
              <Button
                key={phase.id}
                variant={phase.id === currentPhase.id ? "secondary" : "ghost"}
                className="h-auto justify-between px-3 py-2.5 text-left"
                onClick={() => setActivePhase(phase.id)}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Badge variant={phase.id === currentPhase.id ? "default" : "outline"}>
                    0{phase.step}
                  </Badge>
                  <span className="truncate text-sm font-medium">{phase.title}</span>
                </span>
                <ArrowRightIcon data-icon="inline-end" />
              </Button>
            ))}
          </div>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="outline">Phase 0{currentPhase.step}</Badge>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="secondary">{currentPhase.reference}</Badge>
                  {currentPhase.script && <Badge variant="default">{currentPhase.script}</Badge>}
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

              <div className="rounded-lg border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
                <span className="font-semibold text-foreground">Guardrail: </span>
                {currentPhase.guardrail}
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Reference Modules */}
      <section id="references" className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Badge variant="outline">2,344 Lines of Practitioner Specs</Badge>
          </div>
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            On-Demand Reference Modules
          </h2>
          <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
            Every reference file sits one level deep from <code>SKILL.md</code> with a table of contents and zero duplicated rules.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {REFERENCE_MODULES.map((mod) => (
            <Card key={mod.file} className="flex flex-col justify-between">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="secondary">{mod.lines} lines</Badge>
                  <BookOpenIcon className="size-4 text-muted-foreground" />
                </div>
                <CardTitle className="text-base">{mod.title}</CardTitle>
                <CardDescription className="font-mono text-xs">{mod.file}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                {mod.highlights.map((item) => (
                  <div key={item} className="flex items-center gap-2 text-xs text-muted-foreground">
                    <LayersIcon className="size-3.5 shrink-0 text-primary" />
                    <span>{item}</span>
                  </div>
                ))}
              </CardContent>
              <CardFooter className="border-t pt-3">
                <span className="text-xs text-muted-foreground">{mod.whenToLoad}</span>
              </CardFooter>
            </Card>
          ))}
        </div>
      </section>

      {/* Ecosystem Synthesis Comparison */}
      <section id="synthesis" className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Badge variant="outline" className="w-fit">Ecosystem Synthesis</Badge>
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Built From the Best Patterns Across Web-Game Skills
          </h2>
          <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
            Combines deterministic browser QA, zero-build portability, AAA game feel, and graphics API guards without multi-skill router bloat.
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

      {/* FAQ Accordion */}
      <section id="faq" className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Badge variant="outline" className="w-fit">Architecture &amp; Usage</Badge>
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Frequently Asked Questions
          </h2>
        </div>

        <Card>
          <CardContent className="pt-2">
            <Accordion type="single" collapsible>
              <AccordionItem value="item-1">
                <AccordionTrigger>
                  Why is the inner skill inside a browser-game-creator/ subfolder?
                </AccordionTrigger>
                <AccordionContent className="text-sm text-muted-foreground">
                  Following the Agent Skills spec, the skill folder itself stays free of repository-level docs like README.md so agents never waste context tokens reading installation notes. You copy or symlink the inner folder directly into your agent skills directory.
                </AccordionContent>
              </AccordionItem>
              <AccordionItem value="item-2">
                <AccordionTrigger>
                  Does it require Node.js or external APIs to generate assets?
                </AccordionTrigger>
                <AccordionContent className="text-sm text-muted-foreground">
                  No. All bundled Python CLI scripts use only the Python 3 standard library, zero-build templates run via native ES modules over any HTTP server, and procedural Canvas/SVG textures plus the Web Audio SoundEngine generate visuals and SFX completely offline.
                </AccordionContent>
              </AccordionItem>
              <AccordionItem value="item-3">
                <AccordionTrigger>
                  How do agents playtest games deterministically?
                </AccordionTrigger>
                <AccordionContent className="text-sm text-muted-foreground">
                  Every template exposes window.render_game_to_text() and window.advanceTime(ms) backed by a Mulberry32 seeded PRNG and fixed 1/60s simulation ticks, allowing Playwright or browser subagents to step exact frames and inspect coordinates without flaky timers.
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </CardContent>
          <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <span className="text-xs text-muted-foreground">
              Audited to A+ quality and OK TO INSTALL security standards.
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
