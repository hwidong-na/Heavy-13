/*!
 * 무거운 13 (Heavy 13) — 규칙 엔진 + AI
 * 순수 자바스크립트. 브라우저에서는 window.Heavy13, Node에서는 module.exports로 노출된다.
 * 외부 라이브러리 없음, 빌드 없음.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Heavy13 = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ───────────────────────── 상수 ───────────────────────── */

  var PEDESTALS = ['R', 'G', 'B'];
  var PEDESTAL_LABEL = { R: '빨강', G: '초록', B: '파랑' };
  var CHIP_KEYS = ['R', 'G', 'B', 'RAINBOW'];
  var CHIP_LABEL = { R: '빨강', G: '초록', B: '파랑', RAINBOW: '레인보우' };

  var COLLAPSE_LIMIT = 13; // 합이 13 이상이면 붕괴
  var TOTAL_ROUNDS = 14;
  var SET_LENGTH = 7;      // 7라운드마다 카드·칩 재지급
  var PLAYER_COUNT = 7;
  var HUMAN_ID = 'me';

  /* ───────────────────────── AI 성향 ───────────────────────── */

  var AI_PROFILES = [
    { id: 'ai_suik',  name: '수읽기', style: '냉철한 계산형', caution: 1.35, bait: 0.35, reset: 0.50, noise: 0.16, pass: 0.55, early: 1.05 },
    { id: 'ai_bul',   name: '불꽃',   style: '선제 공격형',   caution: 0.78, bait: 1.05, reset: 0.80, noise: 0.38, pass: 0.22, early: 1.40 },
    { id: 'ai_eol',   name: '얼음장', style: '끈질긴 인내형', caution: 1.15, bait: 0.50, reset: 0.35, noise: 0.22, pass: 0.95, early: 0.70 },
    { id: 'ai_jeo',   name: '저울',   style: '균형 잡힌 실리형', caution: 1.00, bait: 0.70, reset: 0.60, noise: 0.28, pass: 0.50, early: 1.00 },
    { id: 'ai_seung', name: '승부사', style: '과감한 역전형', caution: 0.62, bait: 1.20, reset: 1.00, noise: 0.50, pass: 0.14, early: 1.20 },
    { id: 'ai_sona',  name: '소나기', style: '변칙 교란형',   caution: 0.95, bait: 0.90, reset: 0.75, noise: 0.55, pass: 0.60, early: 1.10 }
  ];

  var BALANCED_PROFILE = { id: 'auto', name: '자동', style: '자동 플레이', caution: 1.0, bait: 0.7, reset: 0.6, noise: 0.3, pass: 0.5, early: 1.0 };

  /* ───────────────────────── 기본 도구 ───────────────────────── */

  function freshCards() { return [0, 1, 2, 3, 4, 5, 6]; }
  function freshChips() { return { R: 2, G: 2, B: 2, RAINBOW: 1 }; }
  function blankChipUse() { return { R: 0, G: 0, B: 0, RAINBOW: 0 }; }

  function sumRocks(rocks) {
    var s = 0;
    for (var i = 0; i < rocks.length; i++) s += rocks[i].value;
    return s;
  }

  function cloneBoard(board) {
    return {
      R: board.R.map(function (r) { return { value: r.value, owner: r.owner, round: r.round }; }),
      G: board.G.map(function (r) { return { value: r.value, owner: r.owner, round: r.round }; }),
      B: board.B.map(function (r) { return { value: r.value, owner: r.owner, round: r.round }; })
    };
  }

  function averageSum(board) {
    return (sumRocks(board.R) + sumRocks(board.G) + sumRocks(board.B)) / 3;
  }

  function boardPressure(board) {
    var s = 0;
    PEDESTALS.forEach(function (ped) {
      var sum = sumRocks(board[ped]);
      var c = board[ped].length;
      if (sum >= 12) s += 4;
      else if (sum >= 10) s += 2;
      else if (sum >= 8) s += 0.7;
      s += c * 0.3;
    });
    return s;
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ───────────────────── 규칙: 배치 순서 ───────────────────── */

  /**
   * 제출물(submissions)로부터 배치 순서를 만든다.
   *  1) 레인보우 칩: 카드 숫자 내림차순, 같으면 선 플레이어부터 시계방향
   *  2) 일반 색칩  : 카드 숫자 내림차순, 같으면 선 플레이어부터 시계방향
   */
  function computeOrder(submissions, players, startPlayerId) {
    var n = players.length;
    var seatIndex = {};
    players.forEach(function (p, i) { seatIndex[p.id] = i; });
    var startSeat = seatIndex[startPlayerId] || 0;

    function clockwise(id) { return (seatIndex[id] - startSeat + n) % n; }
    function cmp(a, b) { return (b.card - a.card) || (clockwise(a.id) - clockwise(b.id)); }

    var rainbow = [], normal = [];
    players.forEach(function (p) {
      var sub = submissions[p.id];
      if (!sub) return;
      var rec = { id: p.id, card: sub.card, chip: sub.chip };
      (sub.chip === 'RAINBOW' ? rainbow : normal).push(rec);
    });
    rainbow.sort(cmp);
    normal.sort(cmp);
    return rainbow.concat(normal).map(function (r) { return r.id; });
  }

  /**
   * 패스가 일어났을 때의 최종 배치 순서(순수 함수).
   * 모든 일반 배치가 끝난 뒤, 먼저 패스한 사람일수록 가장 나중에 배치된다.
   */
  function orderAfterPasses(orderPlan, passSequence) {
    var passed = {};
    passSequence.forEach(function (id) { passed[id] = true; });
    var straight = orderPlan.filter(function (id) { return !passed[id]; });
    return straight.concat(passSequence.slice().reverse());
  }

  /* ─────────────────── 규칙: 바위 올리기/붕괴 ─────────────────── */

  /**
   * 받침대에 바위를 하나 올린다.
   * 합이 13 이상이 되면, 원래 있던 바위들을 모두 수거해 "바위 개수"만큼 벌점.
   * 방금 올린 바위 1개는 빈 받침대에 홀로 남는다. (0 카드도 개수로 센다)
   */
  function applyPlacementToBoard(board, playerId, pedestal, cardValue, round) {
    var rocks = board[pedestal];
    var prevSum = sumRocks(rocks);
    var prevCount = rocks.length;
    var total = prevSum + cardValue;

    if (total >= COLLAPSE_LIMIT) {
      board[pedestal] = [{ value: cardValue, owner: playerId, round: round }];
      return {
        collapsed: true,
        penalty: prevCount,
        collectedSum: prevSum,
        nextSum: cardValue,
        total: total
      };
    }

    rocks.push({ value: cardValue, owner: playerId, round: round });
    return { collapsed: false, penalty: 0, nextSum: total, total: total };
  }

  /* ─────────────────── 규칙: 최종 순위 ─────────────────── */

  /**
   * 벌점이 적을수록 상위.
   * 동점이면 더 최근에 벌점을 받은 사람이 하위 (벌점 0인 사람 최우선).
   */
  function computeRanking(players) {
    var sorted = players.slice().sort(function (a, b) {
      if (a.penalty !== b.penalty) return a.penalty - b.penalty;
      var ar = a.lastPenaltyRound == null ? -1 : a.lastPenaltyRound;
      var br = b.lastPenaltyRound == null ? -1 : b.lastPenaltyRound;
      return ar - br;
    });

    var rows = [];
    var lastKey = null, lastRank = 0;
    sorted.forEach(function (p, i) {
      var key = p.penalty + '|' + (p.lastPenaltyRound == null ? -1 : p.lastPenaltyRound);
      var rank = key === lastKey ? lastRank : i + 1;
      lastKey = key;
      lastRank = rank;
      rows.push({
        playerId: p.id,
        name: p.name,
        isHuman: !!p.isHuman,
        penalty: p.penalty,
        lastPenaltyRound: p.lastPenaltyRound,
        rank: rank,
        win: rank === 1,
        eliminated: rank >= PLAYER_COUNT - 1 // 6·7위 탈락
      });
    });
    return rows;
  }

  /* ───────────────────── AI: 위치 평가 ───────────────────── */

  /** 이 받침대에 이 카드를 올렸을 때의 전략 가치(내 관점). */
  function placeValue(board, player, pedestal, card) {
    var p = player.personality;
    var rocks = board[pedestal];
    var sum = sumRocks(rocks);
    var count = rocks.length;
    var total = sum + card;
    var v = 0;

    if (total >= COLLAPSE_LIMIT) {
      // 붕괴를 일으키면 기존 바위를 벌점으로 떠안는다.
      v -= count * 9 * p.caution;
      // 비싼 받침대를 싸게 리셋하는 가치(벌점이 1~2개일 때 특히 매력적)
      v += p.reset * (sum * 0.55 - count * 3.2);
      // 리셋 뒤 내 바위 하나만 남는 상태
      v += p.bait * (2.2 - count * 0.3);
    } else {
      // 다음 라운드에 내가 다시 이 받침대를 써야 할 위험
      var risk = total >= 11 ? 5.2 : total >= 9 ? 2.4 : total >= 7 ? 0.7 : 0;
      v -= risk * p.caution;
      // 다음 사람을 압박하는 위치(합 9~12, 바위 적음)
      if (total >= 9 && count <= 2) v += p.bait * (total - 7) * 0.9;
      // 빈 받침대 개척
      if (count === 0) v += 1.4;
      // 합 12는 다음 사람이 무조건 붕괴시키는 자리
      if (total === 12) v += p.bait * 1.1;
    }
    return v;
  }

  /** 카드+칩 조합의 정적 가치. 판의 합·남은 패·주도권을 함께 본다. */
  function candidateValue(state, player, card, chip) {
    var p = player.personality;
    var board = state.pedestals;
    var bestPed, value;

    if (chip === 'RAINBOW') {
      bestPed = null; value = -Infinity;
      PEDESTALS.forEach(function (ped) {
        var v = placeValue(board, player, ped, card);
        if (v > value) { value = v; bestPed = ped; }
      });
    } else {
      bestPed = chip;
      value = placeValue(board, player, chip, card);
    }

    // 카드 경제: 받침대가 낮을 때는 큰 수를 먼저, 높을 때는 작은 수를 아껴 쓴다.
    var avg = averageSum(board);
    var lowness = Math.max(0, Math.min(1.35, (7.0 - avg) / 6));
    value += (card - 3) * 0.55 * lowness * p.early;

    // 큰 카드는 먼저 배치되어 주도권을 준다.
    value += (card / 6) * 0.5 * p.early;

    // 칩 경제
    if (chip === 'RAINBOW') {
      // 판이 평평할 때는 레인보우의 '받침대 선택' 가치가 낮다. 위험한 받침대가 늘수록 값이 오른다.
      var dangerBoards = PEDESTALS.filter(function (ped) { return sumRocks(board[ped]) >= 9; }).length;
      value += -0.5 + dangerBoards * 0.9 * p.caution;
      if (player.cards.length <= 2) value += 0.7; // 막바지에 아껴 둔 레인보우
    } else if (player.chips[chip] > 1) {
      value += 0.25; // 같은 색이 하나 더 남아 있으면 부담이 적다
    }

    return { value: value, pedestal: bestPed };
  }

  /* ───────────────────── AI: 시뮬레이션 ───────────────────── */

  /** 시뮬레이션용 배치/패스 결정(가벼운 정책). */
  function simulatedPolicy(board, player, sub, alreadyPassed) {
    var p = player.personality;
    var opts = sub.chip === 'RAINBOW' ? PEDESTALS : [sub.chip];
    var best = null;
    opts.forEach(function (ped) {
      var v = placeValue(board, player, ped, sub.card);
      if (!best || v > best.value) best = { pedestal: ped, value: v };
    });

    if (!alreadyPassed) {
      var rocks = board[best.pedestal];
      var total = sumRocks(rocks) + sub.card;
      var pen = total >= COLLAPSE_LIMIT ? rocks.length : 0;
      var chance = p.pass * (pen >= 2 ? 0.55 : pen === 1 ? 0.18 : 0.02);
      if (p.rng ? p.rng() < chance : Math.random() < chance) return { type: 'pass' };
    }
    return { type: 'place', pedestal: best.pedestal };
  }

  /* ───────────────────── 게임 인스턴스 ───────────────────── */

  function createGame(options) {
    options = options || {};
    var rng = options.rng || Math.random;
    var humanName = options.humanName || '나';
    var profiles = options.aiProfiles || AI_PROFILES;

    var players = [];
    var humanSeat = options.humanSeat != null ? options.humanSeat : Math.floor(rng() * PLAYER_COUNT);
    var aiIdx = 0;
    for (var seat = 0; seat < PLAYER_COUNT; seat++) {
      if (seat === humanSeat) {
        players.push({
          id: HUMAN_ID,
          name: humanName,
          isHuman: !options.humanAsAI,
          seat: seat,
          personality: BALANCED_PROFILE,
          cards: freshCards(),
          chips: freshChips(),
          usedCards: [],
          usedChips: blankChipUse(),
          penalty: 0,
          lastPenaltyRound: null
        });
      } else {
        var prof = profiles[aiIdx++ % profiles.length];
        players.push({
          id: prof.id,
          name: prof.name,
          style: prof.style,
          isHuman: false,
          seat: seat,
          personality: prof,
          cards: freshCards(),
          chips: freshChips(),
          usedCards: [],
          usedChips: blankChipUse(),
          penalty: 0,
          lastPenaltyRound: null
        });
      }
    }

    var state = null;

    function getPlayer(id) {
      for (var i = 0; i < players.length; i++) if (players[i].id === id) return players[i];
      return null;
    }

    function nameOf(id) {
      var p = getPlayer(id);
      return p ? p.name : id;
    }

    function pushLog(text) {
      state.log.push({ round: state.round, text: text });
      if (state.log.length > 80) state.log.shift();
    }

    function addRoundEvent(ev) {
      state.roundEvents.push(ev);
    }

    /* ── AI: 제출 선택 ── */

    function samplePick(player) {
      var list = [];
      player.cards.forEach(function (card) {
        CHIP_KEYS.forEach(function (chip) {
          if (player.chips[chip] > 0) {
            list.push({ card: card, chip: chip, v: candidateValue(state, player, card, chip).value });
          }
        });
      });
      if (!list.length) {
        var anyChip = CHIP_KEYS.filter(function (k) { return player.chips[k] > 0; })[0] || 'R';
        return { card: player.cards[0], chip: anyChip };
      }
      var temp = 0.85 + player.personality.noise * 1.6;
      var max = -Infinity;
      list.forEach(function (x) { if (x.v > max) max = x.v; });
      var weights = list.map(function (x) { return Math.exp((x.v - max) / temp); });
      var total = weights.reduce(function (a, b) { return a + b; }, 0);
      var r = rng() * total;
      for (var i = 0; i < list.length; i++) {
        r -= weights[i];
        if (r <= 0) return { card: list[i].card, chip: list[i].chip };
      }
      return { card: list[0].card, chip: list[0].chip };
    }

    function simulateFullRound(subs, meId) {
      var board = cloneBoard(state.pedestals);
      var order = computeOrder(subs, players, state.startPlayer);
      var queue = order.slice();
      var passQueue = [];
      var passed = {};
      var penalties = {};
      var guard = 0;

      while ((queue.length || passQueue.length) && guard++ < 60) {
        if (!queue.length) { queue = passQueue.slice().reverse(); passQueue = []; }
        var id = queue.shift();
        var player = getPlayer(id);
        var sub = subs[id];
        if (!sub) continue;
        var act = simulatedPolicy(board, player, sub, !!passed[id]);
        if (act.type === 'pass' && !passed[id]) { passed[id] = true; passQueue.push(id); continue; }
        var ped = sub.chip === 'RAINBOW' ? act.pedestal : sub.chip;
        var ev = applyPlacementToBoard(board, id, ped, sub.card, state.round);
        if (ev.collapsed) penalties[id] = (penalties[id] || 0) + ev.penalty;
      }
      return { board: board, penalties: penalties };
    }

    function chooseAiSubmission(player) {
      var K = 3;
      var cands = [];
      player.cards.forEach(function (card) {
        CHIP_KEYS.forEach(function (chip) {
          if (player.chips[chip] > 0) cands.push({ card: card, chip: chip });
        });
      });
      if (!cands.length) return { card: player.cards[0], chip: 'R' };

      // 상대의 이번 라운드 선택을 성향에 맞게 몇 가지 시나리오로 표본화한다.
      var scenarios = [];
      for (var k = 0; k < K; k++) {
        var subs = {};
        players.forEach(function (p) {
          if (p.id === player.id) return;
          subs[p.id] = samplePick(p);
        });
        scenarios.push(subs);
      }

      var best = null;
      cands.forEach(function (c) {
        var stat = candidateValue(state, player, c.card, c.chip);
        var penSum = 0, pressureSum = 0;
        scenarios.forEach(function (base) {
          var subs = Object.assign({}, base);
          subs[player.id] = { card: c.card, chip: c.chip };
          var res = simulateFullRound(subs, player.id);
          penSum += res.penalties[player.id] || 0;
          pressureSum += boardPressure(res.board);
        });
        var util = stat.value
          - (penSum / K) * 6.5 * player.personality.caution
          - (pressureSum / K) * 0.12;
        if (!best || util > best.util) best = { card: c.card, chip: c.chip, util: util };
      });

      // 성향에 따른 잡음: 가끔 2순위 선택
      if (best && cands.length > 1 && rng() < player.personality.noise * 0.18) {
        var second = cands
          .map(function (c) {
            var stat = candidateValue(state, player, c.card, c.chip);
            return { card: c.card, chip: c.chip, util: stat.value };
          })
          .sort(function (a, b) { return b.util - a.util; })[1];
        if (second) return { card: second.card, chip: second.chip };
      }
      return { card: best.card, chip: best.chip };
    }

    /* ── AI: 배치 턴 ── */

    function simulateRemainder(meId, meAction) {
      var board = cloneBoard(state.pedestals);
      var queue = state.queue.slice();
      var passQueue = state.passQueue.slice();
      var passed = Object.assign({}, state.passed);
      var subs = state.submissions;
      var myPenalty = 0;

      var myTurn = queue.shift();
      if (meAction.type === 'pass') {
        passed[myTurn] = true;
        passQueue.push(myTurn);
      } else {
        var mySub = subs[myTurn];
        var myPed = mySub.chip === 'RAINBOW' ? meAction.pedestal : mySub.chip;
        var myEv = applyPlacementToBoard(board, myTurn, myPed, mySub.card, state.round);
        if (myEv.collapsed) myPenalty += myEv.penalty;
      }

      var guard = 0;
      while ((queue.length || passQueue.length) && guard++ < 60) {
        if (!queue.length) { queue = passQueue.slice().reverse(); passQueue = []; }
        var id = queue.shift();
        var player = getPlayer(id);
        var sub = subs[id];
        if (!sub) continue;
        var act = simulatedPolicy(board, player, sub, !!passed[id]);
        if (act.type === 'pass' && !passed[id]) { passed[id] = true; passQueue.push(id); continue; }
        var ped = sub.chip === 'RAINBOW' ? act.pedestal : sub.chip;
        applyPlacementToBoard(board, id, ped, sub.card, state.round);
      }
      return { myPenalty: myPenalty, pressure: boardPressure(board) };
    }

    function chooseAiAction(id) {
      var player = getPlayer(id);
      var sub = state.submissions[id];
      var opts = sub.chip === 'RAINBOW' ? PEDESTALS : [sub.chip];

      var scored = opts.map(function (ped) {
        var look = simulateRemainder(id, { type: 'place', pedestal: ped });
        var score = placeValue(state.pedestals, player, ped, sub.card)
          - look.myPenalty * 9 * player.personality.caution
          - look.pressure * 0.15;
        return { type: 'place', pedestal: ped, score: score };
      }).sort(function (a, b) { return b.score - a.score; });

      var best = scored[0];
      if (!state.passed[id] && state.queue.length + state.passQueue.length > 1) {
        var look = simulateRemainder(id, { type: 'pass' });
        var passScore = -look.myPenalty * 9 * player.personality.caution
          - look.pressure * 0.15
          + 1.1 * player.personality.pass;
        if (passScore > best.score + 1.0) return { type: 'pass' };
      }
      if (scored.length > 1 && rng() < player.personality.noise * 0.30) {
        return { type: 'place', pedestal: scored[1].pedestal };
      }
      return { type: 'place', pedestal: best.pedestal };
    }

    /* ── 상태 진행 ── */

    function prepareRound() {
      state.phase = 'select';
      state.submissions = {};
      state.aiPicks = {};
      state.queue = [];
      state.passQueue = [];
      state.passed = {};
      state.placedThisRound = {};
      state.roundEvents = [];
      state.roundPenalties = [];
      state.lastPenalizer = null;
      state.orderPlan = [];
      state.awaitingHuman = false;
      state.refillNotice = false;
      state.setNumber = state.round <= SET_LENGTH ? 1 : 2;

      if (state.round === SET_LENGTH + 1) {
        players.forEach(function (p) {
          p.cards = freshCards();
          p.chips = freshChips();
          p.usedCards = [];
          p.usedChips = blankChipUse();
        });
        state.refillNotice = true;
        pushLog('7라운드 종료 — 전원 새 카드 7장과 칩 7개를 지급받았습니다. 받침대의 바위는 그대로 남습니다.');
      }

      // AI 제출은 사람의 선택을 보지 못하도록 라운드 시작 시점에 확정한다.
      players.forEach(function (p) {
        if (p.id === HUMAN_ID) return;
        state.aiPicks[p.id] = chooseAiSubmission(p);
      });

      pushLog('라운드 ' + state.round + ' 시작 — 선 플레이어 ' + nameOf(state.startPlayer));
    }

    function reset() {
      players.forEach(function (p) {
        p.cards = freshCards();
        p.chips = freshChips();
        p.usedCards = [];
        p.usedChips = blankChipUse();
        p.penalty = 0;
        p.lastPenaltyRound = null;
      });
      state = {
        round: 1,
        totalRounds: TOTAL_ROUNDS,
        setNumber: 1,
        phase: 'select',
        startPlayer: players[Math.floor(rng() * PLAYER_COUNT)].id,
        players: players,
        pedestals: { R: [], G: [], B: [] },
        submissions: {},
        aiPicks: {},
        queue: [],
        passQueue: [],
        passed: {},
        placedThisRound: {},
        orderPlan: [],
        roundEvents: [],
        roundPenalties: [],
        lastPenalizer: null,
        log: [],
        roundSummary: null,
        refillNotice: false,
        awaitingHuman: false,
        ranking: null
      };
      prepareRound();
      game.state = state;
    }

    var game = {
      state: null,
      rng: rng,
      getPlayer: getPlayer,
      nameOf: nameOf,

      reset: function () { reset(); return state; },

      human: function () { return getPlayer(HUMAN_ID); },

      /** 사람의 카드·칩 제출. 제출 즉시 손패에서 소모된다. */
      submitHuman: function (card, chip) {
        if (state.phase !== 'select') throw new Error('지금은 제출 단계가 아닙니다.');
        var me = getPlayer(HUMAN_ID);
        if (me.cards.indexOf(card) < 0) throw new Error('손에 없는 카드입니다: ' + card);
        if (!(me.chips[chip] > 0)) throw new Error('남은 칩이 없습니다: ' + chip);
        me.cards = me.cards.filter(function (c) { return c !== card; });
        me.chips[chip] -= 1;
        me.usedCards.push(card);
        me.usedChips[chip] += 1;
        state.submissions[HUMAN_ID] = { card: card, chip: chip };
        reveal();
        return state;
      },

      /** 자동 플레이(테스트·관전용): 사람 자리도 AI로 채운다. */
      submitAuto: function () {
        var me = getPlayer(HUMAN_ID);
        var pick = chooseAiSubmission(me);
        return game.submitHuman(pick.card, pick.chip);
      },

      beginPlacement: function () {
        if (state.phase !== 'reveal') throw new Error('공개 단계가 아닙니다.');
        state.phase = 'place';
        state.queue = state.orderPlan.slice();
        state.passQueue = [];
        state.passed = {};
        state.awaitingHuman = currentPlayerId() === HUMAN_ID;
        pushLog('배치 시작 — 순서대로 바위를 올립니다.');
        return state;
      },

      currentPlayerId: currentPlayerId,

      currentPlayer: function () {
        var id = currentPlayerId();
        return id ? getPlayer(id) : null;
      },

      /** AI 한 명의 배치를 진행한다. (사람 차례면 대기) */
      advance: function () {
        if (state.phase !== 'place') return { type: 'noop' };
        var id = state.queue[0];
        if (!id) { finishRound(); return { type: 'roundEnd' }; }
        if (getPlayer(id).isHuman) { state.awaitingHuman = true; return { type: 'awaitHuman' }; }
        var action = chooseAiAction(id);
        applyAction(id, action);
        return { type: 'action', playerId: id, action: action };
      },

      /** 사람의 배치. */
      humanPlace: function (pedestal) {
        requireHumanTurn();
        var sub = state.submissions[HUMAN_ID];
        if (sub.chip !== 'RAINBOW' && pedestal !== sub.chip) {
          throw new Error('이번 라운드 칩은 ' + CHIP_LABEL[sub.chip] + ' 칩이라 ' + PEDESTAL_LABEL[sub.chip] + ' 받침대에만 놓을 수 있습니다.');
        }
        applyAction(HUMAN_ID, { type: 'place', pedestal: pedestal });
        return state;
      },

      /** 사람의 패스. 라운드당 1회. */
      humanPass: function () {
        requireHumanTurn();
        if (state.passed[HUMAN_ID]) throw new Error('이미 이번 라운드에 패스했습니다.');
        applyAction(HUMAN_ID, { type: 'pass' });
        return state;
      },

      canHumanPass: function () {
        return state.phase === 'place'
          && currentPlayerId() === HUMAN_ID
          && !state.passed[HUMAN_ID];
      },

      /** 라운드 종료 후 다음 라운드로. */
      nextRound: function () {
        if (state.phase === 'gameOver') return state;
        if (state.phase !== 'roundEnd') throw new Error('라운드가 아직 끝나지 않았습니다.');
        state.startPlayer = state.roundSummary.nextStart;
        state.round += 1;
        prepareRound();
        return state;
      },

      /** 테스트·관전용 한 스텝 자동 진행. */
      stepAuto: function () {
        if (state.phase === 'select') { game.submitAuto(); return { type: 'reveal' }; }
        if (state.phase === 'reveal') { game.beginPlacement(); return { type: 'place' }; }
        if (state.phase === 'place') {
          var r = game.advance();
          if (state.phase === 'roundEnd' || state.phase === 'gameOver') return r;
          if (state.awaitingHuman) {
            // 자동 모드에서는 사람 자리도 스스로 결정한다.
            var act = chooseAiAction(HUMAN_ID);
            applyAction(HUMAN_ID, act);
          }
          return r;
        }
        if (state.phase === 'roundEnd') { game.nextRound(); return { type: 'nextRound' }; }
        return { type: 'noop' };
      },

      ranking: function () { return state.ranking || computeRanking(players); },

      constants: {
        PEDESTALS: PEDESTALS,
        CHIP_KEYS: CHIP_KEYS,
        PEDESTAL_LABEL: PEDESTAL_LABEL,
        CHIP_LABEL: CHIP_LABEL,
        COLLAPSE_LIMIT: COLLAPSE_LIMIT,
        TOTAL_ROUNDS: TOTAL_ROUNDS,
        SET_LENGTH: SET_LENGTH,
        PLAYER_COUNT: PLAYER_COUNT,
        HUMAN_ID: HUMAN_ID
      }
    };

    function currentPlayerId() {
      if (state.phase !== 'place') return null;
      return state.queue[0] || null;
    }

    function requireHumanTurn() {
      if (state.phase !== 'place') throw new Error('지금은 배치 단계가 아닙니다.');
      if (state.queue[0] !== HUMAN_ID) throw new Error('아직 내 차례가 아닙니다.');
      state.awaitingHuman = false;
    }

    function reveal() {
      players.forEach(function (p) {
        if (p.id === HUMAN_ID) return;
        var pick = state.aiPicks[p.id];
        state.submissions[p.id] = { card: pick.card, chip: pick.chip };
        p.cards = p.cards.filter(function (c) { return c !== pick.card; });
        p.chips[pick.chip] -= 1;
        p.usedCards.push(pick.card);
        p.usedChips[pick.chip] += 1;
      });
      state.orderPlan = computeOrder(state.submissions, players, state.startPlayer);
      state.queue = state.orderPlan.slice();
      state.phase = 'reveal';
      state.awaitingHuman = false;
      pushLog('제출 공개 — 배치 순서가 정해졌습니다.');
    }

    function applyAction(id, action) {
      var sub = state.submissions[id];
      state.queue.shift();

      if (action.type === 'pass') {
        if (state.passed[id]) throw new Error('이미 패스한 참가자입니다.');
        state.passed[id] = true;
        state.passQueue.push(id);
        addRoundEvent({ type: 'pass', playerId: id });
        pushLog(nameOf(id) + ' 패스 — 패스한 사람은 일반 배치가 끝난 뒤 역순으로 놓입니다.');
      } else {
        var ped = sub.chip === 'RAINBOW' ? action.pedestal : sub.chip;
        var ev = applyPlacementToBoard(state.pedestals, id, ped, sub.card, state.round);
        var player = getPlayer(id);
        state.placedThisRound[id] = true;
        if (ev.collapsed) {
          player.penalty += ev.penalty;
          player.lastPenaltyRound = state.round;
          state.lastPenalizer = id;
          state.roundPenalties.push({ playerId: id, amount: ev.penalty, pedestal: ped, card: sub.card });
          addRoundEvent({ type: 'collapse', playerId: id, pedestal: ped, card: sub.card, penalty: ev.penalty });
          pushLog('💥 붕괴! ' + nameOf(id) + '이(가) ' + PEDESTAL_LABEL[ped] + ' 받침대 합 ' + ev.total + ' — 바위 ' + ev.penalty + '개 벌점');
        } else {
          addRoundEvent({ type: 'place', playerId: id, pedestal: ped, card: sub.card, sum: ev.nextSum });
          pushLog(nameOf(id) + ' → ' + PEDESTAL_LABEL[ped] + '에 ' + sub.card + ' (합 ' + ev.nextSum + ')');
        }
      }

      // 일반 배치가 모두 끝나면 패스한 사람들을 역순으로 배치한다.
      if (state.queue.length === 0 && state.passQueue.length > 0) {
        state.queue = state.passQueue.slice().reverse();
        state.passQueue = [];
        pushLog('패스한 참가자 ' + state.queue.length + '명을 패스 역순으로 배치합니다.');
      }

      if (state.queue.length === 0) {
        finishRound();
        return;
      }
      state.awaitingHuman = currentPlayerId() === HUMAN_ID;
    }

    function finishRound() {
      state.phase = 'roundEnd';
      var nextStart = state.lastPenalizer || state.startPlayer;
      state.roundSummary = {
        round: state.round,
        penalties: state.roundPenalties.slice(),
        nextStart: nextStart,
        startChanged: nextStart !== state.startPlayer,
        setEnded: state.round === SET_LENGTH
      };
      pushLog(state.lastPenalizer
        ? '라운드 ' + state.round + ' 종료 — 벌점을 마지막으로 받은 ' + nameOf(nextStart) + '이(가) 다음 선 플레이어'
        : '라운드 ' + state.round + ' 종료 — 벌점 없음, 선 플레이어 유지');

      if (state.round >= TOTAL_ROUNDS) {
        state.phase = 'gameOver';
        state.ranking = computeRanking(players);
        pushLog('14라운드 종료 — 최종 순위 확정');
      }
    }

    reset();

    return game;
  }

  /* ───────────────────────── 내보내기 ───────────────────────── */

  return {
    createGame: createGame,
    computeOrder: computeOrder,
    orderAfterPasses: orderAfterPasses,
    applyPlacementToBoard: applyPlacementToBoard,
    computeRanking: computeRanking,
    placeValue: placeValue,
    candidateValue: candidateValue,
    sumRocks: sumRocks,
    boardPressure: boardPressure,
    freshCards: freshCards,
    freshChips: freshChips,
    mulberry32: mulberry32,
    PEDESTALS: PEDESTALS,
    PEDESTAL_LABEL: PEDESTAL_LABEL,
    CHIP_KEYS: CHIP_KEYS,
    CHIP_LABEL: CHIP_LABEL,
    AI_PROFILES: AI_PROFILES,
    COLLAPSE_LIMIT: COLLAPSE_LIMIT,
    TOTAL_ROUNDS: TOTAL_ROUNDS,
    SET_LENGTH: SET_LENGTH,
    HUMAN_ID: HUMAN_ID
  };
});
