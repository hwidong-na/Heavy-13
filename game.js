/*!
 * 무거운 13 — 화면 조작
 * engine.js의 규칙 엔진을 그리고 조작한다.
 */
(function () {
  'use strict';

  var H = window.Heavy13;
  if (!H) { document.body.innerHTML = '<p style="padding:24px;color:#fff">engine.js를 불러오지 못했습니다.</p>'; return; }

  var PED_LABEL = H.PEDESTAL_LABEL;
  var CHIP_LABEL = H.CHIP_LABEL;
  var PEDESTALS = H.PEDESTALS;
  var SEAT_COLORS = ['#ffd166', '#7cc4ff', '#ff9d7a', '#8ef0c3', '#c9a7ff', '#ff87b3', '#a5e86f'];

  var game = H.createGame({ humanName: '나' });

  var ui = {
    sel: { card: null, chip: null },
    auto: false,
    timer: null,
    rockKeys: {},
    lastLogCount: 0,
    flash: null,        // { ped, t }
    collapseUntil: 0
  };

  var $ = function (id) { return document.getElementById(id); };
  var els = {
    hudRound: $('hud-round'),
    hudSet: $('hud-set'),
    hudStart: $('hud-start'),
    hudPen: $('hud-pen'),
    phaseBadge: $('phase-badge'),
    phaseText: $('phase-text'),
    setChip: $('set-chip'),
    pedestals: $('pedestals'),
    turnCard: $('turn-card'),
    log: $('log'),
    orderList: $('order-list'),
    orderNote: $('order-note'),
    orderPass: $('order-pass'),
    playerList: $('player-list'),
    countWrap: $('count-wrap'),
    handbar: $('handbar'),
    handSub: $('hand-sub'),
    handCards: $('hand-cards'),
    handChips: $('hand-chips'),
    btnSubmit: $('btn-submit'),
    btnNext: $('btn-next'),
    btnPass: $('btn-pass'),
    autoNext: $('auto-next'),
    rulesModal: $('rules-modal'),
    endModal: $('end-modal')
  };

  /* ───────────────────────── 도구 ───────────────────────── */

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function playerById(id) { return game.getPlayer(id); }

  function seatColor(p) { return SEAT_COLORS[p.seat % SEAT_COLORS.length]; }

  function chipPill(chip, extra) {
    var cls = chip === 'RAINBOW' ? 'chip-pill rainbow' : 'chip-pill';
    var label = chip === 'RAINBOW' ? '레인보우' : CHIP_LABEL[chip] + ' 칩';
    return '<span class="' + cls + '" data-chip="' + chip + '"><i></i>' + label + '</span>' +
      (extra ? '<span class="card-badge">' + extra + '</span>' : '');
  }

  function phaseName(phase) {
    return { select: '제출', reveal: '공개', place: '배치', roundEnd: '결과', gameOver: '종료' }[phase] || phase;
  }

  /* ───────────────────────── 렌더 ───────────────────────── */

  function render() {
    var st = game.state;
    renderHeader(st);
    renderPhase(st);
    renderPedestals(st);
    renderTurn(st);
    renderOrder(st);
    renderPlayers(st);
    renderCounting(st);
    renderHand(st);
    renderControls(st);
    renderLog(st);
  }

  function renderHeader(st) {
    var me = game.human();
    els.hudRound.innerHTML = st.round + '<em>/' + H.TOTAL_ROUNDS + '</em>';
    els.hudSet.innerHTML = (st.round <= H.SET_LENGTH ? '1' : '2') + '<em>/2</em>';
    els.hudStart.textContent = game.nameOf(st.startPlayer);
    els.hudPen.textContent = me.penalty;
  }

  function renderPhase(st) {
    var info = {
      select: ['카드 1장과 칩 1개를 골라 제출하세요. 모두 동시에 냅니다.', ''],
      reveal: ['제출 공개 — 배치 순서를 확인하고 배치를 시작하세요.', 'reveal'],
      place: ['한 명씩 차례로 바위를 올립니다.', 'place'],
      roundEnd: ['라운드 결과 — 벌점과 다음 선 플레이어를 확인하세요.', 'end'],
      gameOver: ['14라운드 종료 — 최종 순위가 확정되었습니다.', 'end']
    }[st.phase] || ['', ''];

    els.phaseBadge.textContent = phaseName(st.phase);
    els.phaseBadge.className = 'phase-badge ' + info[1];
    els.phaseText.textContent = info[0];
    els.setChip.textContent = '세트 ' + (st.round <= H.SET_LENGTH ? 1 : 2) + ' · ' + st.round + 'R';
  }

  function renderPedestals(st) {
    var mineTurn = st.phase === 'place' && st.queue[0] === 'me';
    var myChip = st.submissions['me'] ? st.submissions['me'].chip : null;
    var html = '';

    PEDESTALS.forEach(function (ped) {
      var rocks = st.pedestals[ped];
      var sum = H.sumRocks(rocks);
      var danger = sum >= 10;
      var canPlace = mineTurn && (myChip === 'RAINBOW' || myChip === ped);
      var dim = mineTurn && !canPlace;

      var stack = '';
      rocks.forEach(function (r, i) {
        var key = ped + '-' + r.round + '-' + r.owner + '-' + r.value + '-' + i;
        var owner = playerById(r.owner);
        var fresh = !ui.rockKeys[key];
        ui.rockKeys[key] = true;
        stack += '<div class="rock' + (fresh ? ' enter' : '') + (r.value === 0 ? ' zero' : '') + '"' +
          ' style="--oc:' + (owner ? seatColor(owner) : '#fff') + '"' +
          ' title="' + esc(owner ? owner.name : r.owner) + ' · ' + r.round + 'R">' +
          '<span>' + r.value + '</span><span class="own"></span></div>';
      });

      var flashing = ui.flash && ui.flash.ped === ped && Date.now() < ui.collapseUntil;

      html += '<div class="pedestal' + (danger ? ' danger' : '') + (canPlace ? ' can-place' : '') +
        (dim ? ' dim' : '') + (flashing ? ' collapsing' : '') + '" data-color="' + ped + '" data-ped="' + ped + '"' +
        ' role="' + (canPlace ? 'button' : 'presentation') + '"' +
        (canPlace ? ' tabindex="0" aria-label="' + PED_LABEL[ped] + ' 받침대에 바위를 올린다"' : '') + '>' +
        '<div class="ped-head"><span class="dot"></span><span class="ped-name">' + PED_LABEL[ped] + '</span>' +
        '<span class="ped-meta">바위 <b>' + rocks.length + '</b> · 합 <b>' + sum + '</b></span></div>' +
        '<div class="ped-stack' + (rocks.length ? '' : ' empty') + '">' + stack + '</div>' +
        '<div class="ped-foot">' +
        '<div class="meter"><i style="width:' + Math.min(100, (sum / H.COLLAPSE_LIMIT) * 100) + '%"></i></div>' +
        '<span class="ped-limit">/ ' + H.COLLAPSE_LIMIT + '</span>' +
        '</div></div>';
    });

    els.pedestals.innerHTML = html;
  }

  function renderTurn(st) {
    var cls = 'turn-card';
    var inner = '';

    if (st.phase === 'select') {
      inner = '<span class="tag">동시 제출</span><span class="who">카드를 고르는 중</span>' +
        '<span class="what">7명이 같은 순간에 카드 1장과 칩 1개를 냅니다.</span>';
    } else if (st.phase === 'reveal') {
      var first = st.orderPlan[0];
      var fp = first ? playerById(first) : null;
      var sub = first ? st.submissions[first] : null;
      inner = '<span class="tag">공개</span><span class="who">' + (fp ? esc(fp.name) : '-') + '</span>' +
        '<span class="what">' + (sub ? (sub.chip === 'RAINBOW' ? '레인보우 칩' : CHIP_LABEL[sub.chip] + ' 칩') + ' · 카드 ' + sub.card : '') +
        ' — 이 순서로 배치합니다.</span>';
    } else if (st.phase === 'place') {
      var curId = st.queue[0];
      var cur = playerById(curId);
      var curSub = st.submissions[curId];
      if (curId === 'me') {
        cls += ' mine';
        var chipTxt = curSub ? (curSub.chip === 'RAINBOW' ? '레인보우 칩' : CHIP_LABEL[curSub.chip] + ' 칩') : '';
        var where = curSub && curSub.chip !== 'RAINBOW' ? PED_LABEL[curSub.chip] + ' 받침대에 ' + curSub.card + '를 올립니다.' : '받침대를 골라 카드 ' + (curSub ? curSub.card : '') + '를 올립니다.';
        inner = '<span class="tag">내 차례</span><span class="who">' + where + '</span>' +
          '<span class="what">' + chipTxt + ' · 패스하면 이번 라운드 맨 마지막에 놓습니다.</span>';
      } else {
        inner = '<span class="tag">진행</span><span class="who">' + esc(cur ? cur.name : '-') + '</span>' +
          '<span class="what">' + (curSub ? (curSub.chip === 'RAINBOW' ? '레인보우 칩 — 받침대 선택 중' : CHIP_LABEL[curSub.chip] + ' 칩 · 카드 ' + curSub.card) : '차례를 준비하는 중') + '</span>';
      }
    } else if (st.phase === 'roundEnd') {
      var s = st.roundSummary;
      var penTxt = s.penalties.length
        ? s.penalties.map(function (p) { return esc(game.nameOf(p.playerId)) + ' −' + p.amount; }).join(', ')
        : '벌점 없음';
      inner = '<span class="tag">' + st.round + 'R 결과</span><span class="who">' + penTxt + '</span>' +
        '<span class="what">다음 선 플레이어: ' + esc(game.nameOf(s.nextStart)) + (s.startChanged ? ' (변경)' : ' (유지)') + '</span>';
    } else {
      var rows = st.ranking || [];
      var mine = rows.filter(function (r) { return r.playerId === 'me'; })[0];
      inner = '<span class="tag">종료</span><span class="who">' + (mine ? '내 순위 ' + mine.rank + '위 · 벌점 ' + mine.penalty : '') + '</span>' +
        '<span class="what">최종 순위를 확인하세요.</span>';
    }

    els.turnCard.className = cls;
    els.turnCard.innerHTML = inner;
  }

  function renderOrder(st) {
    if (!st.orderPlan || !st.orderPlan.length) {
      els.orderList.innerHTML = '<li class="order-row" style="grid-template-columns:1fr"><span class="nm" style="color:var(--muted-2);font-weight:600">아직 공개 전입니다. 모두 제출하면 순서가 정해집니다.</span></li>';
      els.orderNote.textContent = '';
      if (els.orderPass) els.orderPass.hidden = true;
      return;
    }
    var curId = st.queue && st.queue[0];
    var placeSeq = 0;
    var html = st.orderPlan.map(function (id) {
      var p = playerById(id);
      var sub = st.submissions[id];
      var done = st.placedThisRound[id];
      var passed = st.passed[id];
      var now = st.phase === 'place' && id === curId;
      placeSeq += 1;

      var stateTxt = done ? '배치' : now ? '지금' : passed ? '패스 대기' : '대기';
      var cls = 'order-row' + (done ? ' done' : '') + (now ? ' now' : '') + (passed && !done ? ' pass' : '');

      return '<li class="' + cls + '">' +
        '<span class="idx">' + placeSeq + '</span>' +
        '<span class="nm">' + (id === 'me' ? '★ ' : '') + esc(p ? p.name : id) + '</span>' +
        (sub ? chipPill(sub.chip, sub.card) : '') +
        '<span class="state">' + stateTxt + '</span>' +
        '</li>';
    }).join('');

    els.orderNote.textContent = st.phase === 'place'
      ? '남은 ' + st.queue.length + '명' + (st.passQueue.length ? ' (+패스 ' + st.passQueue.length + ')' : '')
      : '';
    els.orderList.innerHTML = html;
    els.orderList.scrollTop = 0;

    if (st.passQueue && st.passQueue.length) {
      var later = st.passQueue.slice().reverse().map(function (id) {
        var p2 = playerById(id);
        return esc(p2 ? p2.name : id);
      }).join(' → ');
      els.orderPass.textContent = '패스한 사람은 맨 뒤에 이 순서로: ' + later;
      els.orderPass.hidden = false;
    } else {
      els.orderPass.hidden = true;
    }
  }

  function renderPlayers(st) {
    var curId = st.phase === 'place' ? st.queue[0] : null;
    var html = st.players.map(function (p) {
      var isMe = p.id === 'me';
      var isStart = p.id === st.startPlayer;
      var isNow = p.id === curId;
      var chips = ['R', 'G', 'B', 'RAINBOW'].map(function (k) {
        var c = k === 'RAINBOW' ? 'conic-gradient(#ff5d73,#ffd166,#3ddc97,#5aa9ff,#ff5d73)' : ({ R: 'var(--r)', G: 'var(--g)', B: 'var(--b)' })[k];
        return '<span title="' + CHIP_LABEL[k] + ' 칩"><i style="background:' + c + '"></i>' + p.chips[k] + '</span>';
      }).join('');

      return '<li class="player-row' + (isNow ? ' now' : '') + (isMe ? ' me-row' : '') + '">' +
        '<span class="seat">' + (p.seat + 1) + '</span>' +
        '<span class="nm">' + (isStart ? '<span class="star" title="선 플레이어">★</span>' : '') + esc(p.name) +
        (isMe ? '<span class="me-badge">나</span>' : '') +
        (st.passed[p.id] && st.phase === 'place' ? '<span class="state" style="font-size:9px;color:#ffb3a3">패스</span>' : '') +
        '</span>' +
        '<span class="cards-left" title="남은 카드">패 ' + p.cards.length + '</span>' +
        '<span class="chips-left">' + chips + '</span>' +
        '<span class="pen-badge' + (p.penalty > 0 ? ' hot' : '') + '" title="벌점">' + p.penalty + '</span>' +
        '</li>';
    }).join('');
    els.playerList.innerHTML = html;
  }

  function renderCounting(st) {
    var head = '<table class="count-table"><thead><tr><th>참가자</th><th>0~6 카드</th><th>남은 칩</th></tr></thead><tbody>';
    var body = st.players.map(function (p) {
      var pips = '';
      for (var v = 0; v <= 6; v++) {
        var used = p.usedCards.indexOf(v) >= 0;
        pips += '<span class="' + (used ? 'used' : '') + '">' + v + '</span>';
      }
      var chips = ['R', 'G', 'B', 'RAINBOW'].map(function (k) {
        var c = k === 'RAINBOW' ? 'conic-gradient(#ff5d73,#ffd166,#3ddc97,#5aa9ff,#ff5d73)' : ({ R: 'var(--r)', G: 'var(--g)', B: 'var(--b)' })[k];
        return '<b title="' + CHIP_LABEL[k] + ' 칩"><i style="background:' + c + '"></i>' + p.chips[k] + '</b>';
      }).join('');
      return '<tr><td class="nm">' + (p.id === 'me' ? '★ ' : '') + esc(p.name) + '</td>' +
        '<td><div class="pips">' + pips + '</div></td>' +
        '<td><div class="mini-chips">' + chips + '</div></td></tr>';
    }).join('');
    els.countWrap.innerHTML = head + body + '</tbody></table>';
  }

  function renderHand(st) {
    var me = game.human();
    var selecting = st.phase === 'select';

    if (!selecting) {
      var sub = st.submissions['me'];
      els.handbar.classList.add('locked');
      els.handCards.innerHTML = '';
      els.handChips.innerHTML = '';
      els.btnSubmit.hidden = true;
      els.handChips.style.borderLeft = '0';
      els.handChips.style.paddingLeft = '0';
      els.handSub.textContent = '이번 라운드 제출 완료';
      if (sub) {
        els.handCards.innerHTML = '<span class="submitted">카드 <b>' + sub.card + '</b> · ' + chipPill(sub.chip) + '</span>';
      }
      return;
    }

    els.handbar.classList.remove('locked');
    els.btnSubmit.hidden = false;
    els.handCards.innerHTML = '';
    els.handChips.innerHTML = '';
    els.handChips.style.borderLeft = '';
    els.handChips.style.paddingLeft = '';

    for (var v = 0; v <= 6; v++) {
      var has = me.cards.indexOf(v) >= 0;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'card-btn' + (ui.sel.card === v ? ' sel' : '');
      btn.textContent = v;
      btn.disabled = !has;
      btn.setAttribute('aria-pressed', ui.sel.card === v ? 'true' : 'false');
      btn.dataset.card = String(v);
      els.handCards.appendChild(btn);
    }

    ['R', 'G', 'B', 'RAINBOW'].forEach(function (k) {
      var cnt = me.chips[k];
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip-btn' + (ui.sel.chip === k ? ' sel' : '');
      b.disabled = cnt <= 0;
      b.dataset.chip = k;
      b.setAttribute('aria-pressed', ui.sel.chip === k ? 'true' : 'false');
      b.innerHTML = '<i></i><span class="cnt">' + (k === 'RAINBOW' ? '레인보우' : CHIP_LABEL[k]) + ' ×' + cnt + '</span>';
      els.handChips.appendChild(b);
    });

    var ready = ui.sel.card !== null && ui.sel.chip && me.chips[ui.sel.chip] > 0;
    els.btnSubmit.disabled = !ready;
    els.handSub.textContent = ready
      ? '카드 ' + ui.sel.card + ' + ' + (ui.sel.chip === 'RAINBOW' ? '레인보우' : CHIP_LABEL[ui.sel.chip]) + ' 칩 — 제출하세요'
      : '카드와 칩을 하나씩 고르세요';
  }

  function renderControls(st) {
    var next = els.btnNext;
    var cur = st.queue && st.queue[0];

    if (st.phase === 'select') {
      next.hidden = true;
      els.btnPass.hidden = true;
      els.autoNext.disabled = true;
    } else if (st.phase === 'reveal') {
      next.hidden = false;
      next.disabled = false;
      next.textContent = '배치 시작';
      els.btnPass.hidden = true;
      els.autoNext.disabled = false;
    } else if (st.phase === 'place') {
      els.btnPass.hidden = !game.canHumanPass();
      if (cur === 'me') {
        next.hidden = true;
      } else {
        next.hidden = false;
        next.disabled = false;
        next.textContent = '다음 · ' + game.nameOf(cur);
      }
      els.autoNext.disabled = false;
    } else if (st.phase === 'roundEnd') {
      next.hidden = false;
      next.disabled = false;
      next.textContent = st.round >= H.TOTAL_ROUNDS ? '최종 순위' : '다음 라운드 (' + (st.round + 1) + 'R)';
      els.btnPass.hidden = true;
      els.autoNext.disabled = true;
    } else {
      next.hidden = false;
      next.textContent = '최종 순위 보기';
      els.btnPass.hidden = true;
      els.autoNext.disabled = true;
    }
  }

  function renderLog(st) {
    var lines = st.log.slice(-9);
    els.log.innerHTML = lines.map(function (l, i) {
      var isLast = i === lines.length - 1;
      var hot = l.text.indexOf('붕괴') >= 0;
      return '<div class="line' + (isLast ? ' new' : '') + (hot ? ' hot' : '') + '">' +
        '<span class="r">' + l.round + 'R</span><span>' + esc(l.text) + '</span></div>';
    }).join('');
    els.log.scrollTop = els.log.scrollHeight;
  }

  /* ───────────────────────── 동작 ───────────────────────── */

  function refresh() {
    var st = game.state;
    if (st.roundEvents.length) {
      var last = st.roundEvents[st.roundEvents.length - 1];
      if (last.type === 'collapse' && last.pedestal) {
        ui.flash = { ped: last.pedestal };
        ui.collapseUntil = Date.now() + 600;
      }
    }
    render();
    if (st.phase === 'gameOver' && els.endModal.hidden) openEnd();
  }

  function clearTimer() {
    if (ui.timer) { clearTimeout(ui.timer); ui.timer = null; }
  }

  function tick() {
    clearTimer();
    if (!ui.auto) return;
    var st = game.state;
    if (st.phase === 'reveal') {
      ui.timer = setTimeout(function () { game.beginPlacement(); refresh(); tick(); }, 700);
      return;
    }
    if (st.phase !== 'place') return;
    var cur = st.queue[0];
    if (!cur || cur === 'me') return;
    ui.timer = setTimeout(function () {
      game.advance();
      refresh();
      tick();
    }, 620);
  }

  function afterHumanAction() {
    refresh();
    tick();
  }

  els.handCards.addEventListener('click', function (e) {
    var b = e.target.closest('.card-btn');
    if (!b || b.disabled) return;
    var v = Number(b.dataset.card);
    ui.sel.card = ui.sel.card === v ? null : v;
    render();
  });

  els.handChips.addEventListener('click', function (e) {
    var b = e.target.closest('.chip-btn');
    if (!b || b.disabled) return;
    var c = b.dataset.chip;
    ui.sel.chip = ui.sel.chip === c ? null : c;
    render();
  });

  els.btnSubmit.addEventListener('click', function () {
    if (ui.sel.card === null || !ui.sel.chip) return;
    try {
      game.submitHuman(ui.sel.card, ui.sel.chip);
      ui.sel = { card: null, chip: null };
      refresh();
      tick();
    } catch (err) {
      toast(err.message);
    }
  });

  els.pedestals.addEventListener('click', function (e) {
    var ped = e.target.closest('.pedestal');
    if (!ped || !ped.classList.contains('can-place')) return;
    placeHuman(ped.dataset.ped);
  });

  els.pedestals.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var ped = e.target.closest('.pedestal');
    if (!ped || !ped.classList.contains('can-place')) return;
    e.preventDefault();
    placeHuman(ped.dataset.ped);
  });

  function placeHuman(ped) {
    try {
      game.humanPlace(ped);
      afterHumanAction();
    } catch (err) {
      toast(err.message);
    }
  }

  els.btnPass.addEventListener('click', function () {
    try {
      game.humanPass();
      afterHumanAction();
    } catch (err) {
      toast(err.message);
    }
  });

  els.btnNext.addEventListener('click', function () {
    var st = game.state;
    if (st.phase === 'reveal') {
      game.beginPlacement();
      refresh();
      tick();
    } else if (st.phase === 'place') {
      if (st.queue[0] === 'me') return;
      game.advance();
      refresh();
      tick();
    } else if (st.phase === 'roundEnd') {
      game.nextRound();
      refresh();
      tick();
    } else if (st.phase === 'gameOver') {
      openEnd();
    }
  });

  els.autoNext.addEventListener('change', function () {
    ui.auto = els.autoNext.checked;
    if (ui.auto) tick(); else clearTimer();
  });

  $('btn-rules').addEventListener('click', function () { els.rulesModal.hidden = false; });
  $('btn-restart').addEventListener('click', function () {
    if (!confirm('새 게임을 시작할까요? 지금 판은 사라집니다.')) return;
    restart();
  });
  $('btn-again').addEventListener('click', function () { restart(); });

  document.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { $(b.dataset.close).hidden = true; });
  });

  [els.rulesModal, els.endModal].forEach(function (m) {
    m.addEventListener('click', function (e) { if (e.target === m) m.hidden = true; });
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { els.rulesModal.hidden = true; }
  });

  function restart() {
    clearTimer();
    ui.sel = { card: null, chip: null };
    ui.rockKeys = {};
    ui.flash = null;
    els.autoNext.checked = false;
    ui.auto = false;
    game.reset();
    els.endModal.hidden = true;
    refresh();
  }

  function openEnd() {
    var rows = game.state.ranking || [];
    var me = rows.filter(function (r) { return r.playerId === 'me'; })[0];
    var hero = '';
    if (me) {
      var verdict = me.win ? '🏆 우승했습니다' : me.eliminated ? '탈락했습니다' : me.rank + '위로 살아남았습니다';
      hero = '<div class="verdict">' + verdict + '</div>' +
        '<div class="sub">벌점 ' + me.penalty + '점' +
        (me.lastPenaltyRound ? ' · 마지막 벌점 ' + me.lastPenaltyRound + 'R' : ' · 벌점 없음') + '</div>';
    }
    $('end-hero').innerHTML = hero;

    var html = '<thead><tr><th>순위</th><th>참가자</th><th>벌점</th><th>마지막 벌점</th><th>결과</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var cls = (r.playerId === 'me' ? 'me-row ' : '') + (r.win ? 'win-row' : '');
      html += '<tr class="' + cls + '">' +
        '<td class="rank">' + r.rank + '위</td>' +
        '<td>' + (r.playerId === 'me' ? '★ ' : '') + esc(r.name) + '</td>' +
        '<td class="pen">' + r.penalty + '</td>' +
        '<td>' + (r.lastPenaltyRound ? r.lastPenaltyRound + 'R' : '—') + '</td>' +
        '<td>' + (r.win ? '<span class="tag-w">우승</span>' : r.eliminated ? '<span class="tag-e">탈락</span>' : '생존') + '</td>' +
        '</tr>';
    });
    $('end-table').innerHTML = html + '</tbody>';
    els.endModal.hidden = false;
  }

  var toastEl = null;
  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.style.cssText = 'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:200;' +
        'background:#2a1a1a;border:1px solid #a94a3a;color:#ffd7cf;padding:10px 16px;border-radius:10px;' +
        'font-size:13px;font-weight:700;box-shadow:0 10px 30px rgba(0,0,0,.5);max-width:90vw;';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.style.opacity = '1';
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(function () { toastEl.style.opacity = '0'; toastEl.style.transition = 'opacity .3s'; }, 2200);
  }

  /* ───────────────────────── 시작 ───────────────────────── */

  refresh();

  window.__heavy13 = { game: game, render: render };
})();
