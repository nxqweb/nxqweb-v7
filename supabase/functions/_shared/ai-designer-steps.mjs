// The steps of the AI designer for one client, with the database, the AI and the clock passed in (design-client-site/index.ts brings the real ones, the tests bring pretend ones).
//
//   describe -> questions (0 to 3) -> ideas (one AI call, three ideas in words) -> choose -> drawing (in a sealed room, up to an hour) -> drawn (change rounds, keep the new or the old one) -> done
//
// What must stay true:
//  * Nothing here waits. A drawing runs in its own room; the page asks "look" now and then, and each look moves things on by one step at most. A closed page loses nothing.
//  * Money is held before it can be spent, and the room has a hard stop of its own that is lower than what was held. What was not used goes back.
//  * A number goes up and is saved BEFORE anything is asked or started, so nothing runs twice. One client gets LIMITS.calls short AI calls, LIMITS.tries drawings and LIMITS.rounds changes at most, ever, on top of the money limit.
//  * A drawing is shown only after every line of it passed our own check, its words hold nothing made up, it stands apart from every other client's site, and a second pair of eyes looked at the pictures.
//    A good version is kept while the next one is made, so a failed improvement never costs the client their page.
//  * Nothing here builds or publishes. A finished drawing is only used by the builder, and the owner still approves the site.
import { drawnTooClose, judgeDrawing, sameIdea } from "./drawing-judge.mjs";
import { readHandover } from "./drawing-room.mjs";
import { changeBrief, drawingBrief, factText, fixBrief, ideasRequest, LIMITS, normalizeFacts, normalizeIdeas, normalizeQuestions, questionsRequest, reviewReasons, reviewRequest, tidy } from "./site-ideas.mjs";

export const EMPTY_WORK = Object.freeze({ v: 2, step: "describe", words: "", likes: "", questions: [], answers: [], ideas: [], passed: [], wish: "", idea_rounds: 0, tries: 0, picked: -1, draws: 0, room: null, job: null, offer: "", undo: "", look: null, changes: 0, rounds: 0, calls: 0 });
const say = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");
export const readWork = (value) => (value?.v === 2 ? { ...EMPTY_WORK, ...value } : { ...EMPTY_WORK });
export const factsFor = (business, work) => normalizeFacts({ ...business, words: work.words, likes: work.likes, answers: work.questions.map((q, i) => ({ question: q.question, answer: work.answers[i] ?? "" })) });
const MICROS = 10_000; // millionths of a dollar in a cent
const holdKey = (work) => `draw-${work.draws}-${work.changes}`;

// What the client's page gets to see. Never costs, keys, notes for the artist, reasons something was sent back, or anything about other clients.
export function publicView(work, business, now = Date.now()) {
  const facts = factsFor(business, work);
  return {
    step: work.step, business: { name: facts.name, type: facts.type, area: facts.area, pages: facts.pages }, words: work.words, likes: work.likes, questions: work.questions, answers: work.answers,
    ideas: work.step === "ideas" ? [] : work.ideas.map(({ name, see, scroll, look, why }) => ({ name, see, scroll, look, why })), picked: work.picked, more_ideas: work.step === "choose" && work.idea_rounds < LIMITS.idea_rounds && !work.draws,
    working: work.job ? { kind: work.job.kind, minutes: Math.max(0, Math.floor((now - work.job.since) / 60_000)), stage: work.job.have ? "polishing" : work.job.fixes ? "fixing" : "drawing" } : null, offer: Boolean(work.offer), rounds_left: Math.max(0, LIMITS.rounds - work.rounds),
  };
}

/* deps: business (name, type, area, services, goals, brandColor, pages), work, save(work, mark?), others() -> marks of all other clients, now() -> ms, parse (acorn's),
   ask(request, key) -> { state: "answered", output } | { state: "stopped", reason } | { state: "failed" },   hold(key, micros) -> "" or the reason it may not, settle(key, micros | null),
   room (drawing-room.mjs), store: { put(drawing) the new one, take() new becomes the kept one, drop() the new one, get("new" | "kept") } */
