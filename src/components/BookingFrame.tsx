import { useEffect, useRef, useState, type ReactNode } from "react";
import { CalendarCheck } from "lucide-react";
import { toneOfLogo } from "../lib/bookingLogo";
import { lookAttributes, lookStyle, type BookingLook } from "../lib/bookingLook";
import type { BookingService } from "../lib/bookingGateway";
import "../styles/booking-palettes.css";
import "../styles/booking-look.css";

// Everything around the booking form. Without a look it is the page as it always was; with one it wears the client's colors, lettering, corners, opening and logo spot.
// The owner's preview uses this same frame (as="div"), so what they see is what visitors get.
function Logo({ src, className }: { src: string; className: string }) {
  const [tone, setTone] = useState("");
  // Decoration only: the business name is always written next to it, so screen readers are not told twice.
  return <span className={`bk-logo ${className}`} data-tone={tone || undefined}><img alt="" src={src} onLoad={(event) => setTone(toneOfLogo(event.currentTarget))} /></span>;
}

const BAR = ["header", "bar_center", "bar_right"];
const BIG = ["header_panel", "opening_left", "centered"];

export function BookingFrame({ look, name, intro, as = "main", children }: { look: BookingLook | null; name: string; intro: string; as?: "main" | "div"; children: ReactNode }) {
  const Root = as;
  const rootRef = useRef<HTMLDivElement>(null);
  // Phones show the color behind the page when it is pulled past its end: make that the client's color too (only on the real page, never from the preview).
  useEffect(() => {
    if (!look || as !== "main" || !rootRef.current) return;
    const color = getComputedStyle(rootRef.current).getPropertyValue("--bg");
    const behind = [document.documentElement, document.body];
    behind.forEach((element) => element.style.setProperty("background", color, "important"));
    return () => behind.forEach((element) => { element.style.removeProperty("background"); });
  }, [look, as]);
  const Title = as === "main" ? "h1" : "p"; // the preview sits inside another page, which already has its own h1
  if (!look) return (
    <Root className="nxq-page store-theme"><section className="portal-shell booking-shell">
      <div className="panel-title"><CalendarCheck size={24} /><div><h1>{name}</h1>{intro ? <p className="subtle">{intro}</p> : null}</div></div>
      {children}
    </section></Root>
  );
  const { logo, logo_spot: spot } = look;
  return (
    <Root className="nxq-page store-theme booking-look" data-preview={as === "main" ? undefined : ""} {...lookAttributes(look)} ref={rootRef} style={lookStyle(look)}>
      <div className="bk-page">
        {logo && BAR.includes(spot) ? <div className="bk-bar"><Logo className="bk-logo-bar" src={logo} /></div> : null}
        <div className="bk-layout">
          <header className="bk-intro">
            {logo && spot === "behind" ? <img alt="" className="bk-logo-behind" src={logo} /> : null}
            {logo && BIG.includes(spot) ? <Logo className="bk-logo-big" src={logo} /> : null}
            <Title className="bk-title">{name}</Title>
            {intro ? <p className="bk-lead">{intro}</p> : null}
          </header>
          <div className="bk-main">{children}</div>
        </div>
        {logo && spot === "footer" ? <footer className="bk-foot"><Logo className="bk-logo-foot" src={logo} /></footer> : null}
        {logo && spot === "badge" ? <Logo className="bk-logo-badge" src={logo} /> : null}
      </div>
    </Root>
  );
}

// The services as cards, a list or tiles instead of a drop-down. Real radio buttons, so arrow keys and screen readers work.
export function BookingServiceChoices({ services, value, onPick, invalid, describedBy, name = "book-service-choice", firstId = "book-service" }: { services: BookingService[]; value: string; onPick: (key: string) => void; invalid?: boolean; describedBy?: string; name?: string; firstId?: string }) {
  return (
    <fieldset aria-describedby={describedBy} className="bk-services" data-invalid={invalid || undefined}>
      <legend>Service</legend>
      <div>
        {services.map((service, index) => (
          <label className={value === service.serviceKey ? "bk-service is-picked" : "bk-service"} key={service.serviceKey}>
            <input checked={value === service.serviceKey} id={index === 0 ? firstId : undefined} name={name} onChange={() => onPick(service.serviceKey)} type="radio" value={service.serviceKey} />
            <span><strong>{service.name}</strong><small>{service.durationMinutes} min</small></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
