import { Logo } from "@/components/logo";

/**
 * SmartHub-style sign-in frame: a light card on a dark background with soft
 * red and blue streaks. The streaks are drawn here; APS's own background image
 * can replace them.
 */
export default function LoginLayout({ children }: LayoutProps<"/login">) {
  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-[#1b1a1b] px-4 py-10">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -left-24 top-[8%] h-16 w-[28rem] -rotate-[20deg] rounded-full bg-[#2c4a78]/50 blur-2xl" />
        <div className="absolute -left-32 top-[52%] h-40 w-[48rem] rotate-[8deg] rounded-full bg-[#8a2318]/60 blur-3xl" />
        <div className="absolute -right-24 top-[10%] h-56 w-[36rem] -rotate-[12deg] rounded-full bg-[#5a1c18]/50 blur-3xl" />
        <div className="absolute -bottom-10 right-[-10%] h-40 w-[52rem] -rotate-[3deg] rounded-full bg-[#9a2a1c]/55 blur-3xl" />
      </div>
      <div className="relative w-full max-w-[340px] rounded-lg bg-[#ebebeb] px-6 py-8 text-center shadow-2xl">
        <Logo className="justify-center" />
        <p className="mt-3 font-heading text-[15px] leading-6 text-foreground">
          Created for First Responders, by First Responders
        </p>
        <div className="mt-5 text-left">{children}</div>
      </div>
    </div>
  );
}
