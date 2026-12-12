// Automated checks for the draw (жеребьёвка). Run: npm run test:draw
import { seedWkfBracketWithProtection, generateProtectedWkfCategoryBouts, detectSeparation } from '../src/utils/wkfBracketSeeding';
import { bracketSizeFor } from '../src/utils/wkfBracketSeeding';
import { drawRulesOf, sanitizeDrawRules, DRAW_PRESETS } from '../src/utils/drawRules';
import { placements, swapParticipants, swapImpact, moveCategoryToTatami, moveParticipantToTatami, categoryTatami, bracketOutdated } from '../src/utils/bracketEdit';
import { applyBoutResult } from '../src/utils/bracketProgression';
import type { Participant, TournamentCategory, Tatami } from '../src/types/schema';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
};

let idSeq = 0;
const athlete = (club: string, city: string, country = 'Кыргызстан'): Participant =>
  ({
    id: `p${++idSeq}`,
    tournamentId: 't',
    clubId: club,
    clubName: club,
    city,
    country,
    categoryId: 'c',
    firstName: 'A',
    lastName: `${club}-${idSeq}`,
    gender: 'male',
    birthDate: '2010-01-01',
    beltRank: 'blue_4kyu',
    declaredWeightKg: 40,
    actualWeightKg: 40,
    isWeighedIn: true,
    isMedicalCleared: true,
    status: 'registered',
    licenseNumber: `L${idSeq}`
  }) as Participant;

const meetRound = (i: number, j: number) => Math.floor(Math.log2(i ^ j)) + 1;

/** Earliest round in which two athletes with the same key can meet. */
function earliestMeeting(slots: (Participant | null)[], key: (p: Participant) => string) {
  let earliest = Infinity;
  for (let i = 0; i < slots.length; i++)
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i], b = slots[j];
      if (a && b && key(a) === key(b)) earliest = Math.min(earliest, meetRound(i, j));
    }
  return earliest;
}

// 1. City tournament: 8 athletes from Bishkek, club A has 4 members.
{
  const list = [
    ...Array.from({ length: 4 }, () => athlete('A', 'Бишкек')),
    ...Array.from({ length: 2 }, () => athlete('B', 'Бишкек')),
    ...Array.from({ length: 2 }, () => athlete('C', 'Бишкек'))
  ];
  const { slots, report } = seedWkfBracketWithProtection(list);
  check('city tournament: scope is local', report.scope === 'local', `scope=${report.scope}, levels=${report.separationLevels}`);
  check('city tournament: same club never meets before semi-final', earliestMeeting(slots, (p) => p.clubId) >= 2,
    `earliest=${earliestMeeting(slots, (p) => p.clubId)}`);
  const aSlots = slots.map((p, i) => (p?.clubId === 'A' ? i : -1)).filter((i) => i >= 0);
  check('city tournament: 4 club-A athletes are in 4 different first-round pairs', new Set(aSlots.map((i) => Math.floor(i / 2))).size === 4, `slots=${aSlots}`);
}

// 2. National tournament: clubs from Bishkek, Osh, Karakol; two clubs share Bishkek.
{
  const list = [
    ...Array.from({ length: 4 }, () => athlete('Тигр', 'Бишкек')),
    ...Array.from({ length: 4 }, () => athlete('Манас', 'Бишкек')),
    ...Array.from({ length: 4 }, () => athlete('Ала-Тоо', 'Ош')),
    ...Array.from({ length: 4 }, () => athlete('Самурай', 'Каракол'))
  ];
  const { slots, report } = seedWkfBracketWithProtection(list);
  check('national: scope detected', report.scope === 'national', `levels=${report.separationLevels}`);
  check('national: country level ignored (everyone from Kyrgyzstan)', !report.separationLevels?.includes('country'));
  check('national: same club meets no earlier than quarter-final', earliestMeeting(slots, (p) => p.clubId) >= 3,
    `earliest=${earliestMeeting(slots, (p) => p.clubId)}`);
  check('national: no first-round bout between athletes of one club', report.r1ConflictsCount === 0 || earliestMeeting(slots, (p) => p.clubId) > 1);
}

