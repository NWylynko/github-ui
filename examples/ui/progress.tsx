// shadcn/ui Progress, minus Radix (a static picture has no need for its accessibility wiring).
import { cn } from "./utils.ts";

export function Progress({ value, className }: { value: number; className?: string }) {
  return (
    <div
      data-slot="progress"
      className={cn("bg-primary/20 relative h-2 w-full overflow-hidden rounded-full", className)}
    >
      <div data-slot="progress-indicator" className="bg-primary h-full transition-all" style={{ width: `${value}%` }} />
    </div>
  );
}
