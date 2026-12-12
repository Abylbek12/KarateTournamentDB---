// Manual changes of a drawn bracket by the organizer (stage 4 «Жеребьёвка», DrawBoard.tsx):
//  - swap two athletes of one category (their places from the draw);
//  - move a whole category, or one athlete's upcoming bouts, to another tatami.
// A bout that already has a result and is affected by a swap is reset, and the winners it sent
// further are taken back; the screen warns before that (editImpact). Pure functions, checked by scripts/test-draw.ts.
import type { Bout, Participant, RoundStage, ThirdPlaceMode } from '../types/schema';
import { ELIMINATION_ORDER, syncBronzeMatch, syncRepechage } from './bracketProgression';

type Find = (id?: string) => Participant | undefined;
export type Side = 'aka' | 'ao';

const isElim = (b: Bout) => ELIMINATION_ORDER.includes(b.roundStage);
const sideId = (b: Bout, s: Side) => (s === 'aka' ? b.akaParticipantId : b.aoParticipantId);
/** A bout that is running or has a result (anything but «waiting»). */
export const boutTouched = (b: Bout) => b.status === 'in_progress' || b.status === 'completed' || !!b.winnerId;

export interface Placement {
  boutId: string;
  side: Side;
  stage: RoundStage;
  pos: number;
  participantId: string;
  /** true: the athlete starts later because of a bye (no first-round bout) */
  bye: boolean;
}

/** Where each athlete was put by the draw: a side of a bout that no earlier bout feeds. */
export function placements(bouts: Bout[], categoryId: string): Placement[] {
  const cat = bouts.filter((b) => b.categoryId === categoryId && isElim(b));
  const stages = ELIMINATION_ORDER.filter((s) => cat.some((b) => b.roundStage === s));
  if (!stages.length) return [];
  const first = ELIMINATION_ORDER.indexOf(stages[0]);
  const out: Placement[] = [];
  for (const b of [...cat].sort((x, y) => ELIMINATION_ORDER.indexOf(x.roundStage) - ELIMINATION_ORDER.indexOf(y.roundStage) || x.bracketPosition - y.bracketPosition)) {
    const r = ELIMINATION_ORDER.indexOf(b.roundStage);
    for (const side of ['aka', 'ao'] as Side[]) {
      const id = sideId(b, side);
      if (!id) continue;
      const feederPos = side === 'aka' ? b.bracketPosition * 2 - 1 : b.bracketPosition * 2;
      const fed = r > first && cat.some((x) => x.roundStage === ELIMINATION_ORDER[r - 1] && x.bracketPosition === feederPos);
      if (!fed && !out.some((p) => p.participantId === id)) out.push({ boutId: b.id, side, stage: b.roundStage, pos: b.bracketPosition, participantId: id, bye: r > first });
    }
  }
  return out;
}

const resetBout = (b: Bout): Bout => ({
  ...b,
  status: 'scheduled',
  winnerId: undefined,
  winReason: undefined,
  akaScore: 0, aoScore: 0, akaSenshu: false, aoSenshu: false,
  akaPenaltiesC1: 0, aoPenaltiesC1: 0, akaPenaltiesC2: 0, aoPenaltiesC2: 0,
  akaWazaAri: 0, aoWazaAri: 0, akaIppon: 0, aoIppon: 0,
  akaKataScore: undefined, aoKataScore: undefined,
  awaitingDecision: false,
  actualStartTime: undefined, actualEndTime: undefined,
  timerStartedAt: null,
  timerSecondsRemaining: b.durationSeconds ?? b.timerSecondsRemaining
});

/** Sets one side of a bout; if the bout already ran, resets it and takes its winner back from the next round. */
function setSideAndUnwind(list: Bout[], boutId: string, side: Side, id: string | undefined, find: Find, reset: Set<string>): Bout[] {
  const b = list.find((x) => x.id === boutId);
  if (!b) return list;
  const touched = boutTouched(b);
  const oldWinner = b.winnerId;
  let next: Bout = side === 'aka' ? { ...b, akaParticipantId: id, akaParticipant: find(id) } : { ...b, aoParticipantId: id, aoParticipant: find(id) };
  if (touched) {
    next = resetBout(next);
    reset.add(b.id);
  }
  list = list.map((x) => (x.id === b.id ? next : x));
  if (touched && oldWinner && isElim(b) && b.roundStage !== 'final') {
    const nextStage = ELIMINATION_ORDER[ELIMINATION_ORDER.indexOf(b.roundStage) + 1];
    const target = list.find((x) => x.categoryId === b.categoryId && x.roundStage === nextStage && x.bracketPosition === Math.ceil(b.bracketPosition / 2));
    const tSide: Side = b.bracketPosition % 2 === 1 ? 'aka' : 'ao';
    if (target && sideId(target, tSide) === oldWinner) list = setSideAndUnwind(list, target.id, tSide, undefined, find, reset);
  }
  return list;
}

export interface SwapResult {
  bouts: Bout[];
  /** ids of bouts whose result was cleared */
  reset: string[];
  /** third-place bouts removed (rebuilt later from the results that remain) */
  removedThird: number;
}

