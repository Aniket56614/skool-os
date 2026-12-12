import Image from "next/image";
import { cn } from "@/lib/utils";

export type Shot = { src: string; w: number; h: number; alt: string };

/** One view on a stage: a desktop screenshot, or one or two phone screenshots. */
export type Scene = { key: string; shots: Shot[]; phone?: boolean; caption?: string };

/**
 * A tinted panel that crossfades between scenes. Every scene stays mounted so
 * switching never waits on an image load. Desktop shots sit inset and bleed
 * off the right edge; phones stand centred and bleed off the bottom.
 */
export function ShotStage({ scenes, active, className, desktopWidth = "118%" }: { scenes: Scene[]; active: number; className?: string; desktopWidth?: string }) {
  return (
    <div className={cn("relative overflow-clip rounded-3xl bg-(--sk-tint)", className)}>
      {scenes.map((s, i) => (
        <div
          key={s.key}
          aria-hidden={i !== active}
          className={cn(
            "absolute inset-0 transition-[opacity,translate,scale] duration-600 ease-[cubic-bezier(0.2,0.7,0.2,1)]",
            i === active ? "translate-y-0 scale-100 opacity-100" : "pointer-events-none translate-y-4 scale-[0.98] opacity-0",
          )}
        >
          {s.phone ? (
            <div className="absolute inset-x-0 top-[8%] flex justify-center gap-[5%]">
              {s.shots.map((shot, j) => (
                <div key={shot.src} className={cn("sk-phone w-[40%] max-w-64", s.shots.length > 1 && "w-[34%]", j > 0 && "mt-[8%] max-sm:hidden")}>
                  <div>
                    <Image src={shot.src} width={shot.w} height={shot.h} alt={shot.alt} unoptimized className="block h-auto w-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className={cn("sk-frame absolute top-[9%] left-[7%] origin-top-left", i === active && "sk-kb")} style={{ width: desktopWidth }}>
              <Image src={s.shots[0].src} width={s.shots[0].w} height={s.shots[0].h} alt={s.shots[0].alt} unoptimized className="block h-auto w-full" />
            </div>
          )}
          {s.caption && (
            <p className="absolute bottom-4 left-4 rounded-full bg-background/90 px-3 py-1.5 text-xs font-medium text-foreground shadow-sm backdrop-blur">
              {s.caption}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
