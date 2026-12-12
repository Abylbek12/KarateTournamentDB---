import React from 'react';
import { Plus, Trash2, Shuffle, Lock, Unlock, ChevronDown, Layers, Printer, ListChecks } from 'lucide-react';
import { printUrl, boutSlotSeconds, boutsFor, addToClock } from './PrintDocuments';
import { useApp } from '../context/AppContext';
import { localizeCategoryName } from '../utils/names';
import { NumberField } from './NumberField';
import { PricingEditor } from './PricingEditor';
import type { Bout, EventCategory, Gender, Participant, ThirdPlaceMode, Tournament } from '../types/schema';
import { DRAW_PRESETS, drawRulesOf, ALL_LEVELS, type DrawRules, type SeparationLevel } from '../utils/drawRules';
import { swapParticipants, swapImpact, moveCategoryToTatami, moveParticipantToTatami, categoryTatami, bracketOutdated, boutTouched, movable } from '../utils/bracketEdit';
import { useDragDrop, DragLayer, TatamiBoard, BracketEditor, type DragItem } from './DrawBoard';
import { WKF_AGE_GROUPS, buildWkfSet, categoryName, newCategoryId, activeEntries, DISCIPLINE_LABELS, isTeamCategory } from '../utils/eventCategories';

interface EventSetupPanelProps {
  tournaments: Tournament[];
  initialTournamentId?: string;
  /** The tournament is chosen in the common «Турнир» bar at the top; hide this screen's own picker. */
  hidePicker?: boolean;
  categories: EventCategory[];
  onChangeCategories: (next: EventCategory[]) => void;
  participants: Participant[];
  bouts: Bout[];
  tatamiNumbers: number[];
  onDraw: (category: EventCategory, tatamiNumber: number, startTime?: string) => void;
  onWithdraw: (entryId: string) => void;
  currency?: string;
  /** Saves tournament fields (price periods). Without it the price editor is hidden. */
  onUpdateTournament?: (t: Tournament) => void;
  /**
   * Inside the tournament workflow: 'setup' (stage 1) shows only category creation, fees and the list;
   * 'draw' (stage 4) shows only the list with the draw. Default: everything, as before.
   */
  mode?: 'all' | 'setup' | 'draw';
  /** Manual draw changes (swap athletes, move to another tatami). Without it the manual tools are hidden. */
  onUpdateBouts?: (update: (prev: Bout[]) => Bout[]) => void;
}

const field = 'rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text-primary)] px-2.5 py-1.5 text-sm';

