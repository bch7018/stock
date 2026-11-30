// =============================================================================
// js/lottery.js — 긁는 복권 (5,000원)
//  당첨 테이블 (10만 구간 정수 가중치, 확률은 UI 미표기)
//   1등 1,000,000원 :     50/100000 (0.05%) → 기여   500원
//   2등   100,000원 :    400/100000 (0.40%) → 기여   400원
//   3등    50,000원 :  1,000/100000 (1.00%) → 기여   500원
//   4등    20,000원 :  2,500/100000 (2.50%) → 기여   500원
//   5등     5,000원 : 12,000/100000 (12.0%) → 기여   600원
//   6등     2,000원 : 25,000/100000 (25.0%) → 기여   500원
//   꽝               : 59,050/100000         → 0원
//   기댓값 = 500+400+500+500+600+500 = 정확히 3,000원 (환급률 60%)
// =============================================================================
const PRICE = 5000;
const TOTAL = 100000;
const PRIZES = [
  { tier: 1, amount: 1000000, w: 50 },
  { tier: 2, amount: 100000,  w: 400 },
  { tier: 3, amount: 50000,   w: 1000 },
  { tier: 4, amount: 20000,   w: 2500 },
  { tier: 5, amount: 5000,    w: 12000 },
  { tier: 6, amount: 2000,    w: 25000 }
];
const ALL_VALUES = PRIZES.map(p => p.amount);
{ // 개발 검증: 기댓값 3,000원
  const ev = PRIZES.reduce((s, p) => s + p.amount * p.w / TOTAL, 0);
  console.assert(Math.abs(ev - 3000) < 1e-9, '복권 기댓값이 3,000원이 아닙니다:', ev);
}

const REVEAL_RATIO = 0.55, BOARD = 300;
const short = (v) => v >= 10000 ? `${v / 10000}만` : `${v / 1000}천`;
const won = (n) => `${Math.round(n).toLocaleString()}원`;
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

let ctx = { spendMoney: () => false, gainMoney() {}, notify() {}, playSound() {}, saveGame() {} };
let stats = { bought: 0, spent: 0, won: 0, best: 0, tiers: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 } };
let ticket = null;            // { board, amount, tier, settled }
let pending = null;           // 저장용: 미정산 복권
let dock, ov, canvas, g, grid, msgEl, statEl, buyBtn, revealBtn, down = false, last = null, lastCheck = 0, audio = null;

const CSS = `
.lt-dock { position: fixed; right: 20px; bottom: 112px; z-index: 90; display: none; background: linear-gradient(135deg, #f59e0b, #b45309); color: #fffbeb; border: 2px solid #fde68a; border-radius: 12px; padding: 9px 16px; font-size: 13px; font-weight: 900; cursor: pointer; box-shadow: 0 10px 25px rgba(0,0,0,0.6); }
.lt-dock.show { display: block; } .lt-dock:hover { transform: translateY(-3px); }
.lt-overlay { position: fixed; inset: 0; background: rgba(9,12,18,0.8); z-index: 120; display: none; align-items: center; justify-content: center; }
.lt-overlay.open { display: flex; }
.lt-card { width: 380px; max-width: 94vw; background: #181c26; border: 2px solid #272d3d; border-radius: 16px; padding: 16px; display: flex; flex-direction: column; gap: 10px; align-items: center; box-shadow: 0 30px 80px rgba(0,0,0,0.8); }
.lt-head { width: 100%; display: flex; justify-content: space-between; align-items: center; font-weight: 900; font-size: 16px; }
.lt-head button { background: #232938; color: #e2e8f0; border: 1px solid #323a4e; border-radius: 6px; padding: 4px 10px; cursor: pointer; font-weight: 800; }
.lt-ticket { padding: 14px; border-radius: 14px; background: linear-gradient(135deg, #fde68a, #f59e0b); box-shadow: 0 10px 30px rgba(0,0,0,0.6); }
.lt-ticket-title { text-align: center; font-weight: 900; color: #7c2d12; font-size: 13px; margin-bottom: 8px; letter-spacing: 1px; }
.lt-board { position: relative; width: ${BOARD}px; height: ${BOARD}px; border-radius: 10px; overflow: hidden; background: #fff7e6; touch-action: none; }
.lt-grid { position: absolute; inset: 0; display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: repeat(3, 1fr); gap: 4px; padding: 4px; }
.lt-cell { display: flex; align-items: center; justify-content: center; font-size: 26px; font-weight: 900; color: #7c2d12; background: #fffbeb; border: 2px solid #fcd34d; border-radius: 8px; }
.lt-cell.win { background: #fde047; border-color: #dc2626; color: #991b1b; animation: ltPulse 0.6s ease-in-out infinite alternate; }
@keyframes ltPulse { to { transform: scale(1.08); } }
.lt-board canvas { position: absolute; inset: 0; width: 100%; height: 100%; cursor: crosshair; }
.lt-rule { font-size: 11px; color: #8492a6; text-align: center; }
.lt-msg { min-height: 22px; font-size: 14px; font-weight: 900; color: #fde047; text-align: center; }
.lt-btns { display: flex; gap: 8px; width: 100%; }
.lt-btns button { flex: 1; border: none; border-radius: 8px; padding: 10px; font-weight: 900; font-size: 13px; cursor: pointer; }
.lt-buy { background: #f59e0b; color: #1a1205; } .lt-reveal { background: #232938; color: #e2e8f0; }
.lt-btns button:disabled { opacity: 0.4; cursor: default; }
.lt-stats { font-size: 11px; color: #8492a6; text-align: center; line-height: 1.5; }
`;