// 3. Odd number of athletes: everyone placed, byes paired with athletes.
{
  const list = Array.from({ length: 13 }, (_, i) => athlete(`K${i % 5}`, i % 2 ? 'Ош' : 'Бишкек'));
  const { slots, report } = seedWkfBracketWithProtection(list);
  const placed = slots.filter(Boolean).length;
  check('13 athletes: all placed', placed === 13, `placed=${placed}, size=${report.bracketSize}`);
  let doubleBye = false;
  for (let k = 0; k < slots.length; k += 2) if (!slots[k] && !slots[k + 1]) doubleBye = true;
  check('13 athletes: no empty first-round pair', !doubleBye);
}

// 4. More than 16 athletes (previously they were silently dropped).
{
  const list = Array.from({ length: 20 }, (_, i) => athlete(`K${i % 6}`, 'Бишкек'));
  const { slots, report } = seedWkfBracketWithProtection(list);
  check('20 athletes: bracket of 32, all placed', report.bracketSize === 32 && slots.filter(Boolean).length === 20, `size=${report.bracketSize}`);
}

// 5. International: separate by country as well.
{
  const list = [
    ...Array.from({ length: 4 }, (_, i) => athlete(`KG${i}`, 'Бишкек', 'Кыргызстан')),
    ...Array.from({ length: 4 }, (_, i) => athlete(`KZ${i}`, 'Алматы', 'Казахстан'))
  ];
  const { report } = seedWkfBracketWithProtection(list);
  check('international: scope detected', report.scope === 'international' && !!report.separationLevels?.includes('country'));
}

// 6. Bout generation covers the whole bracket.
{
  const tatamis = [{ id: 't1', tournamentId: 't', number: 1, name: 'Татами 1', status: 'ready' }] as Tatami[];
  const category = { id: 'c1', tournamentId: 't', discipline: 'kumite', gender: 'male' } as TournamentCategory;
  const list16 = Array.from({ length: 16 }, (_, i) => athlete(`K${i % 4}`, 'Бишкек'));
  const { bouts } = generateProtectedWkfCategoryBouts(category, list16, tatamis);
  const firstRound = bouts.filter((b) => b.roundStage === 'round_1_8');
  const inBouts = new Set(firstRound.flatMap((b) => [b.akaParticipantId, b.aoParticipantId]));
  check('16 athletes: 8 first-round bouts with all 16 athletes', firstRound.length === 8 && inBouts.size === 16, `bouts=${bouts.length}`);
  check('16 athletes: 15 elimination bouts (repechage is created after the semi-finals)', bouts.length === 15);

  const list5 = Array.from({ length: 5 }, (_, i) => athlete(`K${i}`, 'Ош'));
  const { bouts: b5 } = generateProtectedWkfCategoryBouts(category, list5, tatamis);
  const qf = b5.filter((b) => b.roundStage === 'quarter_final');
  check('5 athletes: 1 quarter-final (3 byes), semis and final exist', qf.length === 1 && b5.some((b) => b.roundStage === 'final'), `bouts=${b5.map((b) => b.roundStage).join(',')}`);
}

{
  const { scope } = detectSeparation([athlete('A', 'Бишкек'), athlete('B', 'Бишкек')]);
  check('detect: two clubs in one city = local', scope === 'local');
}

{
  const a = athlete('x', 'Ош'); a.clubId = 'id-1'; a.clubName = 'СК "Тигр"';
  const b = athlete('y', 'Ош'); b.clubId = 'id-2'; b.clubName = 'СК «Тигр»';
  const { levels } = detectSeparation([a, b, athlete('z', 'Ош')]);
  const { slots } = seedWkfBracketWithProtection([a, b, athlete('z', 'Ош'), athlete('w', 'Ош')]);
  const ia = slots.indexOf(a), ib = slots.indexOf(b);
  check('club names with different quotes are one club', Math.floor(ia / 2) !== Math.floor(ib / 2), `levels=${levels}`);
}

