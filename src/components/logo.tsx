import { FlameIcon } from "./icons";

/** Stand-in for the APS SmartHub logo (Figma "Logo stand-in"). Swap in the real logo file when APS provides it. */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-brand ${className}`}>
      <FlameIcon />
      <span className="text-lg font-extrabold leading-7">APS SmartHub</span>
    </span>
  );
}