export async function designStep(body, deps) {
  let work = readWork(deps.work); const { business, room, store } = deps; const now = deps.now ?? Date.now;
  const save = async (change, mark) => { work = { ...work, ...change }; await deps.save(work, mark); };
  const answer = (extra = {}) => ({ ok: true, ...publicView(work, business, now()), ...extra });
  const no = (reason) => ({ ok: false, reason, ...publicView(work, business, now()) });
  const ask = async (request) => { if (work.calls >= LIMITS.calls) return { state: "stopped", reason: "calls_used" }; await save({ calls: work.calls + 1 }); try { return await deps.ask(request, `design-${work.calls}`); } catch { return { state: "failed" }; } };
  const judge = (files, facts, prints, others) => judgeDrawing(files, { parse: deps.parse, services: facts.services, facts: factText(facts), trade: facts.type, gist: work.ideas[work.picked]?.gist ?? "", prints, others });
  const gists = (others) => others.map((m) => m?.gist).filter((g) => typeof g === "string" && g);
  const action = body?.action;

  if (action === "state") return answer();
  if (action === "show") {
    const which = body.which === "new" && work.offer ? "new" : "kept"; const drawing = ["drawn", "done"].includes(work.step) ? await store.get(which) : null;
    return drawing ? answer({ pictures: drawing.pictures }) : no("not_possible");
  }
  if (work.step === "done") return no("finished");

  if (action === "describe") {
    const words = say(body.words, LIMITS.words); const likes = say(body.likes, LIMITS.likes);
    if (words.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length < 8) return no("too_short");
    if (!["describe", "questions"].includes(work.step)) return no("already_started");
    if (work.step === "questions" && words === work.words && likes === work.likes) return answer(); // the same words again: the questions are there already
    await save({ step: "describe", words, likes, questions: [], answers: [] });
    const got = await ask(questionsRequest(factsFor(business, work))); if (got.state === "stopped") return no(got.reason);
    const questions = got.state === "answered" ? normalizeQuestions(got.output) : []; // questions only help; without them the ideas can start too
    await save({ step: questions.length ? "questions" : "ideas", questions }); return answer();
  }
  if (action === "answer") {
    if (work.step === "questions") await save({ step: "ideas", answers: work.questions.map((_, i) => say(body.answers?.[i], LIMITS.answer)) });
    return answer();
  }
  if (action === "ideas") {
    if (work.step !== "ideas") return answer();
    const others = await deps.others(); const taken = gists(others);
    const got = await ask(ideasRequest(factsFor(business, work), { taken, passed: work.passed, wish: work.wish })); if (got.state === "stopped") return no(got.reason);
    const fresh = (got.state === "answered" ? normalizeIdeas(got.output) : []).filter((idea) => ![...taken, ...work.passed.map((p) => p.gist)].some((g) => sameIdea(idea.gist, g)));
    if (fresh.length < 2 && work.tries + 1 < LIMITS.tries) { await save({ tries: work.tries + 1 }); return answer({ again: true }); }
    if (!fresh.length) { await save({ tries: 0 }); return no("no_design"); }
    await save({ step: "choose", ideas: fresh, tries: 0, idea_rounds: work.idea_rounds + 1 }); return answer();
  }
  if (action === "other_ideas") {
    if (work.step !== "choose" || work.draws) return no("not_possible");
    if (work.idea_rounds >= LIMITS.idea_rounds) return no("rounds_used");
    await save({ step: "ideas", ideas: [], passed: [...work.passed, ...work.ideas].slice(-LIMITS.passed), wish: say(body.wish, LIMITS.change) }); return answer();
  }

  // ---- the drawing ----
  const finishJob = async (change, spent, mark) => { // the money first, then the step: a crash in between only settles twice, and the second one is ignored
    const { job } = work; const held = (job.cap - job.before + LIMITS.spare_cents) * MICROS; const used = spent === null ? held : Math.min(held, Math.max(0, spent - job.before) * MICROS);
    await deps.settle(job.hold, used); await save({ ...change, job: null, ...(work.room && spent !== null ? { room: { ...work.room, spent } } : {}) }, mark);
  };
  if (action === "choose") {
    const index = Number(body.index); if (work.step !== "choose" || !Number.isInteger(index) || !work.ideas[index]) return no("not_possible");
    if (work.draws >= LIMITS.tries) return no("no_design");
    const others = await deps.others(); const taken = gists(others); if (taken.some((g) => sameIdea(work.ideas[index].gist, g))) return no("idea_taken"); // somebody else was faster
    const key = holdKey({ ...work, draws: work.draws + 1 }); const stopped = await deps.hold(key, (LIMITS.draw_cents + LIMITS.spare_cents) * MICROS); if (stopped) return no(stopped);
    const facts = factsFor(business, work); const name = deps.roomKey?.(key) ?? key;
    await save({ step: "drawing", picked: index, draws: work.draws + 1, room: null, job: { kind: "first", hold: key, name, cap: LIMITS.draw_cents, before: 0, since: now(), fixes: 0, reviewed: false, seen: "", empty: 0, have: false } });
    try { const opened = await room.open({ brief: drawingBrief(facts, work.ideas[index], { taken }), facts: { ...facts, parts: business.parts ?? {} }, cap: LIMITS.draw_cents, key: name }); await save({ room: { ...opened, spent: 0 } }); } catch { /* the next look finds out whether it started */ }
    return answer();
  }
  if (action === "change") {
    const wish = say(body.wish, LIMITS.change); if (work.step !== "drawn" || work.offer || !work.room) return no("not_possible");
    if (work.job) return answer();
    if (wish.length < 3) return no("too_short");
    if (work.rounds >= LIMITS.rounds || work.changes >= LIMITS.rounds + LIMITS.tries) return no("rounds_used"); // a change that did not work out does not count, but not for ever
    const before = work.room.spent; const cap = Math.ceil(before) + LIMITS.change_cents; const key = holdKey({ ...work, changes: work.changes + 1 });
    const stopped = await deps.hold(key, (cap - before + LIMITS.spare_cents) * MICROS); if (stopped) return no(stopped);
    const { undo } = work; await save({ changes: work.changes + 1, undo: "", job: { kind: "change", wish, hold: key, cap, before, since: now(), fixes: 0, reviewed: false, seen: work.room.seen ?? "", empty: 0, have: false } });
    try { await room.allow(work.room.session, cap); } catch { await finishJob({ undo }, before); return no("unavailable"); }
    try { await room.say(work.room.session, changeBrief(wish, undo)); } catch (error) { if (error?.status) { await finishJob({ undo }, before); return no("unavailable"); } } // no answer at all: it may have arrived, so the next look finds out
    return answer();
  }
  if (action === "look") {
    if (!work.job) return answer();
    const { job } = work; const change = job.kind === "change"; const note = (more) => save({ job: { ...work.job, ...more } });
    if (!work.room) { // the answer to "start" got lost
      const session = await room.find(job.name); if (session) { await save({ room: { session, files: [], spent: 0 } }); return answer(); }
      if (now() - job.since < 3 * 60_000) return answer(); // it may still turn up
      await finishJob({ step: "choose", picked: -1, draws: work.draws - 1 }, 0); return no("unavailable");
    }
    const { session } = work.room; const at = await room.look(session);
    if (at.state === "working") { if (now() - job.since > LIMITS.minutes * 60_000 && !job.stopped) { await note({ stopped: true }); await room.stop(session); } return answer(); }
    const full = job.stopped || at.state === "ended" || (at.cents ?? 0) >= job.cap - 1; const more = !full && job.fixes < LIMITS.fixes;
    const facts = change ? (({ answers, ...f }) => ({ ...f, answers: [...answers, { question: "What should change?", answer: job.wish }] }))(factsFor(business, work)) : factsFor(business, work);
    const sendBack = async (reasons) => { await note({ fixes: work.job.fixes + 1, empty: 0 }); try { await room.say(session, fixBrief(reasons)); return true; } catch (error) { return !error?.status; } }; // refused: the limit was reached after all. No answer: it may have arrived
    const accept = async () => {
      const kept = await store.get("new"); const mark = kept.mark; const others = await deps.others();
      if (drawnTooClose(mark, others)) { await store.drop(); return giveUp(); } // somebody else finished something close while this was being polished
      const roomNow = { ...work.room, seen: work.job.seen };
      if (change) await finishJob({ room: roomNow, offer: job.wish, rounds: work.rounds + 1 }, at.cents);
      else { await store.take(); await finishJob({ room: roomNow, step: "drawn", look: kept.look }, at.cents, mark); }
      return answer();
    };
    const giveUp = async () => { if (change) { await finishJob({ undo: job.wish }, at.cents); return no("change_failed"); } const last = work.room; await finishJob({ step: "choose", picked: -1 }, at.cents); await room.close(last.session, last.files).catch(() => {}); await save({ room: null }); return no("no_design"); };

    const got = await room.collect(session, job.seen);
    if (!got) {
      if (!job.empty) { await note({ empty: 1 }); return answer(); } // a file can turn up a few seconds after the artist stops
      if (job.have) return accept();
      if (more && await sendBack(["Nothing new was handed over. Pack the page.", ...(change ? [`Make sure this is in it, the client asked for it: ${tidy(job.wish, LIMITS.change)}`] : [])])) return answer();
      return giveUp();
    }
    await note({ seen: got.id, empty: 0 });
    const handed = readHandover(got.drawing); const others = await deps.others();
    const judged = handed ? judge(handed.files, facts, handed.prints, others) : { reasons: ["What was handed over could not be read. Pack the page again."] };
    if (judged.reasons) { if (more && await sendBack(judged.reasons)) return answer(); return work.job.have ? accept() : giveUp(); }
    await store.put({ v: 1, files: handed.files, look: judged.drawing.look, pictures: handed.pictures, mark: judged.mark }); await note({ have: true });
    if (!work.job.reviewed && more) {
      await note({ reviewed: true }); const seen = await ask(reviewRequest(facts, work.ideas[work.picked], handed.pictures)); const reasons = seen.state === "answered" ? reviewReasons(seen.output) : [];
      if (reasons.length && await sendBack(reasons)) return answer();
    }
    return accept();
  }
  if (action === "keep") {
    if (work.step !== "drawn" || !work.offer || !["new", "old"].includes(body.which)) return no("not_possible");
    if (body.which === "old") { await store.drop(); await save({ offer: "", undo: work.offer }); return answer(); }
    const drawing = await store.get("new"); if (!drawing) { await save({ offer: "" }); return no("not_possible"); }
    await store.take(); await save({ offer: "", look: drawing.look, words: `${work.words}\n${work.offer}`.slice(-LIMITS.words) }, drawing.mark); return answer(); // what they asked for is now something they told us
  }
  if (action === "finish") {
    if (work.step !== "drawn" || work.offer || work.job) return no("not_possible");
    const drawing = await store.get("kept"); if (!drawing || !judge(drawing.files, factsFor(business, work), drawing.mark.prints, []).drawing) return no("not_possible");
    const { room: last } = work; await save({ step: "done", room: null }); if (last) await room.close(last.session, last.files).catch(() => {}); return answer();
  }
  return no("request_invalid");
}

// For the planner: what a client's finished drawing means for the rest of the site, or null.
export function finishedDesign(value) { const work = readWork(value); return work.step === "done" && work.look ? { look: work.look, idea: work.ideas[work.picked]?.name ?? "" } : null; }
