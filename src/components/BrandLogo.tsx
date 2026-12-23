import { useId } from "react";

// The company's mark (owner's artwork, 2026-12-23): a shield with a cut-out T. Pale gold disappears on white, so light pages put it on a dark tile (.px-mark, .brand-mark).
// The same shape is in public/favicon.svg, public/app-icon.png and src/assets/brand-emblem.webp; change all four together.
export function BrandLogo() {
  const gold = useId();
  return (
    <svg viewBox="26 18 148 168" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gold} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFF3C8" /><stop offset=".38" stopColor="#F2C969" /><stop offset=".7" stopColor="#B5832A" /><stop offset="1" stopColor="#F7DC8E" />
        </linearGradient>
      </defs>
      <path fill={`url(#${gold})`} fillRule="evenodd" d="M30 22H170V108L100 182L30 108ZM54 52H146L136 74H64ZM88 80H112L100 152Z" />
    </svg>
  );
}
