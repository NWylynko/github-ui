// shadcn/ui + Tailwind, rendered to pictures by headless Chromium via <Rendered>.
import { Rocket, RotateCcw, ScrollText } from "lucide-react";
import { Rendered, Row, useSavedState } from "../src/index.ts";
import { Badge } from "./ui/badge.tsx";
import { Button } from "./ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card.tsx";
import { Progress } from "./ui/progress.tsx";

const STAGES = ["Build", "Test", "Canary 5%", "Canary 50%", "Production"];

export function ShadcnReleaseApp() {
  const [stage, setStage] = useSavedState("stage", 2);
  const [rolledBack, setRolledBack] = useSavedState("rolledBack", false);
  const done = stage >= STAGES.length;
  return (
    <>
      <Rendered alt={`Release v2.4.0: ${rolledBack ? "rolled back" : done ? "live" : `at ${STAGES[stage]}`}`}>
        <Card className="w-[560px]">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-lg">Release v2.4.0</CardTitle>
              <Badge variant={rolledBack ? "destructive" : done ? "default" : "secondary"}>
                {rolledBack ? "rolled back" : done ? "live" : "rolling out"}
              </Badge>
            </div>
            <CardDescription>api-gateway · 14 commits · by @nick</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Progress value={rolledBack ? 0 : (Math.min(stage, STAGES.length) / STAGES.length) * 100} />
            <div className="grid grid-cols-5 gap-2 text-center text-xs">
              {STAGES.map((s, i) => (
                <div
                  key={s}
                  className={i < stage && !rolledBack ? "text-foreground font-medium" : "text-muted-foreground"}
                >
                  <div
                    className={`mx-auto mb-1 size-2.5 rounded-full ${i < stage && !rolledBack ? "bg-emerald-500" : i === stage && !rolledBack ? "bg-amber-400" : "bg-muted"}`}
                  />
                  {s}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </Rendered>
      <Row>
        {!done && !rolledBack && (
          <Rendered alt={`Promote to ${STAGES[stage]}`} onClick={() => setStage((s) => s + 1)}>
            <Button>
              <Rocket className="size-4" />
              Promote to {STAGES[stage]}
            </Button>
          </Rendered>
        )}
        <Rendered alt="Roll back" onClick={() => setRolledBack(true)}>
          <Button variant="outline">
            <RotateCcw className="size-4" />
            Roll back
          </Button>
        </Rendered>
        <Rendered alt="View logs" onClick={() => {}}>
          <Button variant="ghost">
            <ScrollText className="size-4" />
            Logs
          </Button>
        </Rendered>
      </Row>
    </>
  );
}
