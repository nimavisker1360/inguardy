import Image from "next/image";
import logoMark from "@/public/images/logo_alpha.png";

export function InguardyBrand({ onDark = false }: { onDark?: boolean }) {
  return (
    <span
      dir="ltr"
      className={`inline-flex shrink-0 items-center gap-2${onDark ? " brightness-0 invert" : ""}`}
    >
      <span className="relative h-7 w-4 overflow-hidden">
        {/* Align the visible mark within the PNG's transparent canvas. */}
        <Image
          src={logoMark}
          alt=""
          width={60}
          height={75}
          priority
          className="absolute -left-[22.6px] -top-[25.9px] h-auto w-[60px] max-w-none"
        />
      </span>
      <Image
        src="/images/logo.png"
        alt=""
        width={515}
        height={141}
        priority
        className="h-7 w-auto"
      />
    </span>
  );
}
