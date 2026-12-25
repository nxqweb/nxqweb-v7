import type { ShortList } from "../lib/shortList";
import "../styles/list-finder.css";

// The find box above a long list, and the "Show more" row below it. A short list shows neither.
export function ListFinder<T>({ list, label }: { list: ShortList<T>; label: string }) {
  if (list.all <= 20) return null;
  return (
    <div className="list-finder">
      <label className="auth-label"><span>{label}</span><input autoComplete="off" className="auth-input" onChange={(event) => list.search(event.target.value)} placeholder="Type a name or code" type="search" value={list.query} /></label>
      <p className="subtle" role="status">{list.query.trim() ? `${list.found.length.toLocaleString()} of ${list.all.toLocaleString()} found` : `${list.all.toLocaleString()} in total`}</p>
    </div>
  );
}

export function ListMore<T>({ list }: { list: ShortList<T> }) {
  if (list.shown.length >= list.found.length) return null;
  return <p className="list-more"><button className="icon-btn" onClick={list.more} type="button">Show more</button> <span className="subtle">Showing {list.shown.length.toLocaleString()} of {list.found.length.toLocaleString()}</span></p>;
}
