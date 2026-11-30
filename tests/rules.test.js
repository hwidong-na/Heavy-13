/*!
 * 무거운 13 — 규칙 자동 테스트
 * 실행: node tests/rules.test.js
 */
'use strict';

const assert = require('assert');
const H = require('../engine.js');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✅ ' + name);
  } catch (err) {
    failed++;
    console.log('  ❌ ' + name);
    console.log('     ' + (err && err.message ? err.message : err));
  }
}

function section(title) {
  console.log('\n▶ ' + title);
}

function makePlayers() {
  return ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((id, i) => ({
    id: id, name: id, seat: i, isHuman: false,
    personality: H.AI_PROFILES[0],
    cards: H.freshCards(), chips: H.freshChips(), usedCards: [], usedChips: { R: 0, G: 0, B: 0, RAINBOW: 0 },
    penalty: 0, lastPenaltyRound: null
  }));
}

function totalChips(chips) {
  return chips.R + chips.G + chips.B + chips.RAINBOW;
}

function playUntil(game, predicate, maxSteps = 6000) {
  for (let i = 0; i < maxSteps; i++) {
    if (predicate(game)) return true;
    game.stepAuto();
  }
  return predicate(game);
}

/* ───────────────────────── 1. 배치 순서 ───────────────────────── */

section('배치 순서');

test('레인보우 칩이 일반 색칩보다 먼저, 각 그룹은 높은 숫자 우선', () => {
  const players = makePlayers();
  const subs = {
    p0: { card: 1, chip: 'R' },
    p1: { card: 5, chip: 'G' },
    p2: { card: 2, chip: 'RAINBOW' },
    p3: { card: 6, chip: 'B' },
    p4: { card: 0, chip: 'RAINBOW' },
    p5: { card: 4, chip: 'R' },
    p6: { card: 3, chip: 'G' }
  };
  const order = H.computeOrder(subs, players, 'p0');
  assert.deepStrictEqual(order, ['p2', 'p4', 'p3', 'p1', 'p5', 'p6', 'p0']);
});

test('같은 숫자는 선 플레이어부터 시계방향', () => {
  const players = makePlayers();
  const subs = {
    p0: { card: 3, chip: 'R' },
    p1: { card: 3, chip: 'G' },
    p2: { card: 3, chip: 'B' },
    p3: { card: 3, chip: 'R' },
    p4: { card: 3, chip: 'G' },
    p5: { card: 3, chip: 'B' },
    p6: { card: 3, chip: 'RAINBOW' }
  };
  // 선이 p4: 레인보우 p6 → 같은 숫자 그룹은 p4 → p5 → p0 → p1 → p2 → p3
  const order = H.computeOrder(subs, players, 'p4');
  assert.deepStrictEqual(order, ['p6', 'p4', 'p5', 'p0', 'p1', 'p2', 'p3']);
});

test('선 플레이어가 레인보우 그룹에서 동점이면 먼저', () => {
  const players = makePlayers();
  const subs = {
    p0: { card: 2, chip: 'R' },
    p1: { card: 2, chip: 'RAINBOW' },
    p2: { card: 2, chip: 'RAINBOW' },
    p3: { card: 2, chip: 'RAINBOW' }
  };
  const order = H.computeOrder(subs, players, 'p2');
  assert.deepStrictEqual(order.slice(0, 3), ['p2', 'p3', 'p1']);
});

/* ───────────────────────── 2. 패스 역순 ───────────────────────── */

section('패스');

test('패스한 사람은 일반 배치 뒤, 먼저 패스한 사람이 가장 나중', () => {
  const plan = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const finalOrder = H.orderAfterPasses(plan, ['c', 'a', 'f']);
  assert.deepStrictEqual(finalOrder, ['b', 'd', 'e', 'g', 'f', 'a', 'c']);
});

test('전원이 패스하면 패스 역순으로만 배치', () => {
  const plan = ['a', 'b', 'c'];
  assert.deepStrictEqual(H.orderAfterPasses(plan, ['a', 'b', 'c']), ['c', 'b', 'a']);
});