/** Swaps the draw places of two athletes of one category. Returns the list unchanged if either is not placed. */
export function swapParticipants(bouts: Bout[], categoryId: string, aId: string, bId: string, find: Find, thirdPlace: ThirdPlaceMode = 'repechage'): SwapResult {
  const places = placements(bouts, categoryId);
  const pa = places.find((p) => p.participantId === aId);
  const pb = places.find((p) => p.participantId === bId);
  if (!pa || !pb || aId === bId) return { bouts, reset: [], removedThird: 0 };
  const reset = new Set<string>();
  let list = setSideAndUnwind(bouts, pa.boutId, pa.side, bId, find, reset);
  list = setSideAndUnwind(list, pb.boutId, pb.side, aId, find, reset);
  let removedThird = 0;
  if (reset.size) {
    // Results changed: repechage / bronze bouts are rebuilt from the results that are still valid
    const third = list.filter((b) => b.categoryId === categoryId && (b.roundStage === 'repechage' || b.roundStage === 'bronze_match'));
    removedThird = third.length;
    list = list.filter((b) => !third.includes(b));
    if (thirdPlace === 'bronze_match') list = syncBronzeMatch(list, categoryId, find);
    else if (thirdPlace === 'repechage') list = syncRepechage(list, categoryId, find);
  }
  return { bouts: list, reset: [...reset], removedThird };
}

/** What a swap would undo, to warn the organizer before doing it. */
export function swapImpact(bouts: Bout[], categoryId: string, aId: string, bId: string): { reset: number; removedThird: number; playedInCategory: number } {
  const r = swapParticipants(bouts, categoryId, aId, bId, () => undefined);
  const playedInCategory = bouts.filter((b) => b.categoryId === categoryId && boutTouched(b)).length;
  return { reset: r.reset.length, removedThird: r.reset.length ? r.removedThird : 0, playedInCategory };
}

/** Tatami of a category: where most of its not-finished bouts are (or all bouts when everything is over). */
export function categoryTatami(bouts: Bout[], categoryId: string): number | undefined {
  const cat = bouts.filter((b) => b.categoryId === categoryId);
  const pool = cat.some((b) => b.status !== 'completed') ? cat.filter((b) => b.status !== 'completed') : cat;
  const count = new Map<number, number>();
  for (const b of pool) if (b.tatamiNumber) count.set(b.tatamiNumber, (count.get(b.tatamiNumber) || 0) + 1);
  let best: number | undefined;
  for (const [n, c] of count) if (best === undefined || c > count.get(best)! || (c === count.get(best)! && n < best)) best = n;
  return best;
}

const toMinutes = (t?: string) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const fromMinutes = (v: number) => `${String(Math.floor(v / 60) % 24).padStart(2, '0')}:${String(((v % 60) + 60) % 60).padStart(2, '0')}`;

/** Bouts that may change tatami: not finished and not running right now. */
export const movable = (b: Bout) => b.status !== 'completed' && b.status !== 'in_progress';

function moveBouts(bouts: Bout[], pick: (b: Bout) => boolean, tatamiNumber: number, startTime?: string): { bouts: Bout[]; moved: number; kept: number } {
  const chosen = bouts.filter(pick);
  const toMove = chosen.filter(movable);
  const firstTime = Math.min(...toMove.map((b) => toMinutes(b.scheduledTime) ?? Infinity));
  const shift = startTime && Number.isFinite(firstTime) && toMinutes(startTime) !== null ? toMinutes(startTime)! - firstTime : 0;
  const ids = new Set(toMove.map((b) => b.id));
  const list = bouts.map((b) => {
    if (!ids.has(b.id)) return b;
    const t = toMinutes(b.scheduledTime);
    return { ...b, tatamiNumber, tatamiId: `tatami-${tatamiNumber}`, ...(shift && t !== null ? { scheduledTime: fromMinutes(t + shift) } : {}) };
  });
  return { bouts: list, moved: toMove.length, kept: chosen.length - toMove.length };
}

/** Moves all not-finished bouts of a category to another tatami (finished and running bouts stay where they were). */
export const moveCategoryToTatami = (bouts: Bout[], categoryId: string, tatamiNumber: number, startTime?: string) =>
  moveBouts(bouts, (b) => b.categoryId === categoryId, tatamiNumber, startTime);

/** Moves one athlete's upcoming bouts in a category to another tatami (e.g. the athlete also competes elsewhere). */
export const moveParticipantToTatami = (bouts: Bout[], categoryId: string, participantId: string, tatamiNumber: number) =>
  moveBouts(bouts, (b) => b.categoryId === categoryId && (b.akaParticipantId === participantId || b.aoParticipantId === participantId), tatamiNumber);

/** Is the bracket out of date: athletes entered or withdrew after the draw? */
export function bracketOutdated(bouts: Bout[], categoryId: string, activeIds: string[]): boolean {
  const placed = new Set(placements(bouts, categoryId).map((p) => p.participantId));
  if (!placed.size) return false;
  const active = new Set(activeIds);
  if (placed.size !== active.size) return true;
  for (const id of placed) if (!active.has(id)) return true;
  return false;
}
