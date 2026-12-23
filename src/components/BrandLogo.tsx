import { useId } from "react";

// The company's mark (owner's final artwork, 2026-12-23): a T standing between two side plates, together a shield. The main version is a white T with gold plates.
// White and pale gold disappear on white, so light pages put it on a dark tile (.px-mark, .brand-mark). Platinum is the version in the backdrop.
// The same two shapes are in public/favicon.svg and public/app-icon.png (made by scripts/manual/make-app-icon.mjs); a new logo changes those and nothing else.
const white = ["#FFFFFF", "#DDE1E6", "#9BA2AC", "#F0F2F5"];
const versions = {
  main: { plates: ["#FFF3C8", "#F2C969", "#B5832A", "#F7DC8E"], letter: white },
  platinum: { plates: ["#C9CED6", "#8E95A0", "#5E646E", "#A9AFB8"], letter: white },
};

export function BrandLogo({ version = "main" }: { version?: keyof typeof versions }) {
  const id = useId();
  const paint = (name: string, colors: string[]) => (
    <linearGradient id={`${id}${name}`} x1="0" y1="0" x2="1" y2="1">
      {["0", ".38", ".7", "1"].map((offset, i) => <stop key={offset} offset={offset} stopColor={colors[i]} />)}
    </linearGradient>
  );
  return (
    <svg viewBox="36 26 128 158" aria-hidden="true" focusable="false">
      <defs>{paint("plates", versions[version].plates)}{paint("letter", versions[version].letter)}</defs>
      <path fill={`url(#${id}plates)`} d="M40 69L71 69L77 75L77 153L40 110ZM160 69L129 69L123 75L123 153L160 110Z" />
      <path fill={`url(#${id}letter)`} d="M40 30L160 30L160 64L126 64L118 72L118 159L100 180L82 159L82 72L74 64L40 64Z" />
    </svg>
  );
}