test('사람이 패스하면 그 라운드에서 가장 마지막에 배치된다', () => {
  const game = H.createGame({ rng: H.mulberry32(31) });
  game.submitHuman(3, 'R');
  game.beginPlacement();

  let guard = 0;
  while (game.state.phase === 'place' && guard++ < 30) {
    if (game.state.queue[0] === 'me') { game.humanPass(); break; }
    game.advance();
  }
  assert.ok(game.state.passed['me'], '패스가 기록되어야 한다');
  assert.throws(() => game.humanPass(), /이미|차례/);

  // 패스한 뒤에도 자기 차례는 돌아온다(모든 일반 배치가 끝난 다음).
  guard = 0;
  while (game.state.phase === 'place' && guard++ < 30) {
    if (game.state.queue[0] === 'me') {
      const chip = game.state.submissions['me'].chip;
      game.humanPlace(chip === 'RAINBOW' ? 'G' : chip);
    } else {
      game.advance();
    }
  }

  const evts = game.state.roundEvents;
  const passOrder = evts.filter((e) => e.type === 'pass').map((e) => e.playerId);
  const placements = evts.filter((e) => e.type !== 'pass').map((e) => e.playerId);
  assert.strictEqual(placements.length, 7);
  // 패스한 사람들은 이번 라운드 마지막에, 패스 순서의 역순으로 배치된다.
  const reversedPassers = passOrder.slice().reverse();
  assert.deepStrictEqual(placements.slice(7 - reversedPassers.length), reversedPassers);
  assert.ok(passOrder.indexOf('me') >= 0, '내가 패스한 기록이 있어야 한다');
});

/* ───────────────────── 3. 13 이상 붕괴 ───────────────────── */

section('붕괴와 벌점');

test('6 + 6 = 12는 안전, 1을 더하면 붕괴하며 기존 바위 2개가 벌점', () => {
  const board = { R: [], G: [], B: [] };
  H.applyPlacementToBoard(board, 'a', 'R', 6, 1);
  H.applyPlacementToBoard(board, 'b', 'R', 6, 2);
  assert.strictEqual(H.sumRocks(board.R), 12);
  const ev = H.applyPlacementToBoard(board, 'c', 'R', 1, 3);
  assert.strictEqual(ev.collapsed, true);
  assert.strictEqual(ev.penalty, 2);
  assert.strictEqual(board.R.length, 1, '방금 올린 바위 하나만 남는다');
  assert.strictEqual(board.R[0].value, 1);
  assert.strictEqual(H.sumRocks(board.R), 1);
});

test('0 카드도 붕괴 시 개수로 계산된다', () => {
  const board = { R: [], G: [], B: [] };
  H.applyPlacementToBoard(board, 'a', 'B', 0, 1);
  H.applyPlacementToBoard(board, 'b', 'B', 6, 2);
  H.applyPlacementToBoard(board, 'c', 'B', 6, 3); // 12
  const ev = H.applyPlacementToBoard(board, 'd', 'B', 1, 4); // 13 → 붕괴, 3개
  assert.strictEqual(ev.penalty, 3);
  assert.strictEqual(board.B.length, 1);
  assert.strictEqual(board.B[0].value, 1);
});

test('붕괴가 일어나면 벌점이 붙고 그 사람이 다음 선이 된다', () => {
  const game = H.createGame({ rng: H.mulberry32(11) });
  const st = game.state;
  const me = game.human();
  const other = st.players.find((p) => !p.isHuman);

  st.pedestals.R = [
    { value: 6, owner: other.id, round: 1 },
    { value: 6, owner: other.id, round: 1 }
  ];
  st.phase = 'place';
  st.startPlayer = 'me';
  st.submissions = {
    me: { card: 1, chip: 'R' },
    [other.id]: { card: 2, chip: 'G' }
  };
  st.orderPlan = ['me', other.id];
  st.queue = ['me', other.id];
  st.passQueue = [];
  st.passed = {};
  st.roundEvents = [];
  st.roundPenalties = [];

  game.humanPlace('R');
  assert.strictEqual(me.penalty, 2);
  assert.strictEqual(st.lastPenalizer, 'me');
  assert.strictEqual(st.pedestals.R.length, 1, '내 바위 하나만 남는다');

  game.advance(); // 남은 한 명 배치 → 라운드 종료
  assert.strictEqual(st.phase, 'roundEnd');
  assert.strictEqual(st.roundSummary.nextStart, 'me', '마지막 벌점자가 다음 선');
});

