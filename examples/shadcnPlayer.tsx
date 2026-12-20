// A "now playing" card: gradients, icons and rounded art that plain markdown could never do.
import { Pause, Play, SkipBack, SkipForward, Heart } from "lucide-react";
import { Rendered, Row, useSavedState } from "../src/index.ts";
import { Button } from "./ui/button.tsx";
import { Card } from "./ui/card.tsx";
import { Progress } from "./ui/progress.tsx";

const QUEUE = [
  { title: "Merge Conflict", artist: "The Rebasers", art: "from-orange-400 via-pink-500 to-violet-600", at: 38 },
  { title: "Green Checks", artist: "CI/CD", art: "from-emerald-400 via-teal-500 to-cyan-600", at: 12 },
  { title: "Works On My Machine", artist: "Localhost", art: "from-sky-400 via-indigo-500 to-purple-600", at: 71 },
];

export function ShadcnPlayerApp() {
  const [i, setI] = useSavedState("i", 0);
  const [playing, setPlaying] = useSavedState("playing", true);
  const [liked, setLiked] = useSavedState<Record<number, boolean>>("liked", {});
  const track = QUEUE[i];
  const icon = (alt: string, onClick: () => void, node: React.ReactNode, variant: "ghost" | "default" = "ghost") => (
    <Rendered alt={alt} onClick={onClick}>
      <Button size="icon" variant={variant} className={variant === "default" ? "rounded-full size-10" : "rounded-full"}>
        {node}
      </Button>
    </Rendered>
  );
  return (
    <>
      <Rendered alt={`${playing ? "Playing" : "Paused"}: ${track.title} by ${track.artist}`}>
        <Card className="w-[420px] flex-row items-center gap-4 p-4">
          <div className={`size-20 shrink-0 rounded-lg bg-gradient-to-br ${track.art} shadow-md`} />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div>
              <div className="truncate font-semibold">{track.title}</div>
              <div className="text-muted-foreground text-sm">{track.artist}</div>
            </div>
            <Progress value={track.at} className="h-1.5" />
            <div className="text-muted-foreground flex justify-between text-xs tabular-nums">
              <span>{playing ? "▶ playing" : "❚❚ paused"}</span>
              <span>
                {i + 1} / {QUEUE.length}
              </span>
            </div>
          </div>
        </Card>
      </Rendered>
      <Row>
        {icon("Previous", () => setI((n) => (n + QUEUE.length - 1) % QUEUE.length), <SkipBack className="size-4" />)}
        {icon(
          playing ? "Pause" : "Play",
          () => setPlaying((p) => !p),
          playing ? <Pause className="size-4" /> : <Play className="size-4" />,
          "default",
        )}
        {icon("Next", () => setI((n) => (n + 1) % QUEUE.length), <SkipForward className="size-4" />)}
        {icon(
          liked[i] ? "Unlike" : "Like",
          () => setLiked((l) => ({ ...l, [i]: !l[i] })),
          <Heart className={`size-4 ${liked[i] ? "fill-red-500 text-red-500" : ""}`} />,
        )}
      </Row>
    </>
  );
}