// ---------- Draw rules (federation-neutral settings) ----------
{
  check('rules: neutral by default', drawRulesOf(undefined).preset === 'neutral' && drawRulesOf(undefined).seeding === 'none' && drawRulesOf(undefined).separate.length === 4);
  const clean = sanitizeDrawRules({ preset: 'hack', separate: ['club', 'planet'], seeding: 'x', thirdPlace: 'gold' });
  check('rules: server keeps only valid values', !!clean && clean.preset === 'custom' && clean.separate.join() === 'club' && clean.seeding === 'none' && clean.thirdPlace === undefined, JSON.stringify(clean));
  check('rules: SKIF preset → two bronzes, WKF → repechage', DRAW_PRESETS.skif.thirdPlace === 'two_bronze' && DRAW_PRESETS.wkf.thirdPlace === 'repechage');

  // Separation switched off for city: everyone from one club in different cities is separated only by club
  const list = [...Array.from({ length: 4 }, () => athlete('A', 'Ош')), ...Array.from({ length: 4 }, () => athlete('B', 'Бишкек'))];
  const { report } = seedWkfBracketWithProtection(list, undefined, { separate: ['club'], seeding: 'none' });
  check('rules: only the chosen levels are used', report.separationLevels?.join() === 'club', `levels=${report.separationLevels}`);

  // Seeding by rank: the two black belts are seeds 1 and 2 (meet only in the final), the top seed gets the bye
  for (let run = 0; run < 20; run++) {
    const field = Array.from({ length: 7 }, (_, i) => athlete(`S${i}`, 'Бишкек'));
    field[3].beltRank = 'black_2dan'; field[5].beltRank = 'black_1dan';
    const { slots } = seedWkfBracketWithProtection(field, undefined, { separate: ['club'], seeding: 'rank' });
    const i1 = slots.indexOf(field[3]), i2 = slots.indexOf(field[5]);
    if (meetRound(i1, i2) !== 3 || slots[i1 ^ 1] !== null) { check('rules: rank seeding puts top belts apart with the bye', false, `slots ${i1},${i2}`); break; }
    if (run === 19) check('rules: rank seeding puts top belts apart with the bye (20 runs)', true);
  }
}

// ---------- Auto mode: every category size gets a full, valid bracket ----------
{
  const tatamis = [{ id: 't1', tournamentId: 't', number: 1, name: 'Татами 1', status: 'ready' }] as Tatami[];
  let bad = '';
  for (let n = 2; n <= 40; n++) {
    const category = { id: `auto${n}`, tournamentId: 't', discipline: 'kumite', gender: 'male' } as TournamentCategory;
    const list = Array.from({ length: n }, (_, i) => athlete(`K${i % 5}`, i % 2 ? 'Ош' : 'Бишкек'));
    const { bouts } = generateProtectedWkfCategoryBouts(category, list, tatamis, { rules: { separate: ['club', 'city'], seeding: n % 2 ? 'rank' : 'none' } });
    const placed = placements(bouts, category.id).map((p) => p.participantId);
    const size = bracketSizeFor(n);
    // n athletes need n−1 bouts to find a winner; byes = size − n, all in the first round
    if (new Set(placed).size !== n || bouts.length !== n - 1 || placements(bouts, category.id).filter((p) => p.bye).length !== size - n) bad += ` n=${n}`;
  }
  check('auto: 2…40 athletes — everyone placed once, n−1 bouts, byes only in the first round', !bad, bad);
}

