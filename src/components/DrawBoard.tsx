// Manual mode of the draw (stage 4 «Жеребьёвка»): the organizer moves categories between tatamis and swaps
// athletes in a bracket. Mouse: drag and drop. Phone / tablet: hold ~0.5 s and drag, or tap to choose and use the buttons.
// The logic is in src/utils/bracketEdit.ts; changes go to the shared bouts list (saved on the server by App).
import React from 'react';
import { GripVertical, ArrowLeftRight, X, MoveRight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Bout, EventCategory, Participant } from '../types/schema';
import { placements, categoryTatami, boutTouched } from '../utils/bracketEdit';
import { stageLabel } from '../utils/bracketProgression';

export type DragItem = { kind: 'category'; id: string; label: string } | { kind: 'athlete'; categoryId: string; id: string; label: string };
type DropTarget = { kind: 'tatami'; n: number } | { kind: 'athlete'; categoryId: string; id: string };

const HOLD_MS = 450;

/** Drag with the mouse, or hold a finger and drag (phones). Drop targets carry data-drop="tatami:2" / "athlete:<cat>:<id>". */
export function useDragDrop(onDrop: (item: DragItem, target: DropTarget) => void) {
  const [drag, setDrag] = React.useState<{ item: DragItem; x: number; y: number; over: string | null } | null>(null);
  const state = React.useRef<{ item: DragItem; startX: number; startY: number; active: boolean; timer: ReturnType<typeof setTimeout> | null; touch: boolean } | null>(null);
  const suppressClick = React.useRef(false);
  const onDropRef = React.useRef(onDrop);
  onDropRef.current = onDrop;

  const targetAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]')?.dataset.drop || null;
  const parse = (v: string | null): DropTarget | null => {
    if (!v) return null;
    const [kind, a, b] = v.split(':');
    if (kind === 'tatami') return { kind, n: Number(a) };
    if (kind === 'athlete') return { kind, categoryId: a, id: b };
    return null;
  };
  const finish = (x: number, y: number, drop: boolean) => {
    const s = state.current;
    state.current = null;
    if (s?.timer) clearTimeout(s.timer);
    if (s?.active) {
      suppressClick.current = true;
      setTimeout(() => (suppressClick.current = false), 50);
      const target = drop ? parse(targetAt(x, y)) : null;
      setDrag(null);
      if (target) onDropRef.current(s.item, target);
    }
  };

  React.useEffect(() => {
    const move = (x: number, y: number, e?: Event) => {
      const s = state.current;
      if (!s) return;
      if (!s.active) {
        const far = Math.abs(x - s.startX) > (s.touch ? 8 : 5) || Math.abs(y - s.startY) > (s.touch ? 8 : 5);
        if (!far) return;
        // a finger that moves before the hold ends is scrolling the page
        if (s.touch) return finish(x, y, false);
        s.active = true;
      }
      e?.preventDefault();
      setDrag({ item: s.item, x, y, over: targetAt(x, y) });
    };
    const onMouseMove = (e: MouseEvent) => move(e.clientX, e.clientY, e);
    const onMouseUp = (e: MouseEvent) => state.current && !state.current.touch && finish(e.clientX, e.clientY, true);
    const onTouchMove = (e: TouchEvent) => {
      const s = state.current;
      if (!s?.touch) return;
      const t = e.touches[0];
      move(t.clientX, t.clientY, s.active ? e : undefined);
    };
    const onTouchEnd = (e: TouchEvent) => {
      const s = state.current;
      if (!s?.touch) return;
      const t = e.changedTouches[0];
      finish(t?.clientX ?? 0, t?.clientY ?? 0, true);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && finish(0, 0, false);
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    document.addEventListener('touchend', onTouchEnd);
    document.addEventListener('touchcancel', onTouchEnd);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
      document.removeEventListener('touchcancel', onTouchEnd);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  /** Props for an element that can be dragged. */
  const handle = (item: DragItem) => ({
    onMouseDown: (e: React.MouseEvent) => {
      if (e.button !== 0) return;
      state.current = { item, startX: e.clientX, startY: e.clientY, active: false, timer: null, touch: false };
    },
    onTouchStart: (e: React.TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      const s = { item, startX: t.clientX, startY: t.clientY, active: false, timer: null as ReturnType<typeof setTimeout> | null, touch: true };
      s.timer = setTimeout(() => {
        if (state.current !== s) return;
        s.active = true;
        navigator.vibrate?.(15);
        setDrag({ item, x: s.startX, y: s.startY, over: null });
      }, HOLD_MS);
      state.current = s;
    },
    onContextMenu: (e: React.MouseEvent) => state.current?.touch && e.preventDefault(),
    onClickCapture: (e: React.MouseEvent) => {
      if (suppressClick.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
  });

  return { drag, handle };
}

/** Floating label under the pointer while dragging, plus a bar of tatami targets (always reachable on a phone). */
export const DragLayer: React.FC<{ drag: ReturnType<typeof useDragDrop>['drag']; tatamiNumbers: number[]; hint: string; tatamiLabel: string }> = ({ drag, tatamiNumbers, hint, tatamiLabel }) => {
  if (!drag) return null;
  return (
    <>
      <div className="fixed z-[80] pointer-events-none px-3 py-1.5 rounded-lg bg-[var(--app-text-primary)] text-[var(--app-bg)] text-sm font-semibold shadow-lg max-w-[70vw] truncate" style={{ left: Math.max(8, drag.x - 40), top: Math.max(8, drag.y - 52) }}>
        {drag.item.label}
      </div>
      <div className="fixed z-[79] inset-x-0 bottom-0 p-3 bg-[var(--app-surface)] border-t-2 border-[var(--app-text-primary)] shadow-2xl">
        <div className="text-xs text-[var(--app-text-muted)] mb-2 text-center">{hint}</div>
        <div className="flex flex-wrap justify-center gap-2">
          {tatamiNumbers.map((n) => (
            <div key={n} data-drop={`tatami:${n}`} className={`min-w-[88px] h-12 px-3 rounded-lg border-2 flex items-center justify-center text-sm font-bold ${drag.over === `tatami:${n}` ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--app-border)] text-[var(--app-text-primary)]'}`}>
              {tatamiLabel} {n}
            </div>
          ))}
        </div>
      </div>
    </>
  );
};

interface BoardProps {
  categories: EventCategory[];
  bouts: Bout[];
  tatamiNumbers: number[];
  catName: (c: EventCategory) => string;
  entriesOf: (c: EventCategory) => number;
  drag: ReturnType<typeof useDragDrop>['drag'];
  handle: ReturnType<typeof useDragDrop>['handle'];
  onMove: (c: EventCategory, tatami: number) => void;
}

/** Columns per tatami with the drawn categories; drag a card to another column or pick the tatami in the card. */
export const TatamiBoard: React.FC<BoardProps> = ({ categories, bouts, tatamiNumbers, catName, entriesOf, drag, handle, onMove }) => {
  const { language } = useApp();
  const tl = (ru: string, ky: string, en: string) => (language === 'ky' ? ky : language === 'en' ? en : ru);
  const drawn = categories.filter((c) => bouts.some((b) => b.categoryId === c.id));
  const byTatami = new Map<number, EventCategory[]>(tatamiNumbers.map((n) => [n, []]));
  for (const c of drawn) {
    const n = categoryTatami(bouts, c.id) ?? tatamiNumbers[0];
    if (!byTatami.has(n)) byTatami.set(n, []);
    byTatami.get(n)!.push(c);
  }
  const firstTime = (c: EventCategory) => bouts.filter((b) => b.categoryId === c.id && b.status !== 'completed').map((b) => b.scheduledTime).sort()[0] || '';
  if (!drawn.length) return null;
  return (
    <div className="grid grid-flow-col auto-cols-[minmax(230px,1fr)] gap-3 overflow-x-auto pb-2 snap-x">
      {[...byTatami.entries()].map(([n, list]) => (
        <div
          key={n}
          data-drop={`tatami:${n}`}
          className={`snap-start rounded-xl border-2 p-2 space-y-2 min-h-[120px] max-h-[34rem] overflow-y-auto overscroll-contain ${drag?.item.kind === 'category' && drag.over === `tatami:${n}` ? 'border-[var(--accent)] bg-[var(--app-surface-subtle)]' : 'border-[var(--app-border)]'}`}
        >
          <div className="sticky -top-2 z-[1] -mx-2 -mt-2 px-3 pt-2 pb-1 bg-[var(--app-surface)] flex items-baseline justify-between">
            <span className="font-bold text-[var(--app-text-primary)]">{tl('Татами', 'Татами', 'Tatami')} {n}</span>
            <span className="text-xs text-[var(--app-text-muted)]">
              {list.length} {tl('кат.', 'кат.', 'cat.')} · {list.reduce((s, c) => s + bouts.filter((b) => b.categoryId === c.id && b.tatamiNumber === n).length, 0)} {tl('боёв', 'беттеш', 'bouts')}
            </span>
          </div>
          {list
            .sort((a, b) => firstTime(a).localeCompare(firstTime(b)))
            .map((c) => {
              const running = bouts.some((b) => b.categoryId === c.id && boutTouched(b));
              return (
                <div
                  key={c.id}
                  {...handle({ kind: 'category', id: c.id, label: catName(c) })}
                  className={`select-none rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] p-2 text-sm cursor-grab active:cursor-grabbing ${drag?.item.kind === 'category' && drag.item.id === c.id ? 'opacity-40' : ''}`}
                  style={{ WebkitTouchCallout: 'none' }}
                >
                  <div className="flex items-start gap-1.5">
                    <GripVertical className="w-4 h-4 mt-0.5 shrink-0 text-[var(--app-text-muted)]" aria-hidden />
                    <span className="flex-1 min-w-0 text-[var(--app-text-primary)] leading-snug">{catName(c)}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-5">
                    <span className="text-xs text-[var(--app-text-muted)] tabular-nums">{firstTime(c)}</span>
                    <span className="text-xs text-[var(--app-text-muted)]">{entriesOf(c)} {tl('уч.', 'кат.', 'ath.')}</span>
                    {running && <span className="text-xs px-1.5 rounded bg-amber-500/10 text-amber-700">{tl('есть бои', 'беттештер бар', 'bouts held')}</span>}
                    <label className="ml-auto inline-flex items-center gap-1 text-xs text-[var(--app-text-muted)]" onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}>
                      <MoveRight className="w-3.5 h-3.5" aria-hidden />
                      <select
                        value={n}
                        onChange={(e) => onMove(c, Number(e.target.value))}
                        aria-label={`${tl('Перенести на татами', 'Татамиге которуу', 'Move to tatami')}: ${catName(c)}`}
                        className="h-8 rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text-primary)] px-1.5 text-xs"
                      >
                        {tatamiNumbers.map((t) => (
                          <option key={t} value={t}>
                            {tl('Т', 'Т', 'T')}{t}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              );
            })}
          {list.length === 0 && <div className="text-xs text-[var(--app-text-muted)] px-1 py-4 text-center">{tl('Перетащите сюда категорию', 'Категорияны бул жерге сүйрөңүз', 'Drag a category here')}</div>}
        </div>
      ))}
    </div>
  );
};

interface EditorProps {
  category: EventCategory;
  bouts: Bout[];
  participants: Participant[];
  tatamiNumbers: number[];
  drag: ReturnType<typeof useDragDrop>['drag'];
  handle: ReturnType<typeof useDragDrop>['handle'];
  onSwap: (aId: string, bId: string) => void;
  onMoveAthlete: (athleteId: string, tatami: number) => void;
}

/** First-round places of one bracket; swap two athletes by dragging one onto the other or by tapping both. */
export const BracketEditor: React.FC<EditorProps> = ({ category, bouts, participants, tatamiNumbers, drag, handle, onSwap, onMoveAthlete }) => {
  const { language } = useApp();
  const tl = (ru: string, ky: string, en: string) => (language === 'ky' ? ky : language === 'en' ? en : ru);
  const [picked, setPicked] = React.useState<string | null>(null);
  const places = placements(bouts, category.id);
  if (!places.length) return null;
  const nameOf = (id: string) => {
    const p = participants.find((x) => x.id === id);
    return p ? p.teamName || `${p.lastName} ${p.firstName}`.trim() : id;
  };
  const clubOf = (id: string) => participants.find((x) => x.id === id)?.clubName || '';
  const boutOf = (id: string) => bouts.find((b) => b.id === id);
  const pickedPlace = places.find((p) => p.participantId === picked);
  const tatamiOfAthlete = (id: string) => bouts.find((b) => b.categoryId === category.id && b.status !== 'completed' && (b.akaParticipantId === id || b.aoParticipantId === id))?.tatamiNumber;

  const chip = (id: string, side: 'aka' | 'ao') => {
    const key = `athlete:${category.id}:${id}`;
    const isPicked = picked === id;
    const isOver = drag?.item.kind === 'athlete' && drag.over === key && drag.item.id !== id;
    return (
      <button
        type="button"
        data-drop={key}
        {...handle({ kind: 'athlete', categoryId: category.id, id, label: nameOf(id) })}
        onClick={() => {
          if (!picked) return setPicked(id);
          if (picked === id) return setPicked(null);
          onSwap(picked, id);
          setPicked(null);
        }}
        aria-pressed={isPicked}
        className={`select-none flex-1 min-w-0 min-h-[44px] text-left rounded-md border-2 border-l-4 px-2 py-1 text-sm cursor-grab ${side === 'aka' ? 'border-l-red-600' : 'border-l-slate-500'} ${
          isPicked ? 'border-[var(--accent)] bg-[var(--app-surface-subtle)]' : isOver ? 'border-[var(--accent)]' : 'border-[var(--app-border)]'
        } ${drag?.item.kind === 'athlete' && drag.item.id === id ? 'opacity-40' : ''}`}
        style={{ WebkitTouchCallout: 'none' }}
      >
        <span className="block truncate font-medium text-[var(--app-text-primary)]" translate="no">{nameOf(id)}</span>
        <span className="block truncate text-xs text-[var(--app-text-muted)]" translate="no">{clubOf(id)}</span>
      </button>
    );
  };

  // Group the places by bout: a bout of the first round, or a later bout an athlete reaches by a bye
  const groups = new Map<string, typeof places>();
  for (const p of places) groups.set(p.boutId, [...(groups.get(p.boutId) || []), p]);

  return (
    <div className="space-y-2 py-2 min-w-0">
      <div className="text-sm font-semibold text-[var(--app-text-primary)] flex items-center gap-1.5">
        <ArrowLeftRight className="w-4 h-4" aria-hidden /> {tl('Правка сетки', 'Торчону оңдоо', 'Edit bracket')}
      </div>
      <p className="text-xs text-[var(--app-text-muted)]">
        {tl(
          'Чтобы поменять двух участников местами: перетащите одного на другого (на телефоне — удержите палец), или нажмите одного, потом другого.',
          'Эки катышуучунун ордун алмаштыруу үчүн: бирин экинчисине сүйрөңүз (телефондо — манжаңызды кармап туруңуз), же бирин, анан экинчисин басыңыз.',
          'To swap two athletes: drag one onto the other (on a phone — hold your finger), or tap one, then the other.'
        )}
      </p>
      {pickedPlace && (
        <div className="rounded-lg border-2 border-[var(--accent)] p-2 text-sm flex flex-wrap items-center gap-2">
          <span className="text-[var(--app-text-primary)]">
            {tl('Выбран', 'Тандалды', 'Selected')}: <b translate="no">{nameOf(pickedPlace.participantId)}</b>. {tl('Нажмите второго участника или перенесите его бои на татами:', 'Экинчи катышуучуну басыңыз же анын беттештерин татамиге которуңуз:', 'Tap the second athlete or move their bouts to tatami:')}
          </span>
          {tatamiNumbers.length > 1 &&
            tatamiNumbers.map((n) => (
              <button
                key={n}
                type="button"
                disabled={tatamiOfAthlete(pickedPlace.participantId) === n}
                onClick={() => {
                  onMoveAthlete(pickedPlace.participantId, n);
                  setPicked(null);
                }}
                className="h-9 px-3 rounded-md border border-[var(--app-border)] text-[var(--app-text-primary)] text-xs font-semibold disabled:opacity-40 cursor-pointer"
              >
                {tl('Т', 'Т', 'T')}{n}
              </button>
            ))}
          <button type="button" onClick={() => setPicked(null)} className="ml-auto p-1.5 rounded-md text-[var(--app-text-muted)] cursor-pointer" aria-label={tl('Отменить выбор', 'Тандоону жокко чыгаруу', 'Cancel selection')}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {[...groups.entries()].map(([boutId, ps]) => {
          const b = boutOf(boutId);
          const played = b && boutTouched(b);
          const aka = ps.find((p) => p.side === 'aka');
          const ao = ps.find((p) => p.side === 'ao');
          return (
            <li key={boutId} className="min-w-0 rounded-lg border border-[var(--app-border)] p-2">
              <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs text-[var(--app-text-muted)] mb-1">
                <span>
                  #{b?.boutNumber} · {b ? stageLabel(b.roundStage, language as 'ru' | 'ky' | 'en') : ''} · {tl('Т', 'Т', 'T')}{b?.tatamiNumber}
                </span>
                {ps[0].bye && <span>{tl('проход без боя', 'беттешсиз өтүү', 'bye')}</span>}
                {played && <span className="px-1.5 rounded bg-amber-500/10 text-amber-700">{b?.status === 'in_progress' ? tl('идёт бой', 'беттеш жүрүүдө', 'in progress') : tl('проведён', 'өттү', 'held')}</span>}
              </div>
              <div className="flex items-stretch gap-1.5">
                {aka ? chip(aka.participantId, 'aka') : <span className="flex-1 min-h-[44px] rounded-md border-2 border-dashed border-[var(--app-border)] px-2 py-1 text-xs text-[var(--app-text-muted)] flex items-center">{tl('победитель пред. круга', 'мурунку айлампанын жеңүүчүсү', 'winner of previous round')}</span>}
                <span className="self-center text-xs text-[var(--app-text-muted)]">vs</span>
                {ao ? chip(ao.participantId, 'ao') : <span className="flex-1 min-h-[44px] rounded-md border-2 border-dashed border-[var(--app-border)] px-2 py-1 text-xs text-[var(--app-text-muted)] flex items-center">{tl('победитель пред. круга', 'мурунку айлампанын жеңүүчүсү', 'winner of previous round')}</span>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
};
