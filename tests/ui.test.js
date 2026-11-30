/* 무거운 13 — DOM 통합 테스트 (jsdom)
 * index.html을 실제 브라우저처럼 불러와 버튼을 눌러 14라운드를 끝까지 진행한다.
 */
'use strict';

const { JSDOM, VirtualConsole } = require('jsdom');
const path = require('path');

const ROOT = '/workspace/heavy-13';
const errors = [];

const vc = new VirtualConsole();
vc.on('jsdomError', (e) => errors.push('jsdomError: ' + (e && e.message)));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
vc.on('warn', (...a) => { /* CSS 파싱 경고는 무시 */ });

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function assert(cond, msg) { if (!cond) { console.log('  ❌ ' + msg); process.exitCode = 1; } else { console.log('  ✅ ' + msg); } }

(async () => {
  const dom = await JSDOM.fromFile(path.join(ROOT, 'index.html'), {
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    virtualConsole: vc
  });

  const { window } = dom;
  await new Promise((resolve) => {
    if (window.document.readyState === 'complete') return resolve();
    window.addEventListener('load', resolve);
  });
  const doc = window.document;
  const $ = (id) => doc.getElementById(id);

  console.log('\n▶ 초기 화면');
  assert(!!window.__heavy13, 'game.js가 로드되고 엔진이 초기화되었다');
  assert(errors.length === 0, '초기 로드 콘솔 에러 없음' + (errors.length ? ' → ' + errors.join(' | ') : ''));
  assert(doc.querySelectorAll('.pedestal').length === 3, '받침대 3개가 그려진다');
  assert(doc.querySelectorAll('.card-btn').length === 7, '손패 카드 0~6 일곱 장이 그려진다');
  assert(doc.querySelectorAll('.chip-btn').length === 4, '칩 버튼 4종이 그려진다');
  assert($('btn-submit').disabled === true, '선택 전에는 제출 버튼이 잠겨 있다');
  assert(doc.querySelectorAll('#player-table tbody tr').length === 7, '참가자 7명이 표에 보인다');
  assert(/1\s*\/\s*14/.test($('hud-round').textContent.replace(/\s+/g, '')), 'HUD 라운드 1/14');
  assert(doc.querySelectorAll('#player-table thead th').length === 4, '카운팅 표 머리글 4칸');

  const game = window.__heavy13.game;

  console.log('\n▶ 제출 단계');
  const cardBtn = [...doc.querySelectorAll('.card-btn')].find((b) => !b.disabled);
  cardBtn.click();
  const chipBtn = [...doc.querySelectorAll('.chip-btn')].find((b) => !b.disabled);
  chipBtn.click();
  assert($('btn-submit').disabled === false, '카드+칩을 고르면 제출할 수 있다');
  $('btn-submit').click();
  await sleep(30);
  assert(game.state.phase === 'reveal', '제출 후 공개 단계로 넘어간다');
  assert(doc.querySelectorAll('#order-list .order-row').length === 7, '순서표에 7명이 나온다');
  const orderChips = [...doc.querySelectorAll('#order-list .order-row')].map(
    (r) => r.querySelector('.chip-pill').dataset.chip
  );
  const firstNonRainbow = orderChips.findIndex((c) => c !== 'RAINBOW');
  const lastRainbow = orderChips.lastIndexOf('RAINBOW');
  assert(firstNonRainbow === -1 || lastRainbow < firstNonRainbow, '레인보우 칩을 낸 사람들이 모두 먼저 배치된다');
  assert(orderChips.length === 7, '순서표에 칩이 7개 표시된다');
  assert(/공개/.test($('phase-badge').textContent), '단계 배지가 공개로 바뀐다');

  console.log('\n▶ 배치 단계');
  $('btn-next').click();
  await sleep(20);
  assert(game.state.phase === 'place', '배치 시작 후 place 단계');

  let guard = 0;
  let humanPlacements = 0;
  let passes = 0;
  while (game.state.phase === 'place' && guard++ < 60) {
    if (game.state.queue[0] === 'me') {
      const passBtn = $('btn-pass');
      // 가끔 패스해서 패스 경로도 확인한다
      if (!passBtn.hidden && passes === 0 && Math.random() < 0.25) {
        passBtn.click();
        passes++;
      } else if (!passBtn.hidden && game.state.passed['me']) {
        const ped = doc.querySelector('.pedestal.can-place');
        assert(!!ped, '패스한 뒤 자기 차례에는 놓을 받침대가 표시된다');
        ped.click();
        humanPlacements++;
      } else if (!passBtn.hidden && Math.random() < 0.2) {
        passBtn.click();
        passes++;
      } else {
        const ped = doc.querySelector('.pedestal.can-place');
        assert(!!ped, '내 차례에는 놓을 수 있는 받침대가 강조된다');
        if (!ped) break;
        ped.click();
        humanPlacements++;
      }
    } else {
      const nb = $('btn-next');
      if (nb.hidden) break;
      nb.click();
    }
    await sleep(5);
  }
  assert(game.state.phase === 'roundEnd', '라운드가 끝나 roundEnd로 간다 (에러 없이)');
  const rockCount = doc.querySelectorAll('.pedestal .rock').length;
  const roundPenalty = game.state.roundSummary.penalties.reduce((a, p) => a + p.amount, 0);
  assert(rockCount + roundPenalty === 7, '받침대 바위 ' + rockCount + ' + 수거된 벌점 ' + roundPenalty + ' = 7');
  ['R', 'G', 'B'].forEach((k) => {
    const sum = game.state.pedestals[k].reduce((a, r) => a + r.value, 0);
    assert(sum <= 12, k + ' 받침대 합 ' + sum + ' (13 미만)');
  });
  assert(doc.querySelectorAll('#log .line').length > 0, '로그가 표시된다');
  assert(errors.length === 0, '배치 중 콘솔 에러 없음' + (errors.length ? ' → ' + errors.join(' | ') : ''));

  console.log('\n▶ 14라운드 끝까지 진행');
  guard = 0;
  while (game.state.phase !== 'gameOver' && guard++ < 6000) {
    const st = game.state;
    if (st.phase === 'roundEnd') {
      $('btn-next').click();
      await sleep(2);
      continue;
    }
    if (st.phase === 'select') {
      const c = [...doc.querySelectorAll('.card-btn')].find((b) => !b.disabled);
      if (!c) break;
      c.click();
      // 선택할 때마다 손패가 다시 그려지므로 버튼을 매번 새로 찾는다.
      const ch = [...doc.querySelectorAll('.chip-btn')].find((b) => !b.disabled);
      if (!ch) break;
      ch.click();
      $('btn-submit').click();
      await sleep(2);
      continue;
    }
    if (st.phase === 'reveal') {
      $('btn-next').click();
      await sleep(2);
      continue;
    }
    if (st.phase === 'place') {
      if (st.queue[0] === 'me') {
        const ped = doc.querySelector('.pedestal.can-place');
        if (!ped) break;
        ped.click();
      } else {
        $('btn-next').click();
      }
      await sleep(2);
      continue;
    }
    break;
  }

  assert(game.state.phase === 'gameOver', '14라운드가 끝나 gameOver가 된다');
  assert(game.state.round === 14, '라운드 14 도달');
  assert($('end-modal').hidden === false, '최종 순위 모달이 자동으로 열린다');
  assert(doc.querySelectorAll('#end-table tbody tr').length === 7, '결과 표에 7명');
  assert(/우승|탈락|생존/.test($('end-table').textContent), '결과 표에 우승/탈락 표시');
  assert(errors.length === 0, '전체 게임 콘솔 에러 없음' + (errors.length ? ' → ' + errors.join(' | ') : ''));

  console.log('\n▶ 결과 화면 · HUD');
  assert(/14/.test($('hud-round').textContent), 'HUD 라운드 14');
  console.log('\nDOM 오류 수: ' + errors.length);
  if (errors.length) console.log(errors.join('\n'));

  window.close();
  setTimeout(() => process.exit(process.exitCode || 0), 100);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
