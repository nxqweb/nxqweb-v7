import "../styles/ready-to-open.css";
import { useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, Circle, CircleDot, DoorOpen } from "lucide-react";
import { openHeadline, openItems, type OpenFacts, type OpenItem } from "../lib/readyToOpen";
import { readOpenFacts, readTicks, saveTicks } from "../lib/readyToOpenRead";

const words: Record<OpenItem["state"], string> = { done: "Done", started: "Started", missing: "Not yet", unknown: "Only you know" };
const icons: Record<OpenItem["state"], typeof Circle> = { done: CheckCircle2, started: CircleDot, missing: Circle, unknown: Circle };

function Item({ item, startOpen, ticked, onTick }: { item: OpenItem; startOpen: boolean; ticked: boolean; onTick: (on: boolean) => void }) {
  const Icon = icons[item.state];
  return (
    <details className="panel panel-wide ready-item" data-state={item.state} data-testid={`ready-${item.key}`} open={startOpen}>
      <summary>
        <Icon aria-hidden="true" size={22} />
        <span className="ready-title"><strong>{item.title}</strong><span className="subtle">{item.now}</span></span>
        <span className="ready-state">{words[item.state]}</span>
      </summary>
      <p>{item.why}{item.money && item.state !== "done" ? " This one costs money." : ""}</p>
      <ol>
        {item.steps.map((step) => (
          <li key={step.text}>
            {step.text}{" "}
            {step.href ? <a href={step.href} {...(step.href.startsWith("/") ? {} : { target: "_blank", rel: "noreferrer" })}>Open it</a> : null}
            {step.names ? <ul className="ready-names">{step.names.map((name) => <li key={name}><code>{name}</code>{step.put?.[name] ? <span className="subtle">: {step.put[name]}</span> : null}</li>)}</ul> : null}
          </li>
        ))}
      </ol>
      {item.tick ? <label className="ready-tick"><input checked={ticked} onChange={(event) => onTick(event.target.checked)} type="checkbox" /> {item.tick}</label> : null}
    </details>
  );
}

// The owner's plain list of what is still missing before real clients, and where each thing goes. Reads only; the ticks stay in this browser.
export function OwnerReadyToOpen() {
  const [facts, setFacts] = useState<Omit<OpenFacts, "ticks"> | null>(null);
  const [ticks, setTicks] = useState<string[]>(readTicks);
  useEffect(() => {
    let live = true;
    void readOpenFacts().then((found) => { if (live) setFacts(found); });
    return () => { live = false; };
  }, []);
  const items = facts ? openItems({ ...facts, ticks }) : [];
  const head = openHeadline(items);
  function tick(key: string, on: boolean) {
    const next = on ? [...ticks.filter((one) => one !== key), key] : ticks.filter((one) => one !== key);
    setTicks(next); saveTicks(next);
  }
  const row = (item: OpenItem) => <Item item={item} key={item.key} onTick={(on) => tick(item.key, on)} startOpen={item.key === head.next?.key} ticked={ticks.includes(item.key)} />;
  return (
    <main className="nxq-page"><section className="portal-shell">
      <div className="panel-title panel-title-row"><div className="panel-title"><DoorOpen size={22} /><div><h1>Ready to open</h1><p className="subtle">What is still missing before real clients, and exactly where each thing goes.</p></div></div><a className="icon-btn" href="/owner"><ArrowLeft size={16} /> Back to owner home</a></div>
      {facts ? <>
        <div className={head.left ? "empty-state" : "auth-success"} data-testid="ready-headline" role="status">{head.text}</div>
        <p className="subtle">Type keys only into the boxes named here. Never into a chat, an email or this page. Your ticks are kept in this browser only.</p>
        {items.filter((item) => !item.later).map(row)}
        <h2 className="ready-later">Later, when you want it</h2>
        {items.filter((item) => item.later).map(row)}
      </> : <div className="empty-state" role="status">Looking at what is there…</div>}
    </section></main>
  );
}
