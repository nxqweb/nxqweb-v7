import { useCallback, useEffect, useRef, useState } from "react";
import { CALLS_PER_PAGE, type CallFilter, type ReceptionistCall, type ReceptionistGateway } from "../../lib/receptionist";
import { CallCard } from "./CallCard";
import { SavingWords } from "./SavingWords";
import { useSaving } from "./useSaving";

const FILTERS: { key: CallFilter; label: string }[] = [{ key: "all", label: "All" }, { key: "todo", label: "To do" }, { key: "messages", label: "Messages" }, { key: "bookings", label: "Bookings" }, { key: "blocked", label: "Not answered" }];

export function ReceptionistCalls({ gateway, onChanged }: { gateway: ReceptionistGateway; onChanged: () => void }) {
  const [filter, setFilter] = useState<CallFilter>("all");
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [calls, setCalls] = useState<ReceptionistCall[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [more, setMore] = useState(false);
  const { busy, notice, error, run } = useSaving();
  const latest = useRef(0);

  const read = useCallback(async (before: string | null) => {
    const turn = ++latest.current;
    try {
      const page = await gateway.calls({ filter, search, before });
      if (turn !== latest.current) return; // an older answer must not replace a newer one
      setCalls((old) => (before ? [...old, ...page.filter((call) => !old.some((seen) => seen.id === call.id))] : page));
      setMore(page.length === CALLS_PER_PAGE); setState("ready");
    } catch { if (turn === latest.current) setState("error"); }
  }, [gateway, filter, search]);
  useEffect(() => { setState("loading"); void read(null); }, [read]);

  async function change(work: () => Promise<void | { ok: boolean; reason?: string }>, done: string) {
    if (await run(work, done)) { await read(null); onChanged(); }
  }
  return (
    <section className="panel panel-wide" aria-labelledby="receptionist-calls-title">
      <h2 id="receptionist-calls-title">Calls</h2>
      <form className="receptionist-search" onSubmit={(event) => { event.preventDefault(); setSearch(typed); }} role="search">
        <label className="sr-only" htmlFor="receptionist-search">Search your calls</label>
        <input className="auth-input" id="receptionist-search" maxLength={80} onChange={(event) => { setTyped(event.target.value); if (!event.target.value) setSearch(""); }} placeholder="Name, number or word" type="search" value={typed} />
        <button className="icon-btn" type="submit">Search</button>
      </form>
      <div aria-label="Which calls" className="receptionist-choices" role="group">
        {FILTERS.map(({ key, label }) => <button aria-pressed={filter === key} className="icon-btn" key={key} onClick={() => setFilter(key)} type="button">{label}</button>)}
      </div>
      <SavingWords error={error} notice={notice} />
      {state === "loading" ? <div className="empty-state" role="status">Loading...</div> : null}
      {state === "error" ? <div className="auth-error" role="alert">Your calls could not be loaded right now. <button className="icon-btn" onClick={() => { setState("loading"); void read(null); }} type="button">Try again</button></div> : null}
      {state === "ready" && calls.length === 0 ? <div className="empty-state">{search || filter !== "all" ? "No calls match." : "No calls yet."}</div> : null}
      {state === "ready" && calls.length > 0 ? (
        <ul className="assistant-list">
          {calls.map((call) => (
            <CallCard busy={busy} call={call} key={call.id}
              onBlock={(item, blocked) => void change(() => gateway.blockCaller(item.id, blocked), blocked ? "Blocked. The assistant will not answer this caller again." : "Unblocked.")}
              onDone={(item, done) => void change(() => gateway.markDone(item.id, done), done ? "Marked as done." : "Back on your to-do list.")} />
          ))}
        </ul>
      ) : null}
      {state === "ready" && more ? <button className="icon-btn" onClick={() => void read(calls[calls.length - 1]?.startedAt ?? null)} type="button">Show older calls</button> : null}
    </section>
  );
}