/* ───────────────────── 4. 8라운드 재지급 ───────────────────── */

section('세트 재지급');

test('8라운드 시작 시 카드·칩이 새로 지급된다', () => {
  const game = H.createGame({ rng: H.mulberry32(2024), humanAsAI: true });
  const reached = playUntil(game, (g) => g.state.round === 8 && g.state.phase === 'select');
  assert.ok(reached, '8라운드에 도달해야 한다');

  game.state.players.forEach((p) => {
    assert.deepStrictEqual(p.cards, [0, 1, 2, 3, 4, 5, 6], p.name + ' 새 카드');
    assert.deepStrictEqual(p.chips, { R: 2, G: 2, B: 2, RAINBOW: 1 }, p.name + ' 새 칩');
    assert.strictEqual(p.usedCards.length, 0);
  });
  assert.ok(game.state.refillNotice, '재지급 안내가 켜져야 한다');
});

test('8라운드 시작 시점 받침대 바위는 7라운드 종료 상태 그대로', () => {
  const game = H.createGame({ rng: H.mulberry32(777), humanAsAI: true });
  playUntil(game, (g) => g.state.round === 7 && g.state.phase === 'roundEnd');
  const snapshot = JSON.stringify(game.state.pedestals);
  game.nextRound();
  assert.strictEqual(game.state.round, 8);
  assert.strictEqual(JSON.stringify(game.state.pedestals), snapshot);
});

/* ───────────────────────── 5. 순위 ───────────────────────── */

section('최종 순위');

test('벌점 적은 순, 동점이면 더 최근 벌점자가 하위', () => {
  const rows = H.computeRanking([
    { id: 'A', name: 'A', penalty: 0, lastPenaltyRound: null },
    { id: 'B', name: 'B', penalty: 0, lastPenaltyRound: null },
    { id: 'C', name: 'C', penalty: 2, lastPenaltyRound: 10 },
    { id: 'D', name: 'D', penalty: 2, lastPenaltyRound: 3 },
    { id: 'E', name: 'E', penalty: 3, lastPenaltyRound: 14 },
    { id: 'F', name: 'F', penalty: 4, lastPenaltyRound: 7 },
    { id: 'G', name: 'G', penalty: 5, lastPenaltyRound: 1 }
  ]);
  assert.deepStrictEqual(rows.map((r) => r.playerId), ['A', 'B', 'D', 'C', 'E', 'F', 'G']);
  assert.deepStrictEqual(rows.map((r) => r.rank), [1, 1, 3, 4, 5, 6, 7]);
  assert.strictEqual(rows[0].win, true);
  assert.strictEqual(rows[1].win, true);
  assert.strictEqual(rows[4].eliminated, false);
  assert.strictEqual(rows[5].eliminated, true);
  assert.strictEqual(rows[6].eliminated, true);
});

/* ───────────────────── 6. 전체 게임 불변식 ───────────────────── */

section('14라운드 전체 게임');

function playFullGame(seed) {
  const game = H.createGame({ rng: H.mulberry32(seed), humanAsAI: true });
  let guard = 0;
  while (game.state.phase !== 'gameOver' && guard++ < 8000) game.stepAuto();
  return game;
}

test('한 게임이 14라운드까지 끝나고 최종 순위가 나온다', () => {
  const game = playFullGame(1234);
  assert.strictEqual(game.state.phase, 'gameOver');
  assert.strictEqual(game.state.round, 14);
  assert.strictEqual(game.state.ranking.length, 7);
  assert.ok(game.state.ranking.some((r) => r.win), '우승자가 있어야 한다');
  assert.ok(game.state.ranking.filter((r) => r.eliminated).length >= 2, '6·7위 탈락 표시');
});