/** Organizer: categories of a tournament, entries per category and the draw. */
export const EventSetupPanel: React.FC<EventSetupPanelProps> = ({
  tournaments,
  initialTournamentId,
  hidePicker,
  categories,
  onChangeCategories,
  participants,
  bouts,
  tatamiNumbers,
  onDraw,
  onWithdraw,
  currency: currencyRu = 'сом',
  onUpdateTournament, mode = 'all', onUpdateBouts}) => {
  const { language } = useApp();
  const tl = (ru: string, ky: string, en: string) => (language === 'ky' ? ky : language === 'en' ? en : ru);
  const currency = language === 'en' && currencyRu === 'сом' ? 'KGS' : currencyRu;
  // Category names on screen in the interface language (stored names stay Russian)
  const catName = (c: EventCategory) => localizeCategoryName(categoryName(c), language as 'ru' | 'ky' | 'en');
  const AGE_GROUP_I18N: Record<string, [ky: string, en: string]> = {
    u10: ['Балдар 8–9 жаш', 'Children 8–9'],
    u12: ['Балдар 10–11 жаш', 'Children 10–11'],
    u14: ['Балдар 12–13 жаш', 'Children 12–13'],
    cadet: ['Кадеттер 14–15 жаш', 'Cadets 14–15'],
    junior: ['Юниорлор 16–17 жаш', 'Juniors 16–17'],
    u21: ['U21: 18–20 жаш', 'U21: 18–20'],
    senior: ['Чоңдор 18+', 'Seniors 18+']
  };
  const groupLabel = (g: { key: string; label: string }) =>
    language === 'ky' ? AGE_GROUP_I18N[g.key]?.[0] || g.label : language === 'en' ? AGE_GROUP_I18N[g.key]?.[1] || g.label : g.label;
  const [tid, setTid] = React.useState(initialTournamentId && tournaments.some((t) => t.id === initialTournamentId) ? initialTournamentId : tournaments[0]?.id || '');
  const cats = categories.filter((c) => c.tournamentId === tid);
  const [groups, setGroups] = React.useState<string[]>(['cadet', 'junior', 'senior']);
  const [fee, setFee] = React.useState(1500);
  const [withKata, setWithKata] = React.useState(true);
  const [withKumite, setWithKumite] = React.useState(true);
  const [withTeamKata, setWithTeamKata] = React.useState(false);
  const [open, setOpen] = React.useState<string | null>(null);
  const [tatamiFor, setTatamiFor] = React.useState<Record<string, number>>({});
  const [confirm, setConfirm] = React.useState<{ text: string; detail?: string; warn?: boolean; run: () => void } | null>(null);
  const [custom, setCustom] = React.useState({ discipline: 'kumite' as EventCategory['discipline'], customName: '', gender: 'male' as Gender, ageMin: 18, ageMax: '' as string, weightMin: '' as string, weightMax: '' as string, fee: 1500, duration: 180 });
  const [customError, setCustomError] = React.useState<string | null>(null);
  const [customAdded, setCustomAdded] = React.useState<string | null>(null);

  const addWkf = () => onChangeCategories([...categories, ...buildWkfSet(tid, groups, fee, { kata: withKata, kumite: withKumite, teamKata: withTeamKata })]);
  const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
  const addCustom = () => {
    setCustomAdded(null);
    const weighted = custom.discipline === 'kumite' || custom.discipline === 'other';
    const ageMax = num(custom.ageMax);
    const wMin = weighted ? num(custom.weightMin) : null;
    const wMax = weighted ? num(custom.weightMax) : null;
    const name = custom.customName.trim();
    if (custom.discipline === 'other' && !name) return setCustomError(tl('Напишите название дисциплины, например «Кихон».', 'Дисциплинанын аталышын жазыңыз, мисалы «Кихон».', 'Write the discipline name, e.g. «Kihon».'));
    if ([ageMax, wMin, wMax].some((v) => v != null && !Number.isFinite(v))) return setCustomError(tl('В полях возраста и веса должны быть только числа.', 'Жаш жана салмак талааларында сандар гана болушу керек.', 'Age and weight fields must contain numbers only.'));
    if (ageMax != null && ageMax < custom.ageMin) return setCustomError(tl('Возраст «до» не может быть меньше возраста «от».', '«Чейин» жашы «баштап» жашынан кичине боло албайт.', 'Age «to» cannot be less than age «from».'));
    if (wMin != null && wMax != null && wMin >= wMax) return setCustomError(tl('Вес «больше» должен быть меньше веса «до».', '«Ашык» салмак «чейин» салмагынан кичине болушу керек.', 'Weight «over» must be less than weight «up to».'));
    const next: EventCategory = {
      id: newCategoryId(),
      tournamentId: tid,
      discipline: custom.discipline,
      ...(custom.discipline === 'other' ? { customDiscipline: name.slice(0, 60) } : {}),
      gender: custom.gender,
      ageMin: Number(custom.ageMin) || 0,
      ageMax,
      weightMin: wMin,
      weightMax: wMax,
      fee: Number(custom.fee) || 0,
      durationSeconds: Number(custom.duration) || 180
    };
    const same = cats.find((c) => categoryName(c).toLowerCase() === categoryName(next).toLowerCase());
    if (same) return setCustomError(`${tl('Такая категория уже есть', 'Мындай категория бар', 'This category already exists')}: «${catName(same)}».`);
    setCustomError(null);
    onChangeCategories([...categories, next]);
    setCustomAdded(categoryName(next));
  };
  const patch = (id: string, p: Partial<EventCategory>) => onChangeCategories(categories.map((c) => (c.id === id ? { ...c, ...p } : c)));
  const remove = (id: string) => onChangeCategories(categories.filter((c) => c.id !== id));

  const entriesTotal = cats.reduce((n, c) => n + activeEntries(participants, c.id).length, 0);
  // Third places: both semi-final losers (SKIF), repechage (WKF) or one bout for 3rd place
  const thirdOptions: { v: ThirdPlaceMode; label: string }[] = [
    { v: 'two_bronze', label: tl('Два 3-х места — проигравшие в полуфиналах (SKIF)', 'Эки 3-орун — жарым финалда утулгандар (SKIF)', 'Two 3rd places — semi-final losers (SKIF)') },
    { v: 'repechage', label: tl('Два 3-х места через утешительные бои (WKF)', 'Утешителдик беттештер аркылуу эки 3-орун (WKF)', 'Two 3rd places via repechage (WKF)') },
    { v: 'bronze_match', label: tl('Бой за 3-е место (одно 3-е место)', '3-орун үчүн беттеш (бир 3-орун)', 'Bout for 3rd place (one 3rd place)') }
  ];
  const thirdOf = (c: EventCategory): ThirdPlaceMode => c.thirdPlace || 'repechage';

  // ---------- Draw timing: each tatami starts at 09:00, a category starts when the previous one there ends ----------
  const DAY_START = '09:00';
  const catSeconds = (c: EventCategory) => boutsFor(activeEntries(participants, c.id).length) * boutSlotSeconds(c);
  const tatamiSeconds = (n: number, except?: string) =>
    cats.filter((c) => c.id !== except && categoryTatami(bouts, c.id) === n).reduce((sum, c) => sum + catSeconds(c), 0);
  // ---------- Draw all: every category with 2+ entries and no bracket yet, spread over the tatamis evenly ----------
  const undrawn = cats.filter((c) => activeEntries(participants, c.id).length >= 2 && !bouts.some((b) => b.categoryId === c.id));
  const hasBouts = (c: EventCategory) => bouts.some((b) => b.categoryId === c.id);
  const catStarted = (c: EventCategory) => bouts.some((b) => b.categoryId === c.id && boutTouched(b));
  // Bracket made, nothing held yet: may be redrawn. «Outdated»: entries changed after the draw.
  const redoable = cats.filter((c) => activeEntries(participants, c.id).length >= 2 && hasBouts(c) && !catStarted(c));
  const outdated = redoable.filter((c) => bracketOutdated(bouts, c.id, activeEntries(participants, c.id).map((p) => p.id)));
  const toGenerate = [...undrawn, ...outdated];
  const stats = {
    ready: cats.filter((c) => hasBouts(c) && !catStarted(c)).length - outdated.length,
    running: cats.filter((c) => catStarted(c) && bouts.some((b) => b.categoryId === c.id && b.status !== 'completed')).length,
    finished: cats.filter((c) => hasBouts(c) && bouts.filter((b) => b.categoryId === c.id).every((b) => b.status === 'completed')).length,
    single: cats.filter((c) => !hasBouts(c) && activeEntries(participants, c.id).length === 1).length,
    empty: cats.filter((c) => !hasBouts(c) && activeEntries(participants, c.id).length === 0).length
  };
  const drawAll = (list: EventCategory[] = toGenerate) => {
    const nums = tatamiNumbers.length ? tatamiNumbers : [1];
    const redo = new Set(list.map((c) => c.id));
    // Load of each tatami without the categories drawn again now; a redrawn category keeps its tatami
    const load: Record<number, number> = Object.fromEntries(
      nums.map((n) => [n, cats.filter((c) => !redo.has(c.id) && categoryTatami(bouts, c.id) === n).reduce((sum, c) => sum + catSeconds(c), 0)])
    );
    const closed = new Set<string>();
    for (const c of list) {
      const keep = categoryTatami(bouts, c.id);
      if (keep && nums.includes(keep)) {
        onDraw(c, keep, addToClock(DAY_START, load[keep]));
        load[keep] += catSeconds(c);
        closed.add(c.id);
        continue;
      }
      const t = nums.reduce((a, b) => (load[b] < load[a] ? b : a));
      onDraw(c, t, addToClock(DAY_START, load[t]));
      load[t] += catSeconds(c);
      closed.add(c.id);
    }
    // One save for all categories: entries close after the draw
    onChangeCategories(categories.map((c) => (closed.has(c.id) ? { ...c, isClosed: true } : c)));
  };
  // ---------- Draw rules (federation-neutral by default) ----------
  const tournament = tournaments.find((t) => t.id === tid);
  const rules = drawRulesOf(tournament);
  const canEditRules = !!onUpdateTournament && !!tournament;
  const saveRules = (next: DrawRules) => tournament && onUpdateTournament?.({ ...tournament, drawRules: next });
  const choosePreset = (key: keyof typeof DRAW_PRESETS) => {
    const preset = DRAW_PRESETS[key];
    saveRules(preset);
    // The preset's third places go to the categories whose bouts have not started
    if (preset.thirdPlace) onChangeCategories(categories.map((c) => (c.tournamentId === tid && !catStarted(c) ? { ...c, thirdPlace: preset.thirdPlace } : c)));
  };
  const levelLabel: Record<SeparationLevel, string> = {
    club: tl('клуб', 'клуб', 'club'),
    city: tl('город', 'шаар', 'city'),
    region: tl('область', 'облус', 'region'),
    country: tl('страна', 'өлкө', 'country')
  };
  const presetLabel = { neutral: tl('Нейтральные', 'Нейтралдуу', 'Neutral'), wkf: 'WKF', skif: 'SKIF', custom: tl('Свои', 'Өзүңүздүн', 'Custom') };

  // ---------- Manual mode: swap athletes, move categories / athletes to another tatami ----------
  const [notice, setNotice] = React.useState<string | null>(null);
  const say = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice((n) => (n === text ? null : n)), 6000);
  };
  const findP = (id?: string) => (id ? participants.find((p) => p.id === id) : undefined);
  const nameOf = (id: string) => {
    const p = findP(id);
    return p ? p.teamName || `${p.lastName} ${p.firstName}`.trim() : id;
  };
  const askSwap = (c: EventCategory, aId: string, bId: string) => {
    if (!onUpdateBouts || aId === bId) return;
    const impact = swapImpact(bouts, c.id, aId, bId);
    const run = () => {
      onUpdateBouts((prev) => swapParticipants(prev, c.id, aId, bId, findP, thirdOf(c)).bouts);
      say(`${tl('Поменяли местами', 'Орундары алмашты', 'Swapped')}: ${nameOf(aId)} ⇄ ${nameOf(bId)}`);
    };
    if (impact.playedInCategory === 0) return run();
    setConfirm({
      warn: true,
      text: `${tl('В категории', 'Категорияда', 'In category')} «${catName(c)}» ${tl('уже проведено боёв', 'өткөн беттештер', 'bouts already held')}: ${impact.playedInCategory}.`,
      detail: impact.reset
        ? `${tl('Обмен', 'Алмаштыруу', 'Swapping')} ${nameOf(aId)} ⇄ ${nameOf(bId)} ${tl('сбросит результаты боёв', 'беттештердин жыйынтыгын өчүрөт', 'clears the results of bouts')}: ${impact.reset}. ${tl('Счёт и победитель удалятся, победители уберутся из следующих кругов', 'Эсеп жана жеңүүчү өчүрүлөт, жеңүүчүлөр кийинки айлампалардан алынат', 'Scores and winners are deleted, winners are removed from the next rounds')}${impact.removedThird ? tl(', бои за 3-е место пересоберутся', ', 3-орун үчүн беттештер кайра түзүлөт', ', bouts for 3rd place are rebuilt') : ''}. ${tl('Отменить это нельзя.', 'Муну кайтаруу мүмкүн эмес.', 'This cannot be undone.')}`
        : tl('Проведённые бои не затронуты: их результаты останутся, меняются только места этих двух участников.', 'Өткөн беттештерге тийбейт: жыйынтыктар калат, бул эки катышуучунун орду гана алмашат.', 'Held bouts are not affected: their results stay, only these two athletes change places.'),
      run
    });
  };
  const askMoveCategory = (c: EventCategory, n: number) => {
    if (!onUpdateBouts || categoryTatami(bouts, c.id) === n) return;
    const catB = bouts.filter((b) => b.categoryId === c.id);
    const stay = catB.filter((b) => !movable(b)).length;
    const run = () => {
      onUpdateBouts((prev) => moveCategoryToTatami(prev, c.id, n, addToClock(DAY_START, tatamiSeconds(n, c.id))).bouts);
      say(`«${catName(c)}» → ${tl('татами', 'татами', 'tatami')} ${n}`);
    };
    if (!stay) return run();
    setConfirm({
      warn: true,
      text: `${tl('В категории', 'Категорияда', 'In category')} «${catName(c)}» ${tl('уже есть проведённые или идущие бои', 'өткөн же жүрүп жаткан беттештер бар', 'some bouts are held or running')}: ${stay}.`,
      detail: `${tl('На татами', 'Татамиге', 'To tatami')} ${n} ${tl('перейдут только будущие бои', 'келечектеги беттештер гана өтөт', 'only upcoming bouts move')} (${catB.length - stay}). ${tl('Проведённые и идущий бой останутся на прежнем татами.', 'Өткөн жана жүрүп жаткан беттеш мурунку татамиде калат.', 'Held and running bouts stay on the old tatami.')}`,
      run
    });
  };
  const moveAthlete = (c: EventCategory, id: string, n: number) => {
    if (!onUpdateBouts) return;
    onUpdateBouts((prev) => moveParticipantToTatami(prev, c.id, id, n).bouts);
    say(`${nameOf(id)} → ${tl('татами', 'татами', 'tatami')} ${n}`);
  };
  const { drag, handle } = useDragDrop((item: DragItem, target) => {
    const c = cats.find((x) => x.id === (item.kind === 'category' ? item.id : item.categoryId));
    if (!c) return;
    if (item.kind === 'category' && target.kind === 'tatami') askMoveCategory(c, target.n);
    else if (item.kind === 'athlete' && target.kind === 'athlete' && target.categoryId === item.categoryId) askSwap(c, item.id, target.id);
    else if (item.kind === 'athlete' && target.kind === 'tatami') moveAthlete(c, item.id, target.n);
  });

  const allThird = cats.length && cats.every((c) => thirdOf(c) === thirdOf(cats[0])) ? thirdOf(cats[0]) : '';
  const setThirdAll = (v: ThirdPlaceMode) => onChangeCategories(categories.map((c) => (c.tournamentId === tid ? { ...c, thirdPlace: v } : c)));

  return (
    <div className="theme-keep space-y-5 pb-8">
      {mode === 'all' && <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[240px]">
          <h1 className="text-2xl font-bold text-[var(--app-text-primary)] flex items-center gap-2">
            <Layers className="w-6 h-6 text-[var(--accent)]" /> {tl('Категории и жеребьёвка', 'Категориялар жана чүчүкулак', 'Categories & draw')}
          </h1>
          <p className="text-[15px] text-[var(--app-text-secondary)] mt-1">{tl('Создайте категории турнира, следите за заявками и проводите жеребьёвку по каждой категории.', 'Мелдештин категорияларын түзүңүз, табыштамаларды көзөмөлдөп, ар бир категория боюнча чүчүкулак өткөрүңүз.', 'Create the tournament categories, follow the entries and run the draw for each category.')}</p>
        </div>
        {tournaments.length === 0 && (
          <p className="w-full rounded-xl border border-amber-300 bg-amber-50 text-amber-900 px-4 py-3 text-sm">
            {tl('Турниров пока нет. Сначала создайте турнир (кнопка «Создать турнир» на главной или раздел «Турниры и пользователи»), потом добавляйте категории.', 'Азырынча мелдештер жок. Адегенде мелдеш түзүңүз («Мелдеш түзүү» баскычы же «Мелдештер жана колдонуучулар» бөлүмү), андан кийин категорияларды кошуңуз.', 'No tournaments yet. Create one first («Create tournament» or «Events & users»), then add categories.')}
          </p>
        )}
        {tournaments.length > 0 && !hidePicker && <select value={tid} onChange={(e) => setTid(e.target.value)} className={`${field} h-10 max-w-full`} aria-label={tl('Турнир', 'Мелдеш', 'Tournament')}>
          {tournaments.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </select>}
      </div>}

      {mode !== 'draw' && <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 space-y-3">
          <h2 className="font-semibold text-[var(--app-text-primary)]">{tl('Стандартный набор WKF', 'WKF стандарттык топтому', 'Standard WKF set')}</h2>
          <div className="flex flex-wrap gap-2">
            {WKF_AGE_GROUPS.map((g) => (
              <label key={g.key} className={`px-3 py-1.5 rounded-full border text-sm cursor-pointer ${groups.includes(g.key) ? 'bg-[var(--accent)] border-[var(--accent)] text-white' : 'border-[var(--app-border)] text-[var(--app-text-secondary)]'}`}>
                <input type="checkbox" className="sr-only" checked={groups.includes(g.key)} onChange={(e) => setGroups(e.target.checked ? [...groups, g.key] : groups.filter((x) => x !== g.key))} />
                {groupLabel(g)}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm text-[var(--app-text-primary)]">
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={withKata} onChange={(e) => setWithKata(e.target.checked)} /> {tl('Ката', 'Ката', 'Kata')}</label>
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={withKumite} onChange={(e) => setWithKumite(e.target.checked)} /> {tl('Кумитэ по весам', 'Салмак боюнча кумитэ', 'Kumite by weight')}</label>
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={withTeamKata} onChange={(e) => setWithTeamKata(e.target.checked)} /> {tl('Командное ката', 'Командалык ката', 'Team kata')}</label>
            <label className="inline-flex items-center gap-1.5">{tl('Взнос', 'Төгүм', 'Fee')} <NumberField value={fee} onValueChange={setFee} className={`${field} w-24`} /> {currency}</label>
          </div>
          <button onClick={addWkf} disabled={!tid || groups.length === 0} className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-strong)] text-white text-sm font-semibold disabled:opacity-40 cursor-pointer">
            <Plus className="w-4 h-4" /> {tl('Добавить категории', 'Категорияларды кошуу', 'Add categories')}
          </button>
          <p className="text-xs text-[var(--app-text-muted)]">{tl('Весовые категории и длительность боёв — типовые WKF. Проверьте их по положению вашего турнира.', 'Салмак категориялары жана беттештин узактыгы — WKF стандарты. Мелдешиңиздин жобосу боюнча текшериңиз.', 'Weight classes and bout durations are standard WKF. Check them against your tournament rules.')}</p>
        </section>

        <section className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 space-y-3">
          <h2 className="font-semibold text-[var(--app-text-primary)]">{tl('Своя категория', 'Өз категорияңыз', 'Custom category')}</h2>
          <div className="grid grid-cols-2 gap-x-2 gap-y-2.5 text-sm">
            <label className="col-span-2 sm:col-span-1">
              <span className="block text-xs font-medium text-[var(--app-text-muted)] mb-1">{tl('Дисциплина', 'Дисциплина', 'Discipline')}</span>
              <select value={custom.discipline} onChange={(e) => { setCustom({ ...custom, discipline: e.target.value as EventCategory['discipline'] }); setCustomError(null); }} className={`${field} w-full`}>
                <option value="kumite">{tl('Кумитэ', 'Кумитэ', 'Kumite')}</option>
                <option value="kata">{tl('Ката', 'Ката', 'Kata')}</option>
                <option value="team_kumite">{tl('Командное кумитэ', 'Командалык кумитэ', 'Team kumite')}</option>
                <option value="team_kata">{tl('Командное ката', 'Командалык ката', 'Team kata')}</option>
                <option value="other">{tl('Другое', 'Башка', 'Other')}</option>
              </select>
            </label>
            {custom.discipline === 'other' && (
              <label className="col-span-2 sm:col-span-1">
                <span className="block text-xs font-medium text-[var(--app-text-muted)] mb-1">{tl('Название дисциплины', 'Дисциплинанын аталышы', 'Discipline name')}</span>
                <input autoFocus value={custom.customName} onChange={(e) => { setCustom({ ...custom, customName: e.target.value }); setCustomError(null); }} maxLength={60} className={`${field} w-full`} placeholder={tl('напр. Кихон, Фукуго, Тамешивари', 'мис. Кихон, Фукуго, Тамешивари', 'e.g. Kihon, Fukugo, Tameshiwari')} />
              </label>
            )}
            <label>
              <span className="block text-xs font-medium text-[var(--app-text-muted)] mb-1">{tl('Пол', 'Жынысы', 'Gender')}</span>
              <select value={custom.gender} onChange={(e) => setCustom({ ...custom, gender: e.target.value as Gender })} className={`${field} w-full`}>
                <option value="male">{tl('Мужской', 'Эркек', 'Male')}</option>
                <option value="female">{tl('Женский', 'Аял', 'Female')}</option>
                <option value="mixed">{tl('Смешанный', 'Аралаш', 'Mixed')}</option>
              </select>
            </label>
            <label>
              <span className="block text-xs font-medium text-[var(--app-text-muted)] mb-1">{tl('Возраст от', 'Жашы баштап', 'Age from')}</span>
              <NumberField value={custom.ageMin} onValueChange={(n) => setCustom({ ...custom, ageMin: n })} className={`${field} w-full`} />
            </label>
            <label>
              <span className="block text-xs font-medium text-[var(--app-text-muted)] mb-1">{tl('Возраст до', 'Жашы чейин', 'Age to')}</span>
              <input inputMode="numeric" value={custom.ageMax} onChange={(e) => setCustom({ ...custom, ageMax: e.target.value.replace(/[^0-9]/g, '') })} className={`${field} w-full`} placeholder={tl('любой', 'каалаган', 'any')} />
            </label>
            {(custom.discipline === 'kumite' || custom.discipline === 'other') && (
              <>
                <label>
                  <span className="block text-xs font-medium text-[var(--app-text-muted)] mb-1">{tl('Вес больше, кг', 'Салмак ашык, кг', 'Weight over, kg')}</span>
                  <input inputMode="decimal" value={custom.weightMin} onChange={(e) => setCustom({ ...custom, weightMin: e.target.value.replace(',', '.').replace(/[^0-9.]/g, '') })} className={`${field} w-full`} placeholder={tl('необязательно', 'милдеттүү эмес', 'optional')} />
                </label>
                <label>
                  <span className="block text-xs font-medium text-[var(--app-text-muted)] mb-1">{tl('Вес до, кг', 'Салмак чейин, кг', 'Weight up to, kg')}</span>
                  <input inputMode="decimal" value={custom.weightMax} onChange={(e) => setCustom({ ...custom, weightMax: e.target.value.replace(',', '.').replace(/[^0-9.]/g, '') })} className={`${field} w-full`} placeholder={tl('необязательно', 'милдеттүү эмес', 'optional')} />
                </label>
              </>
            )}
            <label>
              <span className="block text-xs font-medium text-[var(--app-text-muted)] mb-1">{tl('Взнос', 'Төгүм', 'Fee')}, {currency}</span>
              <NumberField value={custom.fee} onValueChange={(n) => setCustom({ ...custom, fee: n })} className={`${field} w-full`} />
            </label>
            <label>
              <span className="block text-xs font-medium text-[var(--app-text-muted)] mb-1">{tl('Длительность, сек', 'Узактыгы, сек', 'Duration, sec')}</span>
              <NumberField value={custom.duration} emptyValue={120} onValueChange={(n) => setCustom({ ...custom, duration: n })} className={`${field} w-full`} />
            </label>
          </div>
          {customError && <p className="text-sm text-red-600">{customError}</p>}
          {customAdded && !customError && <p className="text-sm text-emerald-700">{tl('Добавлено', 'Кошулду', 'Added')}: «{customAdded}»</p>}
          <button onClick={addCustom} disabled={!tid} className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-strong)] text-white text-sm font-semibold disabled:opacity-40 cursor-pointer">
            <Plus className="w-4 h-4" /> {tl('Добавить категорию', 'Категория кошуу', 'Add category')}
          </button>
        </section>
      </div>}

      {mode !== 'draw' && onUpdateTournament && tournaments.find((t) => t.id === tid) && (
        <PricingEditor
          tournament={tournaments.find((t) => t.id === tid)!}
          categories={cats}
          currency={currency}
          onSave={(pricing) => {
            const current = tournaments.find((t) => t.id === tid);
            // An empty object (not undefined) so that clearing all periods is sent to the server too
            if (current) onUpdateTournament({ ...current, pricing: pricing || { periods: [], additionalDiscount: 0 } });
          }}
        />
      )}

      {mode !== 'setup' && tournament && (
        <details className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 group">
          <summary className="cursor-pointer font-semibold text-[var(--app-text-primary)] flex flex-wrap items-center gap-2">
            {tl('Правила жеребьёвки', 'Чүчүкулактын эрежелери', 'Draw rules')}
            <span className="text-xs font-normal px-2 py-0.5 rounded-md bg-[var(--app-surface-subtle)] text-[var(--app-text-secondary)]">{presetLabel[rules.preset]}</span>
          </summary>
          <div className="mt-3 space-y-3 text-sm">
            <p className="text-[var(--app-text-secondary)]">
              {tl(
                'Жеребьёвка одинакова для любой федерации: сильнейшие разводятся по сетке (посев), спортсмены одного клуба встречаются как можно позже, лишние места — проходы без боя. Здесь можно выбрать, что учитывать.',
                'Чүчүкулак бардык федерация үчүн бирдей: күчтүүлөр торчо боюнча ажыратылат (себүү), бир клубдун спортсмендери мүмкүн болушунча кеч жолугат, ашыкча орундар — беттешсиз өтүү. Бул жерде эмнени эске алууну тандай аласыз.',
                'The draw is the same for every federation: the strongest are spread over the bracket (seeding), club mates meet as late as possible, extra places are byes. Choose here what to take into account.'
              )}
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-label={tl('Набор правил', 'Эрежелер топтому', 'Rule set')}>
              {(['neutral', 'wkf', 'skif'] as const).map((k) => (
                <button key={k} type="button" disabled={!canEditRules} onClick={() => choosePreset(k)} aria-pressed={rules.preset === k} className={`h-9 px-3 rounded-lg border-2 text-sm font-semibold cursor-pointer disabled:opacity-50 ${rules.preset === k ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--app-border)] text-[var(--app-text-primary)]'}`}>
                  {presetLabel[k]}{k === 'neutral' ? ` (${tl('по умолчанию', 'демейки', 'default')})` : ''}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[var(--app-text-primary)]">
              <span className="text-[var(--app-text-muted)]">{tl('Разводить участников одного:', 'Бир ... катышуучуларын ажыратуу:', 'Separate athletes of the same:')}</span>
              {ALL_LEVELS.map((l) => (
                <label key={l} className="inline-flex items-center gap-1.5">
                  <input type="checkbox" disabled={!canEditRules} checked={rules.separate.includes(l)} onChange={(e) => saveRules({ ...rules, preset: 'custom', separate: e.target.checked ? ALL_LEVELS.filter((x) => x === l || rules.separate.includes(x)) : rules.separate.filter((x) => x !== l) })} />
                  {levelLabel[l]}
                </label>
              ))}
            </div>
            <label className="flex flex-wrap items-center gap-2 text-[var(--app-text-primary)]">
              <span className="text-[var(--app-text-muted)]">{tl('Посев:', 'Себүү:', 'Seeding:')}</span>
              <select disabled={!canEditRules} value={rules.seeding} onChange={(e) => saveRules({ ...rules, preset: 'custom', seeding: e.target.value as DrawRules['seeding'] })} className={`${field} h-8 py-0 max-w-full`}>
                <option value="none">{tl('случайный (все равны)', 'кокустан (баары бирдей)', 'random (all equal)')}</option>
                <option value="rank">{tl('по поясу: старшие пояса разводятся и получают проходы без боя', 'кур боюнча: улуу курлар ажыратылат жана беттешсиз өтөт', 'by belt: higher belts are spread apart and get the byes')}</option>
              </select>
            </label>
            <p className="text-xs text-[var(--app-text-muted)]">
              {canEditRules
                ? tl('Правила действуют на новые сетки и на «Пересобрать». WKF и SKIF ещё меняют 3-и места (ниже) в категориях, где бои не начались.', 'Эрежелер жаңы торчолорго жана «Кайра түзүүгө» колдонулат. WKF жана SKIF дагы 3-орундарды (төмөндө) беттеш башталбаган категорияларда өзгөртөт.', 'The rules apply to new brackets and to «Redo». WKF and SKIF also change the 3rd places (below) in categories that have not started.')
                : tl('Менять правила может организатор турнира или администратор.', 'Эрежелерди мелдештин уюштуруучусу же администратор өзгөртө алат.', 'Only the tournament organizer or the administrator can change the rules.')}
            </p>
          </div>
        </details>
      )}

      {mode !== 'setup' && onUpdateBouts && cats.some(hasBouts) && (
        <section className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 space-y-3">
          <div>
            <h2 className="font-semibold text-[var(--app-text-primary)]">{tl('Категории по татами', 'Татамилер боюнча категориялар', 'Categories by tatami')}</h2>
            <p className="text-xs text-[var(--app-text-muted)] mt-0.5">
              {tl(
                'Перетащите карточку на другое татами (на телефоне — удержите палец полсекунды) или выберите татами в карточке. Проведённые бои остаются на своём татами.',
                'Карточканы башка татамиге сүйрөңүз (телефондо — манжаңызды жарым секунд кармаңыз) же карточкадан татамини тандаңыз. Өткөн беттештер өз татамисинде калат.',
                'Drag a card to another tatami (on a phone — hold your finger half a second) or pick the tatami in the card. Held bouts stay on their tatami.'
              )}
            </p>
          </div>
          <TatamiBoard categories={cats} bouts={bouts} tatamiNumbers={tatamiNumbers} catName={catName} entriesOf={(c) => activeEntries(participants, c.id).length} drag={drag} handle={handle} onMove={askMoveCategory} />
        </section>
      )}

      <section className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--app-border)] flex flex-wrap items-center gap-2">
          <h2 className="font-semibold text-[var(--app-text-primary)] flex-1">{tl('Категории турнира', 'Мелдештин категориялары', 'Tournament categories')} ({cats.length})</h2>
          <span className="text-sm text-[var(--app-text-muted)]">{tl('Заявок', 'Табыштамалар', 'Entries')}: {entriesTotal}</span>
          {mode !== 'setup' && cats.length > 0 && (
            <button
              disabled={toGenerate.length === 0}
              onClick={() =>
                setConfirm({
                  text: `${tl('Сгенерировать сетки для', 'Торчолорду түзүү:', 'Generate brackets for')} ${toGenerate.length} ${tl('категорий?', 'категория?', 'categories?')}`,
                  detail: `${undrawn.length ? `${tl('Новых', 'Жаңы', 'New')}: ${undrawn.length}. ` : ''}${outdated.length ? `${tl('Устаревших (заявки изменились после жеребьёвки)', 'Эскирген (чүчүкулактан кийин табыштамалар өзгөрдү)', 'Outdated (entries changed after the draw)')}: ${outdated.length}. ` : ''}${tl('Категории распределятся по татами поровну, время начала посчитается само, приём заявок закроется. Сетки с проведёнными боями не изменятся.', 'Категориялар татамилерге тең бөлүнөт, башталыш убактысы өзү эсептелет, табыштама кабыл алуу жабылат. Өткөн беттештери бар торчолор өзгөрбөйт.', 'Categories are spread evenly over the tatamis, start times are calculated, entries close. Brackets with held bouts do not change.')}`,
                  run: () => drawAll(toGenerate)
                })
              }
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-strong)] text-white text-sm font-semibold disabled:opacity-40 cursor-pointer"
            >
              <Shuffle className="w-4 h-4" /> {tl('Сгенерировать все сетки', 'Бардык торчолорду түзүү', 'Generate all brackets')} ({toGenerate.length})
            </button>
          )}
          {mode !== 'setup' && redoable.length > 0 && (
            <button
              onClick={() =>
                setConfirm({
                  warn: true,
                  text: `${tl('Пересобрать сетки заново для', 'Торчолорду кайра түзүү:', 'Redo the brackets for')} ${redoable.length} ${tl('категорий?', 'категория?', 'categories?')}`,
                  detail: tl('Только категории, где ещё не было ни одного боя: участники встанут на новые места по правилам жеребьёвки, татами останутся прежними. Ручные перестановки в этих сетках пропадут. Категории с проведёнными боями не изменятся.', 'Бир да беттеш боло элек категориялар гана: катышуучулар чүчүкулак эрежеси боюнча жаңы орундарга турат, татамилер ошол бойдон калат. Бул торчолордогу кол менен алмаштыруулар жоголот. Өткөн беттештери бар категориялар өзгөрбөйт.', 'Only categories without any held bout: athletes get new places by the draw rules, tatamis stay. Manual swaps in these brackets are lost. Categories with held bouts do not change.'),
                  run: () => drawAll(redoable)
                })
              }
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border-2 border-[var(--app-text-primary)] text-[var(--app-text-primary)] text-sm font-semibold cursor-pointer"
            >
              <Shuffle className="w-4 h-4" /> {tl('Пересобрать все сетки', 'Бардык торчолорду кайра түзүү', 'Redo all brackets')} ({redoable.length})
            </button>
          )}
          {mode !== 'setup' && cats.length > 0 && (
            <p className="w-full text-xs text-[var(--app-text-muted)]" role="status">
              {tl('Сетки готовы', 'Торчолор даяр', 'Brackets ready')}: {stats.ready}
              {' · '}{tl('ждут жеребьёвки', 'чүчүкулакты күтүүдө', 'waiting for the draw')}: {undrawn.length}
              {outdated.length > 0 && <> · <b className="text-amber-700">{tl('устарели (заявки изменились)', 'эскирди (табыштамалар өзгөрдү)', 'outdated (entries changed)')}: {outdated.length}</b></>}
              {stats.running > 0 && <> · {tl('идут бои', 'беттештер жүрүүдө', 'bouts running')}: {stats.running}</>}
              {stats.finished > 0 && <> · {tl('все бои проведены', 'бардык беттештер өттү', 'all bouts held')}: {stats.finished}</>}
              {stats.single > 0 && <> · {tl('1 участник — без боя', '1 катышуучу — беттешсиз', '1 athlete — no bout')}: {stats.single}</>}
              {stats.empty > 0 && <> · {tl('без участников', 'катышуучусуз', 'no athletes')}: {stats.empty}</>}
              {toGenerate.length === 0 && redoable.length > 0 && <>. {tl('Все сетки уже сделаны — чтобы перемешать участников заново, нажмите «Пересобрать все сетки».', 'Бардык торчолор даяр — катышуучуларды кайра аралаштыруу үчүн «Бардык торчолорду кайра түзүү» басыңыз.', 'All brackets are made — to reshuffle the athletes press «Redo all brackets».')}</>}
            </p>
          )}
          {cats.length > 0 && (
            <label className="w-full flex flex-wrap items-center gap-2 text-sm text-[var(--app-text-secondary)]">
              {tl('3-и места во всех категориях:', 'Бардык категориялардагы 3-орундар:', '3rd places in all categories:')}
              <select value={allThird} onChange={(e) => e.target.value && setThirdAll(e.target.value as ThirdPlaceMode)} className={`${field} h-8 py-0 max-w-full`}>
                {!allThird && <option value="">{tl('разные', 'ар кандай', 'mixed')}</option>}
                {thirdOptions.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
              </select>
            </label>
          )}
        </div>
        {cats.length === 0 ? (
          <div className="p-8 text-center text-sm text-[var(--app-text-muted)]">{tl('Категорий пока нет. Добавьте стандартный набор WKF или свою категорию.', 'Азырынча категориялар жок. WKF стандарттык топтомун же өз категорияңызды кошуңуз.', 'No categories yet. Add the standard WKF set or your own category.')}</div>
        ) : (
          <ul className="divide-y divide-[var(--app-border)]">
            {cats.map((c) => {
              const entries = activeEntries(participants, c.id);
              const catBouts = bouts.filter((b) => b.categoryId === c.id);
              const started = catBouts.some((b) => b.status !== 'scheduled');
              const tatami = tatamiFor[c.id] ?? categoryTatami(bouts, c.id) ?? tatamiNumbers[0] ?? 1;
              const outdatedRow = outdated.includes(c);
              return (
                <li key={c.id}>
                  <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                    <button onClick={() => setOpen(open === c.id ? null : c.id)} className="flex-1 min-w-[220px] text-left flex items-center gap-2 cursor-pointer">
                      <ChevronDown className={`w-4 h-4 text-[var(--app-text-muted)] transition-transform ${open === c.id ? 'rotate-180' : ''}`} />
                      <span className="text-sm text-[var(--app-text-primary)]">{catName(c)}</span>
                    </button>
                    <span className="text-xs text-[var(--app-text-muted)] w-24">{entries.length} {tl('заяв.', 'табыш.', 'entries')}</span>
                    <span className="text-xs text-[var(--app-text-muted)] w-20">{c.fee} {currency}</span>
                    {/* One rule for every category: bracket → ready / running; on the draw page a category without a pair says why */}
                    {outdatedRow && <span className="text-xs px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700">{tl('заявки изменились', 'табыштамалар өзгөрдү', 'entries changed')}</span>}
                    <span className={`text-xs px-2 py-0.5 rounded-md ${catBouts.length ? 'bg-emerald-600/10 text-emerald-700' : mode === 'draw' && entries.length < 2 ? 'bg-amber-500/10 text-amber-700' : 'bg-[var(--app-surface-subtle)] text-[var(--app-text-muted)]'}`}>
                      {catBouts.length
                        ? started
                          ? catBouts.every((b) => b.status === 'completed')
                            ? tl('бои проведены', 'беттештер өттү', 'bouts held')
                            : tl('идут бои', 'беттештер жүрүүдө', 'bouts running')
                          : tl('сетка готова', 'торчо даяр', 'bracket ready')
                        : mode === 'draw' && entries.length === 0
                          ? tl('нет участников', 'катышуучу жок', 'no athletes')
                          : mode === 'draw' && entries.length === 1
                            ? tl('1 участник — без боя', '1 катышуучу — беттешсиз', '1 athlete — no bout')
                            : c.isClosed
                              ? tl('приём закрыт', 'кабыл алуу жабык', 'entries closed')
                              : mode === 'draw'
                                ? tl('ждёт жеребьёвки', 'чүчүкулакты күтүүдө', 'waiting for the draw')
                                : tl('приём заявок', 'табыштама кабыл алынат', 'entries open')}
                    </span>
                    {mode !== 'setup' && entries.length >= 2 && <><select value={tatami} onChange={(e) => setTatamiFor({ ...tatamiFor, [c.id]: Number(e.target.value) })} className={`${field} h-8 py-0`} title={tl('Татами', 'Татами', 'Tatami')}>
                      {tatamiNumbers.map((n) => (
                        <option key={n} value={n}>{tl('Татами', 'Татами', 'Tatami')} {n}</option>
                      ))}
                    </select>
                    <button
                      disabled={entries.length < 2 || started}
                      onClick={() =>
                        setConfirm({
                          text: catBouts.length
                            ? `${tl('Провести жеребьёвку заново для', 'Чүчүкулакты кайра өткөрөсүзбү:', 'Redo the draw for')} «${catName(c)}»? ${tl('Текущая сетка будет заменена.', 'Учурдагы торчо алмаштырылат.', 'The current bracket will be replaced.')}`
                            : `${tl('Провести жеребьёвку для', 'Чүчүкулак өткөрөсүзбү:', 'Run the draw for')} «${catName(c)}» (${entries.length} ${tl('участн.', 'катыш.', 'athletes')}) — ${tl('татами', 'татами', 'tatami')} ${tatami}? ${tl('Приём заявок в категорию закроется.', 'Категорияга табыштама кабыл алуу жабылат.', 'Entries for this category will close.')}`,
                          run: () => {
                            onDraw(c, tatami, addToClock(DAY_START, tatamiSeconds(tatami, c.id)));
                            patch(c.id, { isClosed: true });
                          }
                        })
                      }
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-strong)] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
                      title={entries.length < 2 ? tl('Нужно минимум 2 участника', 'Кеминде 2 катышуучу керек', 'At least 2 athletes needed') : started ? tl('Бои уже начались', 'Беттештер башталып калды', 'Bouts have started') : tl('Жеребьёвка', 'Чүчүкулак', 'Draw')}
                    >
                      <Shuffle className="w-3.5 h-3.5" /> {catBouts.length ? tl('Заново', 'Кайра', 'Redo') : tl('Жеребьёвка', 'Чүчүкулак', 'Draw')}
                    </button></>}
                    {catBouts.length > 0 && (
                      <a href={printUrl({ kind: 'bracket', eventId: c.tournamentId, categoryId: c.id, lang: language as 'ru' | 'ky' | 'en' })} target="_blank" rel="noreferrer" className="p-1.5 rounded-lg text-[var(--app-text-muted)] hover:text-[var(--app-text-primary)]" title={tl('Печать сетки / PDF', 'Торчону басып чыгаруу / PDF', 'Print bracket / PDF')}>
                        <Printer className="w-4 h-4" />
                      </a>
                    )}
                    <a href={printUrl({ kind: 'entries', eventId: c.tournamentId, categoryId: c.id, lang: language as 'ru' | 'ky' | 'en' })} target="_blank" rel="noreferrer" className="p-1.5 rounded-lg text-[var(--app-text-muted)] hover:text-[var(--app-text-primary)]" title={tl('Стартовый лист / PDF', 'Старттык тизме / PDF', 'Start list / PDF')}>
                      <ListChecks className="w-4 h-4" />
                    </a>
                    <button onClick={() => patch(c.id, { isClosed: !c.isClosed })} className="p-1.5 rounded-lg text-[var(--app-text-muted)] hover:text-[var(--app-text-primary)] cursor-pointer" title={c.isClosed ? tl('Открыть приём заявок', 'Табыштама кабыл алууну ачуу', 'Open entries') : tl('Закрыть приём заявок', 'Табыштама кабыл алууну жабуу', 'Close entries')}>
                      {c.isClosed ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                    </button>
                    {mode !== 'draw' && <button
                      disabled={entries.length > 0 || catBouts.length > 0}
                      onClick={() => remove(c.id)}
                      className="p-1.5 rounded-lg text-[var(--app-text-muted)] hover:text-red-600 disabled:opacity-30 cursor-pointer"
                      title={entries.length ? tl('Сначала отзовите заявки', 'Адегенде табыштамаларды кайтарыңыз', 'Withdraw the entries first') : tl('Удалить категорию', 'Категорияны өчүрүү', 'Delete category')}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>}
                  </div>
                  {open === c.id && (
                    <div className="px-4 pb-3">
                      <label className="flex flex-wrap items-center gap-2 text-sm text-[var(--app-text-secondary)] py-2">
                        {tl('3-и места:', '3-орундар:', '3rd places:')}
                        <select value={thirdOf(c)} onChange={(e) => patch(c.id, { thirdPlace: e.target.value as ThirdPlaceMode })} className={`${field} h-8 py-0 max-w-full`}>
                          {thirdOptions.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
                        </select>
                      </label>
                      {mode !== 'setup' && onUpdateBouts && catBouts.length > 0 && (
                        <BracketEditor category={c} bouts={bouts} participants={participants} tatamiNumbers={tatamiNumbers} drag={drag} handle={handle} onSwap={(a, b) => askSwap(c, a, b)} onMoveAthlete={(id, n) => moveAthlete(c, id, n)} />
                      )}
                      {entries.length === 0 ? (
                        <div className="text-sm text-[var(--app-text-muted)] py-2">{tl('Заявок пока нет.', 'Азырынча табыштама жок.', 'No entries yet.')}</div>
                      ) : (
                        <table className="w-full text-sm">
                          <tbody>
                            {entries.map((p) => (
                              <tr key={p.id} className="border-t border-[var(--app-border)]">
                                <td className="py-1.5 text-[var(--app-text-primary)]">{isTeamCategory(c) ? `${p.teamName}${p.teamMembers?.length ? ` (${p.teamMembers.join(', ')})` : ''}` : `${p.lastName} ${p.firstName}`}</td>
                                <td className="py-1.5 text-[var(--app-text-muted)]">{[p.clubName, p.city, p.country].filter(Boolean).join(' · ')}</td>
                                <td className="py-1.5 text-[var(--app-text-muted)] tabular-nums">{p.birthDate}</td>
                                <td className="py-1.5 text-[var(--app-text-muted)] tabular-nums">{p.declaredWeightKg ? `${p.declaredWeightKg} ${tl('кг', 'кг', 'kg')}` : ''}</td>
                                <td className="py-1.5 text-right">
                                  {catBouts.length === 0 && <button onClick={() => setConfirm({ text: `${tl('Отозвать заявку', 'Табыштаманы кайтаруу', 'Withdraw entry')}: ${p.teamName || `${p.lastName} ${p.firstName}`}?`, run: () => onWithdraw(p.id) })} className="text-xs text-[var(--app-text-muted)] hover:text-red-600 cursor-pointer">
                                    {tl('Отозвать', 'Кайтарып алуу', 'Withdraw')}
                                  </button>}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {notice && (
        <div role="status" className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[70] rounded-xl bg-black/85 text-white text-sm px-4 py-2 max-w-[90vw]">{notice}</div>
      )}
      <DragLayer
        drag={drag}
        tatamiNumbers={tatamiNumbers}
        tatamiLabel={tl('Татами', 'Татами', 'Tatami')}
        hint={drag?.item.kind === 'athlete' ? tl('Отпустите на другом участнике — поменяются местами; на татами — его бои перейдут туда. Esc — отмена.', 'Башка катышуучуга коё бериңиз — орундар алмашат; татамиге — анын беттештери ошол жакка өтөт. Esc — жокко чыгаруу.', 'Drop on another athlete to swap; on a tatami to move their bouts there. Esc cancels.') : tl('Отпустите на нужном татами. Esc — отмена.', 'Керектүү татамиге коё бериңиз. Esc — жокко чыгаруу.', 'Drop on the tatami you want. Esc cancels.')}
      />
      {confirm && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4">
          <div role="alertdialog" aria-modal="true" className={`w-full max-w-md rounded-2xl bg-[var(--app-surface)] border-2 p-5 space-y-3 ${confirm.warn ? 'border-amber-500' : 'border-[var(--app-border)]'}`}>
            {confirm.warn && <div className="text-xs font-bold uppercase tracking-wide text-amber-700">{tl('Внимание', 'Көңүл буруңуз', 'Warning')}</div>}
            <div className="text-[var(--app-text-primary)] font-semibold">{confirm.text}</div>
            {confirm.detail && <p className="text-sm text-[var(--app-text-secondary)]">{confirm.detail}</p>}
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirm(null)} className="h-10 px-4 rounded-lg border border-[var(--app-border)] text-[var(--app-text-primary)] cursor-pointer">{tl('Отмена', 'Жокко чыгаруу', 'Cancel')}</button>
              <button onClick={() => { confirm.run(); setConfirm(null); }} className="h-10 px-4 rounded-lg bg-[var(--accent)] text-white font-semibold cursor-pointer">{tl('Подтвердить', 'Ырастоо', 'Confirm')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
