import { cn } from "cn";
import black from "@/assets/lime-black.webp";
import green from "@/assets/lime-green.webp";
import shape from "@/assets/lime-shape.webp";

/** The team's logo. Team rules: only lime green, black or white, never stretched, and tilted by 20° or not at all. */
export function Lime({ className }: { className?: string }) {
  return <img src={green} width={946} height={602} alt="1678 Citrus Circuits" className={cn("h-auto flex-none", className)} />;
}

/** The big black logo on lime green, with a shadow under it. */
export function LimeOnGreen({ className }: { className?: string }) {
  return (
    <div className={cn("float relative", className)}>
      <img src={shape} alt="" className="absolute inset-0 size-full drop-shadow-[0_26px_20px_rgb(6_70_2/0.55)]" />
      <img src={black} width={946} height={602} alt="1678 Citrus Circuits" className="relative h-auto w-full" />
    </div>
  );
}