test('매 라운드 카드 1장·칩 1개를 쓰고, 14라운드가 끝나면 전부 소진된다', () => {
  for (const seed of [5, 6, 7]) {
    const game = H.createGame({ rng: H.mulberry32(seed), humanAsAI: true });
    let guard = 0;
    while (game.state.phase !== 'gameOver' && guard++ < 8000) {
      if (game.state.phase === 'select') {
        const before = game.state.players.map((p) => ({ cards: p.cards.length, chips: totalChips(p.chips) }));
        game.stepAuto(); // select → reveal
        game.state.players.forEach((p, i) => {
          assert.strictEqual(p.cards.length, before[i].cards - 1, '카드 1장 소모');
          assert.strictEqual(totalChips(p.chips), before[i].chips - 1, '칩 1개 소모');
        });
      } else {
        game.stepAuto();
      }
    }
    assert.strictEqual(game.state.phase, 'gameOver');
    game.state.players.forEach((p) => {
      assert.strictEqual(p.cards.length, 0, '남은 카드 없음');
      assert.strictEqual(totalChips(p.chips), 0, '남은 칩 없음');
    });
  }
});

test('라운드마다 정확히 7명이 배치되고 벌점은 0 이상', () => {
  const game = H.createGame({ rng: H.mulberry32(99), humanAsAI: true });
  let guard = 0;
  while (game.state.phase !== 'gameOver' && guard++ < 8000) {
    if (game.state.phase === 'roundEnd') {
      const placed = game.state.roundEvents.filter((e) => e.type === 'place' || e.type === 'collapse');
      assert.strictEqual(placed.length, 7, '라운드 ' + game.state.round + ': 7명 전원 배치');
      game.state.players.forEach((p) => assert.ok(p.penalty >= 0));
      const sums = ['R', 'G', 'B'].map((k) => H.sumRocks(game.state.pedestals[k]));
      sums.forEach((s) => assert.ok(s <= 12, '라운드 종료 시 받침대 합은 12 이하: ' + s));
    }
    game.stepAuto();
  }
});

test('패스가 발생하면 패스한 사람도 반드시 배치된다', () => {
  let sawPass = false;
  for (const seed of [3, 21, 42, 88]) {
    const game = H.createGame({ rng: H.mulberry32(seed), humanAsAI: true });
    let guard = 0;
    while (game.state.phase !== 'gameOver' && guard++ < 8000) {
      if (game.state.phase === 'roundEnd') {
        const passers = game.state.roundEvents.filter((e) => e.type === 'pass');
        if (passers.length) {
          sawPass = true;
          const placedIds = new Set(
            game.state.roundEvents.filter((e) => e.type !== 'pass').map((e) => e.playerId)
          );
          passers.forEach((e) => assert.ok(placedIds.has(e.playerId), '패스한 사람도 배치'));
        }
      }
      game.stepAuto();
    }
  }
  assert.ok(sawPass, '여러 판 중 패스가 한 번은 나와야 한다');
});

test('AI는 빈 판에서 큰 수를 먼저 낸다(1라운드 평균 카드 > 3)', () => {
  const avgList = [];
  for (const seed of [1, 2, 3, 4, 5]) {
    const game = H.createGame({ rng: H.mulberry32(seed), humanAsAI: true });
    game.stepAuto();
    const cards = Object.values(game.state.submissions).map((s) => s.card);
    avgList.push(cards.reduce((a, b) => a + b, 0) / cards.length);
  }
  const avg = avgList.reduce((a, b) => a + b, 0) / avgList.length;
  assert.ok(avg > 3, '1라운드 평균 카드 ' + avg.toFixed(2));
});

/* ───────────────────────── 결과 ───────────────────────── */

console.log('\n────────────────────────');
console.log('통과 ' + passed + ' / 실패 ' + failed);
if (failed > 0) process.exit(1);