function draw() {                                                       // 당첨 추첨
  let r = Math.floor(Math.random() * TOTAL);
  for (const p of PRIZES) { if (r < p.w) return p; r -= p.w; }
  return null;                                                          // 꽝
}
function buildBoard(prize) {                                            // 3×3: 같은 금액 3개 = 해당 금액 당첨
  const cells = prize ? [prize.amount, prize.amount, prize.amount] : [];
  const pool = shuffle(ALL_VALUES.filter(v => !prize || v !== prize.amount).flatMap(v => [v, v]));   // 각 금액 최대 2회 → 의도치 않은 3개 일치 방지
  while (cells.length < 9) cells.push(pool.pop());
  return shuffle(cells);
}

export function initLottery(c) {
  ctx = { ...ctx, ...c };
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  dock = document.createElement('button'); dock.className = 'lt-dock'; dock.textContent = '🎟️ 긁는 복권'; document.body.appendChild(dock);
  ov = document.createElement('div'); ov.className = 'lt-overlay';
  ov.innerHTML = `
    <div class="lt-card">
      <div class="lt-head"><span>🎟️ 행운의 긁는 복권</span><button id="ltClose">닫기 ✕</button></div>
      <div class="lt-ticket">
        <div class="lt-ticket-title">★ LUCKY SCRATCH · 1등 1,000,000원 ★</div>
        <div class="lt-board" id="ltBoard"><div class="lt-grid" id="ltGrid"></div><canvas id="ltCanvas"></canvas></div>
      </div>
      <div class="lt-rule">은박을 긁어 같은 금액 3개를 찾으세요!</div>
      <div class="lt-msg" id="ltMsg">복권을 구매하세요</div>
      <div class="lt-btns"><button class="lt-buy" id="ltBuy">🎟️ 한 장 구매 (5,000원)</button><button class="lt-reveal" id="ltReveal" disabled>한번에 긁기</button></div>
      <div class="lt-stats" id="ltStats"></div>
    </div>`;
  document.body.appendChild(ov);
  canvas = ov.querySelector('#ltCanvas'); grid = ov.querySelector('#ltGrid'); msgEl = ov.querySelector('#ltMsg');
  statEl = ov.querySelector('#ltStats'); buyBtn = ov.querySelector('#ltBuy'); revealBtn = ov.querySelector('#ltReveal');
  g = canvas.getContext('2d');

  dock.addEventListener('click', () => { ov.classList.add('open'); refreshStats(); });
  ov.querySelector('#ltClose').addEventListener('click', close);
  ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
  buyBtn.addEventListener('click', buy);
  revealBtn.addEventListener('click', revealAll);

  canvas.addEventListener('pointerdown', (e) => { if (!ticket || ticket.settled) return; e.preventDefault(); canvas.setPointerCapture(e.pointerId); down = true; last = pos(e); scratch(last, last); });
  canvas.addEventListener('pointermove', (e) => {
    if (!down) return;
    const p = pos(e); scratch(last, p); last = p;
    const now = performance.now(); if (now - lastCheck > 250) { lastCheck = now; checkProgress(); }
  });
  const up = () => { if (!down) return; down = false; checkProgress(); };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  refreshStats();
}

export function onTab(tab) { if (dock) dock.classList.toggle('show', ['mart', 'cashier', 'fin', 'realestate'].includes(tab)); }

function close() { if (ticket && !ticket.settled) revealAll(); ov.classList.remove('open'); }

function buy() {
  if (ticket && !ticket.settled) revealAll();                            // 안 긁은 복권은 먼저 정산
  if (!ctx.spendMoney(PRICE, '🎟️ 복권')) { msgEl.textContent = '예수금이 부족합니다.'; return; }
  stats.bought++; stats.spent += PRICE;
  const prize = draw();
  ticket = { board: buildBoard(prize), amount: prize ? prize.amount : 0, tier: prize ? prize.tier : 0, settled: false };
  pending = { board: ticket.board, amount: ticket.amount, tier: ticket.tier };
  ctx.playSound('place');
  ctx.saveGame();                                                        // 새로고침으로 결과 리롤 방지
  showTicket();
}

