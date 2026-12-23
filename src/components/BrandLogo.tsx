import { useId } from "react";

// The company's mark (owner's artwork, 2026-12-23): a shield with a cut-out T. Pale gold disappears on white, so light pages put it on a dark tile (.px-mark, .brand-mark).
// Platinum is for the big mark in the backdrop. The same shape is in public/favicon.svg and public/app-icon.png; a new logo changes those three files and nothing else.
const metals = {
  gold: ["#FFF3C8", "#F2C969", "#B5832A", "#F7DC8E"],
  platinum: ["#FFFFFF", "#DDE1E6", "#9BA2AC", "#F0F2F5"],
};

export function BrandLogo({ metal = "gold" }: { metal?: keyof typeof metals }) {
  const paint = useId();
  const [a, b, c, d] = metals[metal];
  return (
    <svg viewBox="26 18 148 168" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={paint} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={a} /><stop offset=".38" stopColor={b} /><stop offset=".7" stopColor={c} /><stop offset="1" stopColor={d} />
        </linearGradient>
      </defs>
      <path fill={`url(#${paint})`} fillRule="evenodd" d="M30 22H170V108L100 182L30 108ZM54 52H146L136 74H64ZM88 80H112L100 152Z" />
    </svg>
  );
}
