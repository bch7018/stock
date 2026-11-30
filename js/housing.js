// =============================================================================
// js/housing.js — 주거지 등급 · 3턴 정산(생활비) · 주식 수익 수수료 · 연체 처리
// =============================================================================
export const FIN_TAX = 0.15;             // 모든 금융상품(주식·ETF·펀드·롱·숏) 실현수익 기본 세율
export const BILL_EVERY = 3;              // 3턴마다 정산
const CONVERSION_FEE_RATE = 0.10;         // 월세↔전세 전환 복비 (전세보증금 기준)
const GARNISH_RATE = 0.5;                 // 연체 중 알바 수익 압류 비율
const DOWNGRADE_AT = 2;                   // 연속 연체 2회 → 강등

export const TIERS = {
  ROOFTOP: { icon: '🏚️', name: '옥탑방/고시원', sub: '양아치 집주인 · 공과금+식비', deposit: 0,      bill: 1500,  fee: 0.20 },
  WOLSE:   { icon: '🏢', name: '월세 2룸',     sub: '보증금(계약금) 30,000원 · 월세+관리비+식비', deposit: 30000,  bill: 12000, fee: 0.10 },
  JEONSE:  { icon: '🏬', name: '전세 2룸',     sub: '전세보증금 250,000원(자산 인정) · 관리비+공과금+식비', deposit: 250000, bill: 4000,  fee: 0.06 },
  OWNED:   { icon: '🏡', name: '내 집(자가)',  sub: '부동산 책자에서 산 주택에 입주 · 재산세+생활비', deposit: 0,      bill: 3000,  fee: 0 }
};
const ORDER = ['ROOFTOP', 'WOLSE', 'JEONSE', 'OWNED'];

const mkState = () => ({
  tier: 'ROOFTOP', deposit: 0, homeId: null,
  cycle: 0, arrears: 0, overdue: 0, moveLocked: false,
  feesPaid: 0, billsPaid: 0
});
let st = mkState();
let ctx = {
  getBalance: () => 0, spendMoney: () => false, gainMoney() {}, chargeMoney: () => 0,
  notify() {}, playSound() {}, getOwnedHomes: () => [], onChange() {}
};
let mountEl = null, chipEl = null;
const won = (n) => `${Math.round(n).toLocaleString()}원`;

const CSS = `
.hs-chip { font-size: 12px; font-weight: 800; background: #0f1219; border: 1px solid var(--border-color); border-radius: 8px; padding: 8px 12px; cursor: pointer; white-space: nowrap; }
.hs-chip:hover { border-color: var(--accent-yellow); }
.hs-card { background: var(--panel-bg); border: 1px solid var(--border-color); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
.hs-card h3 { font-size: 14px; font-weight: 900; }
.hs-status { font-size: 11px; color: var(--text-muted); line-height: 1.6; background: #12151e; border-radius: 6px; padding: 7px 10px; }
.hs-status b { color: var(--accent-yellow); }
.hs-status .bad { color: var(--accent-red); font-weight: 900; }
.hs-row { display: flex; flex-direction: column; gap: 4px; background: #12151e; border: 1px solid #252b3b; border-radius: 8px; padding: 8px 10px; }
.hs-row.cur { border-color: var(--accent-green); }
.hs-row-top { display: flex; justify-content: space-between; align-items: center; font-size: 13px; font-weight: 800; }
.hs-sub { font-size: 10px; color: var(--text-muted); }
.hs-nums { display: flex; gap: 10px; font-size: 11px; color: var(--text-muted); font-variant-numeric: tabular-nums; }
.hs-nums b { color: var(--text-main); }
.hs-btn { background: var(--accent-yellow); color: #0f1219; border: none; border-radius: 6px; padding: 5px 10px; font-size: 11px; font-weight: 900; cursor: pointer; white-space: nowrap; }
.hs-btn:disabled { background: #232938; color: #5b667a; cursor: default; }
.hs-homes { display: flex; flex-direction: column; gap: 4px; }
`;

// ------------------------------------------------------------------ 초기화
export function initHousing(c) {
  ctx = { ...ctx, ...c };
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  chipEl = document.createElement('div');
  chipEl.className = 'hs-chip';
  chipEl.title = '클릭: 주거·부동산 탭으로 이동';
  chipEl.addEventListener('click', () => window.switchTab && window.switchTab('realestate'));
  document.querySelector('.top-bar').insertBefore(chipEl, document.getElementById('walletBox'));
  render();
}

export function mount(el) {
  mountEl = el;
  mountEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-move]');
    if (!b || b.disabled) return;
    moveTo(b.dataset.move, b.dataset.home || null);
  });
  render();
}