function showTicket() {
  grid.innerHTML = ticket.board.map(v => `<div class="lt-cell">${short(v)}</div>`).join('');
  const w = BOARD * (window.devicePixelRatio || 1);
  canvas.width = w; canvas.height = w;
  g.globalCompositeOperation = 'source-over';
  const gr = g.createLinearGradient(0, 0, w, w);
  gr.addColorStop(0, '#e2e8f0'); gr.addColorStop(0.5, '#94a3b8'); gr.addColorStop(1, '#cbd5e1');
  g.fillStyle = gr; g.fillRect(0, 0, w, w);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.35})`; g.fillRect(Math.random() * w, Math.random() * w, 2, 2); }
  g.fillStyle = 'rgba(71,85,105,0.55)'; g.font = `900 ${w * 0.09}px sans-serif`; g.textAlign = 'center';
  g.fillText('SCRATCH!', w / 2, w * 0.5); g.font = `800 ${w * 0.05}px sans-serif`; g.fillText('동전으로 긁듯 문질러 보세요', w / 2, w * 0.58);
  canvas.style.display = 'block';
  msgEl.textContent = '은박을 긁어보세요!'; revealBtn.disabled = false;
  refreshStats();
}

function pos(e) {
  const r = canvas.getBoundingClientRect(), k = canvas.width / r.width;
  return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
}
function scratch(a, b) {
  g.globalCompositeOperation = 'destination-out';
  g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = 30 * (canvas.width / BOARD);
  g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
  scratchSound();
}
function checkProgress() {
  if (!ticket || ticket.settled) return;
  const w = canvas.width, d = g.getImageData(0, 0, w, w).data;
  let clear = 0, n = 0;
  for (let y = 0; y < w; y += 12) for (let x = 0; x < w; x += 12) { n++; if (d[(y * w + x) * 4 + 3] < 40) clear++; }
  if (clear / n >= REVEAL_RATIO) revealAll();
}
function revealAll() {
  if (!ticket || ticket.settled) return;
  canvas.style.display = 'none'; down = false;
  settle();
}

function settle() {
  ticket.settled = true; pending = null; revealBtn.disabled = true;
  if (ticket.tier > 0) {
    grid.querySelectorAll('.lt-cell').forEach((el, i) => { if (ticket.board[i] === ticket.amount) el.classList.add('win'); });
    stats.won += ticket.amount; stats.tiers[ticket.tier]++; stats.best = Math.max(stats.best, ticket.amount);
    ctx.gainMoney(ticket.amount, `🎟️ ${ticket.tier}등 당첨`, ticket.tier <= 2);
    ctx.playSound(ticket.tier <= 2 ? 'triple' : 'line');
    msgEl.textContent = `🎉 ${ticket.tier}등 당첨! +${won(ticket.amount)}`;
    ctx.notify(`🎟️ 복권 ${ticket.tier}등 당첨! +${won(ticket.amount)}`);
  } else {
    msgEl.textContent = '아쉽네요, 꽝입니다. 다음 기회에!';
    ctx.playSound('select');
  }
  refreshStats(); ctx.saveGame();
}

function refreshStats() {
  if (!statEl) return;
  statEl.innerHTML = `구매 ${stats.bought}장 · 지출 ${won(stats.spent)} · 당첨금 ${won(stats.won)}<br>최고 당첨 ${stats.best ? won(stats.best) : '-'}`;
}

function scratchSound() {                                               // 은박 긁는 소리 (짧은 노이즈, 쓰로틀)
  const now = performance.now(); if (scratchSound.t && now - scratchSound.t < 70) return; scratchSound.t = now;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const len = audio.sampleRate * 0.05, buf = audio.createBuffer(1, len, audio.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = audio.createBufferSource(); src.buffer = buf;
    const f = audio.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2500;
    const gn = audio.createGain(); gn.gain.value = 0.05;
    src.connect(f); f.connect(gn); gn.connect(audio.destination); src.start();
  } catch (e) {}
}

// ------------------------------------------------------------------ 세이브
export const getSaveData = () => ({ stats, pending });
export function loadSaveData(d) {                                       // initLottery 이후 호출
  const baseTiers = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  stats = { bought: 0, spent: 0, won: 0, best: 0, tiers: { ...baseTiers }, ...((d && d.stats) || {}) };
  stats.tiers = { ...baseTiers, ...(stats.tiers || {}) };
  pending = null;
  if (d && d.pending) {                                                 // 긁기 전 종료된 복권: 자동 정산
    const p = d.pending;
    if (p.amount > 0) {
      stats.won += p.amount; stats.tiers[p.tier] = (stats.tiers[p.tier] || 0) + 1; stats.best = Math.max(stats.best, p.amount);
      ctx.gainMoney(p.amount, '🎟️ 복권 자동 정산');
      ctx.notify(`🎟️ 이전에 긁지 않은 복권 ${p.tier}등 당첨금 ${won(p.amount)} 자동 지급`);
    }
  }
  refreshStats();
}