// ---------- Manual mode: swaps and tatami moves ----------
{
  const tatamis = [{ id: 't1', tournamentId: 't', number: 1, name: 'Татами 1', status: 'ready' }] as Tatami[];
  const category = { id: 'man', tournamentId: 't', discipline: 'kumite', gender: 'male' } as TournamentCategory;
  const list = Array.from({ length: 8 }, (_, i) => athlete(`M${i}`, 'Бишкек'));
  const find = (id?: string) => list.find((p) => p.id === id);
  const { bouts } = generateProtectedWkfCategoryBouts(category, list, tatamis, { startTime: '09:00' });
  const qf = bouts.filter((b) => b.roundStage === 'quarter_final').sort((a, b) => a.bracketPosition - b.bracketPosition);
  const a = qf[0].akaParticipantId!, b = qf[1].aoParticipantId!;

  // Swap before any bout: places change, nothing is reset, no warning needed
  const impact0 = swapImpact(bouts, 'man', a, b);
  const s0 = swapParticipants(bouts, 'man', a, b, find);
  const q0 = s0.bouts.filter((x) => x.roundStage === 'quarter_final').sort((x, y) => x.bracketPosition - y.bracketPosition);
  check('swap: two athletes change places', q0[0].akaParticipantId === b && q0[1].aoParticipantId === a && q0[0].akaParticipant?.id === b);
  check('swap: nothing played → nothing reset', impact0.reset === 0 && impact0.playedInCategory === 0 && s0.reset.length === 0);
  check('swap: everyone still placed once', new Set(placements(s0.bouts, 'man').map((p) => p.participantId)).size === 8);

  // Bout 1 played (winner moved to the semi-final), then the winner is swapped away → result reset, semi cleared
  const played = applyBoutResult(bouts, { ...qf[0], status: 'completed', winnerId: a, akaScore: 3 }, find, 'repechage');
  const impact1 = swapImpact(played, 'man', a, b);
  check('swap after a result: warning counts the bout to reset', impact1.reset === 1 && impact1.playedInCategory === 1, JSON.stringify(impact1));
  const s1 = swapParticipants(played, 'man', a, b, find);
  const q1 = s1.bouts.find((x) => x.id === qf[0].id)!;
  const semi = s1.bouts.find((x) => x.roundStage === 'semi_final' && x.bracketPosition === 1)!;
  check('swap after a result: bout reset to «scheduled», score cleared', q1.status === 'scheduled' && !q1.winnerId && q1.akaScore === 0 && q1.akaParticipantId === b);
  check('swap after a result: winner taken back from the semi-final', !semi.akaParticipantId);

  // A swap that does not touch the played bout keeps its result
  const c = qf[2].akaParticipantId!, d = qf[3].aoParticipantId!;
  const s2 = swapParticipants(played, 'man', c, d, find);
  check('swap elsewhere keeps finished results', s2.reset.length === 0 && s2.bouts.find((x) => x.id === qf[0].id)!.winnerId === a);

  // Bye athlete swapped with a first-round athlete (5 athletes → 3 byes)
  const five = Array.from({ length: 5 }, (_, i) => athlete(`F${i}`, 'Ош'));
  const g5 = generateProtectedWkfCategoryBouts({ ...category, id: 'five' } as TournamentCategory, five, tatamis).bouts;
  const pl = placements(g5, 'five');
  const byeP = pl.find((p) => p.bye)!, fightP = pl.find((p) => !p.bye)!;
  const s5 = swapParticipants(g5, 'five', byeP.participantId, fightP.participantId, (id) => five.find((p) => p.id === id));
  const pl2 = placements(s5.bouts, 'five');
  check('swap: bye ↔ first-round athlete', pl2.find((p) => p.participantId === fightP.participantId)!.bye && !pl2.find((p) => p.participantId === byeP.participantId)!.bye);

  // Category to another tatami: unfinished bouts move, finished stay, times start at the new start
  const mv = moveCategoryToTatami(played, 'man', 3, '11:00');
  const movedBouts = mv.bouts.filter((x) => x.categoryId === 'man' && x.status !== 'completed');
  check('tatami: category moved, finished bout stays', mv.moved === 6 && mv.kept === 1 && movedBouts.every((x) => x.tatamiNumber === 3) && mv.bouts.find((x) => x.id === qf[0].id)!.tatamiNumber === 1);
  check('tatami: times shifted to the new start', movedBouts.map((x) => x.scheduledTime).sort()[0] === '11:00', movedBouts.map((x) => x.scheduledTime).join(','));
  check('tatami: category tatami = where its upcoming bouts are', categoryTatami(mv.bouts, 'man') === 3);
  const pm = moveParticipantToTatami(bouts, 'man', c, 2);
  check('tatami: one athlete\'s upcoming bout moved', pm.moved === 1 && pm.bouts.find((x) => x.akaParticipantId === c)!.tatamiNumber === 2);
  check('outdated: new entry after the draw is noticed', bracketOutdated(bouts, 'man', [...list.map((p) => p.id), 'late']) && !bracketOutdated(bouts, 'man', list.map((p) => p.id)));
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll draw checks passed');
process.exit(failures ? 1 : 0);