// ------------------------------------------------------------------ 조회 API
export const tierName = () => TIERS[st.tier].name;
export const stockFeeRate = () => TIERS[st.tier].fee;
export const depositValue = () => st.deposit;
export const isResidence = (id) => st.tier === 'OWNED' && st.homeId === id;

// 주식 실현 순수익(profit > 0)에서만 수수료 차감. 반환: { fee, rate, tier }
export function calcProfitFee(profit) {
  const surRate = stockFeeRate();                                  // 주거 등급별 가산세율
  const tax = profit > 0 ? Math.floor(profit * FIN_TAX) : 0;
  const surcharge = profit > 0 ? Math.floor(profit * surRate) : 0;
  const fee = tax + surcharge;
  st.feesPaid += fee;
  return { fee, tax, surcharge, surRate, rate: FIN_TAX + surRate, tier: tierName() };
}

// 연체 중 알바 수익 압류. 반환: 압류액 (연체금에 충당)
export function garnish(amount) {
  if (st.arrears <= 0 || amount <= 0) return 0;
  const seize = Math.min(st.arrears, Math.floor(amount * GARNISH_RATE));
  st.arrears -= seize;
  if (st.arrears <= 0) { st.arrears = 0; st.overdue = 0; }
  render();
  return seize;
}

// ------------------------------------------------------------------ 이사
function fail(msg) { ctx.notify(`🏠 ${msg}`); ctx.playSound('paper'); return false; }

export function moveTo(target, homeId = null) {
  const to = TIERS[target];
  if (!to) return false;
  if (target === st.tier && !(target === 'OWNED' && st.homeId !== homeId)) return fail('이미 거주 중입니다.');
  if (st.moveLocked) return fail('이사 후 다음 정산(3턴 주기)까지는 다시 이사할 수 없어요.');
  if (st.arrears > 0) return fail(`연체금 ${won(st.arrears)}을 먼저 정산해야 이사할 수 있어요.`);
  if (target === 'OWNED' && !ctx.getOwnedHomes().some(h => h.id === homeId)) return fail('입주 가능한 보유 주택이 아닙니다.');

  const rentalSwitch = (st.tier === 'WOLSE' && target === 'JEONSE') || (st.tier === 'JEONSE' && target === 'WOLSE');
  const fee = rentalSwitch ? Math.round(TIERS.JEONSE.deposit * CONVERSION_FEE_RATE) : 0;
  const refund = st.deposit, need = to.deposit;
  const net = need + fee - refund;                          // >0: 추가 지불 / <0: 환급

  if (net > 0) {
    if (ctx.getBalance() < net) return fail(`이사 비용 ${won(net)}이 부족합니다.`);
    ctx.spendMoney(net, '🏠 이사');
  } else if (net < 0) {
    ctx.gainMoney(-net, '🏠 보증금 정산');
  }
  const from = TIERS[st.tier].name;
  st.tier = target; st.deposit = need; st.homeId = target === 'OWNED' ? homeId : null;
  st.moveLocked = true;
  ctx.playSound('triple');
  ctx.notify(`🏠 ${from} → ${to.name} 이사 완료` +
    (rentalSwitch ? ` · 전환 복비 ${won(fee)}(10%) 차감` : '') +
    (refund > 0 ? ` · 기존 보증금 ${won(refund)} 정산` : ''));
  render(); ctx.onChange();
  return true;
}

// 거주 중인 자가를 매각/경매로 잃었을 때
export function forceMoveOut(reason = '자택 처분') {
  if (st.tier !== 'OWNED') return;
  st.tier = 'ROOFTOP'; st.deposit = 0; st.homeId = null; st.moveLocked = false;
  ctx.notify(`🏚️ ${reason} → 옥탑방으로 이주했습니다.`);
  render(); ctx.onChange();
}

// ------------------------------------------------------------------ 3턴 정산 (settleTurnProducts 에서 호출)
export function settleTurn() {
  st.cycle++;
  if (st.cycle < BILL_EVERY) { render(); return; }
  st.cycle = 0; st.moveLocked = false;

  const t = TIERS[st.tier];
  const due = t.bill + st.arrears;
  const paid = ctx.chargeMoney(due, '🏠 생활비');
  let short = due - paid;

  if (short > 0 && st.tier === 'JEONSE' && st.deposit > 0) {      // 전세보증금에서 차감
    const take = Math.min(short, st.deposit);
    st.deposit -= take; short -= take;
    ctx.notify(`🏬 예수금 부족 → 전세보증금에서 ${won(take)} 차감 (남은 보증금 ${won(st.deposit)})`);
  }
  if (short > 0) {
    st.arrears = short; st.overdue++;
    ctx.notify(`⚠️ ${t.name} 생활비 연체 ${won(short)} (연속 ${st.overdue}회) — 알바 수익 ${GARNISH_RATE * 100}% 압류 시작`);
    if (st.overdue >= DOWNGRADE_AT) downgrade();
  } else {
    st.arrears = 0; st.overdue = 0; st.billsPaid++;
    ctx.notify(`🏠 ${t.name} 생활비 ${won(t.bill)} 납부 완료`);
  }
  render(); ctx.onChange();
}

function downgrade() {
  const from = TIERS[st.tier].name;
  if (st.tier === 'ROOFTOP') { st.overdue = DOWNGRADE_AT; return; }   // 더 내려갈 곳 없음 (압류만 지속)
  let refund = st.deposit;
  const cover = Math.min(refund, st.arrears);
  refund -= cover; st.arrears -= cover;
  if (refund > 0) ctx.gainMoney(refund, '🏠 보증금 반환');
  st.tier = 'ROOFTOP'; st.deposit = 0; st.homeId = null; st.overdue = 0; st.moveLocked = false;
  ctx.playSound('paper');
  ctx.notify(`🚨 연체 누적으로 ${from}에서 퇴거 → 옥탑방 강등 (보증금 중 ${won(cover)} 연체금 충당)`);
}

// ------------------------------------------------------------------ UI
export function render() {
  const t = TIERS[st.tier];
  if (chipEl) {
    const left = BILL_EVERY - st.cycle;
    chipEl.textContent = `${t.icon} ${t.name} · 금융세 ${Math.round((FIN_TAX + t.fee) * 100)}% · 정산 ${left}턴 후` +
      (st.arrears > 0 ? ` · ⚠️연체 ${won(st.arrears)}` : '');
  }
  if (!mountEl) return;
  const homes = ctx.getOwnedHomes();
  const rows = ORDER.map(k => {
    const x = TIERS[k], cur = st.tier === k;
    let action = '';
    if (k === 'OWNED') {
      action = homes.length
        ? `<div class="hs-homes">${homes.map(h => `
            <div class="hs-row-top"><span style="font-size:11px;">${h.name}</span>
            <button class="hs-btn" data-move="OWNED" data-home="${h.id}" ${st.homeId === h.id && cur ? 'disabled' : ''}>${st.homeId === h.id && cur ? '거주 중' : '입주'}</button></div>`).join('')}</div>`
        : `<div class="hs-sub">입주 가능한 보유 주택이 없습니다. (아파트·주택·별장 등을 구매하세요)</div>`;
    } else {
      action = `<button class="hs-btn" data-move="${k}" ${cur || k === 'ROOFTOP' && false ? 'disabled' : ''}>${cur ? '거주 중' : k === 'ROOFTOP' ? '옥탑방으로 이사' : '이사 / 전환'}</button>`;
    }
    return `
      <div class="hs-row ${cur ? 'cur' : ''}">
        <div class="hs-row-top"><span>${x.icon} ${x.name}</span>${k === 'OWNED' ? '' : action}</div>
        <div class="hs-sub">${x.sub}</div>
        <div class="hs-nums"><span>정산 <b>${won(x.bill)}</b>/3턴</span><span>금융세 <b>${Math.round((FIN_TAX + x.fee) * 100)}%</b></span></div>
        ${k === 'OWNED' ? action : ''}
      </div>`;
  }).join('');
  mountEl.innerHTML = `
    <div class="hs-card">
      <h3>🏠 나의 주거</h3>
      <div class="hs-status">
        현재 <b>${t.icon} ${t.name}</b> · 다음 정산까지 <b>${BILL_EVERY - st.cycle}턴</b><br>
        보증금 자산 <b>${won(st.deposit)}</b> · 누적 금융세 <b>${won(st.feesPaid)}</b>
        ${st.arrears > 0 ? `<br><span class="bad">⚠️ 연체 ${won(st.arrears)} · 알바 수익 압류 중 (연속 ${st.overdue}회)</span>` : ''}
        ${st.moveLocked ? '<br>🔒 이사 직후: 다음 정산 때까지 재이사 불가' : ''}
      </div>
      ${rows}
      <div class="hs-sub">※ 월세↔전세 전환 시 전세보증금의 10%가 복비로 차감됩니다. 금융세는 주식·ETF·펀드·레버리지·숏 실현 <b>순수익</b>에 기본 ${Math.round(FIN_TAX * 100)}%가 부과되며, 주거 등급별 가산세가 더해집니다.</div>
    </div>`;
}

// ------------------------------------------------------------------ 세이브
export const getSaveData = () => ({ ...st });
export function loadSaveData(d) {
  st = { ...mkState(), ...(d || {}) };
  if (!TIERS[st.tier]) st = mkState();
  render();
}