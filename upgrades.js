// =============================================================================
// js/upgrades.js — 알바 수익성 강화 (매대 수익 / 계산 수수료 / 손님 간격)
// =============================================================================
const DEFS = [
  { key: 'mart', icon: '🏪', name: '매대 수익 강화', costs: [3000, 8000, 18000, 40000, 80000],
    effect: (lv) => `진열 수익 ×${(1 + 0.25 * lv).toFixed(2)}` },
  { key: 'commission', icon: '🧾', name: '계산 수수료 강화', costs: [4000, 10000, 22000, 45000, 90000],
    effect: (lv) => `계산 수수료 ${14 + 2 * lv}%` },
  { key: 'speed', icon: '⏱️', name: '손님 응대 가속', costs: [6000, 18000, 40000],
    effect: (lv) => `손님 도착 간격 ${[10, 8, 6, 4][lv]}초` }
];
const COMBO_CAPS = [2, 2.5, 3];
DEFS.push(
  { key: 'comboTime', icon: '⏳', name: '계산대 콤보 유지 시간', costs: [4000, 10000, 24000, 50000],
    effect: (lv) => `콤보 유지 ${30 + 10 * lv}초` },
  { key: 'comboCap', icon: '📈', name: '계산대 콤보 배율 한도', costs: [15000, 40000],
    effect: (lv) => `최대 ×${COMBO_CAPS[lv].toFixed(1)}` },
  { key: 'pos', icon: '🖥️', name: 'POS 단말기 업그레이드', costs: [6000, 20000, 50000],
    effect: (lv) => ['기본 (직접 세기)', '받은 돈 표시', '받은 돈 + 거스름돈 표시', '자동 거스름돈 생성'][lv] },
  { key: 'payCard', icon: '💳', name: '카드 단말기 해금', costs: [5000],
    effect: (lv) => lv ? '카드 결제 손님 등장' : '미해금 (현금만)' },
  { key: 'payMobile', icon: '📱', name: '간편결제(바코드) 해금', costs: [9000],
    effect: (lv) => lv ? '페이 결제 손님 등장' : '미해금' },
  { key: 'rackSort', icon: '🗂️', name: '매대 정렬 진열', costs: [12000],
    effect: (lv) => lv ? '담배·봉투를 정렬된 상태로 꺼냄' : '무작위 각도로 꺼냄' }
);
const levels = { mart: 0, commission: 0, speed: 0, comboTime: 0, comboCap: 0, pos: 0, payCard: 0, payMobile: 0, rackSort: 0 };
export const cardUnlocked = () => levels.payCard > 0;
export const mobileUnlocked = () => levels.payMobile > 0;
export const rackSorted = () => levels.rackSort > 0;
export const martMult = () => 1 + 0.25 * levels.mart;
export const cashCommission = () => 0.14 + 0.02 * levels.commission;   // 기본 14% (기존 10%에서 상향)
export const cashInterval = () => [10, 8, 6, 4][levels.speed];          // 초
export const cashComboTimeout = () => (30 + 10 * levels.comboTime) * 1000;   // 계산대 콤보 유지 시간(ms)
export const cashComboMax = () => COMBO_CAPS[levels.comboCap];                // 계산대 콤보 최대 배율 (×2 → ×2.5 → ×3)
export const posLevel = () => levels.pos;                                      // 0: 없음 / 1: 받은 돈 / 2: 받은 돈 + 거스름돈
export const getUpgradeLevels = () => ({ ...levels });
export const setUpgradeLevels = (saved) => { if (saved) Object.assign(levels, saved); };

const CSS = `
.upg-dock { position: fixed; right: 20px; bottom: 64px; z-index: 90; display: none; background: linear-gradient(135deg, #10b981, #047857); color: #ecfdf5; border: 2px solid #6ee7b7; border-radius: 12px; padding: 9px 16px; font-size: 13px; font-weight: 900; cursor: pointer; box-shadow: 0 10px 25px rgba(0,0,0,0.6); }
.upg-dock.show { display: block; }
.upg-dock:hover { transform: translateY(-3px); }
.upg-overlay { position: fixed; inset: 0; background: rgba(9,12,18,0.78); z-index: 110; display: none; align-items: center; justify-content: center; }
.upg-overlay.open { display: flex; }
.upg-card { max-height: 90vh; overflow-y: auto; width: 440px; max-width: 94vw; background: #181c26; border: 2px solid #272d3d; border-radius: 16px; padding: 18px; box-shadow: 0 30px 80px rgba(0,0,0,0.8); }
.upg-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; font-weight: 900; font-size: 16px; }
.upg-head button { background: #232938; color: #e2e8f0; border: 1px solid #323a4e; border-radius: 6px; padding: 4px 10px; cursor: pointer; font-weight: 800; }
.upg-row { display: flex; align-items: center; gap: 12px; background: #12151e; border: 1px solid #252b3b; border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; }
.upg-ico { font-size: 26px; }
.upg-info { flex: 1; font-size: 12px; color: #8492a6; line-height: 1.5; }
.upg-info b { display: block; font-size: 14px; color: #e2e8f0; }
.upg-info em { font-style: normal; color: #fbbf24; font-weight: 800; }
.upg-buy { min-width: 96px; padding: 8px 10px; border: none; border-radius: 8px; font-weight: 900; font-size: 12px; cursor: pointer; background: #f59e0b; color: #1a1205; }
.upg-buy:disabled { background: #232938; color: #5b667a; cursor: default; }
.upg-msg { height: 16px; font-size: 12px; font-weight: 800; color: #ef4444; text-align: center; }
`;

export function initUpgrades({ spendMoney, playSound = () => {} }) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);

  const dock = document.createElement('button');
  dock.className = 'upg-dock'; dock.id = 'upgradeDockBtn'; dock.textContent = '🔧 알바 수익 강화';
  document.body.appendChild(dock);

  const ov = document.createElement('div');
  ov.className = 'upg-overlay';
  ov.innerHTML = `<div class="upg-card"><div class="upg-head"><span>🔧 알바 수익성 강화</span><button id="upgClose">닫기 ✕</button></div><div id="upgList"></div><div class="upg-msg" id="upgMsg"></div></div>`;
  document.body.appendChild(ov);

  const list = ov.querySelector('#upgList'), msg = ov.querySelector('#upgMsg');

  function render() {
    list.innerHTML = DEFS.map(d => {
      const lv = levels[d.key], max = d.costs.length, maxed = lv >= max;
      return `<div class="upg-row">
        <div class="upg-ico">${d.icon}</div>
        <div class="upg-info"><b>${d.name} Lv.${lv}/${max}</b>현재 <em>${d.effect(lv)}</em>${maxed ? '' : ` → 다음 <em>${d.effect(lv + 1)}</em>`}</div>
        <button class="upg-buy" data-k="${d.key}" ${maxed ? 'disabled' : ''}>${maxed ? 'MAX' : d.costs[lv].toLocaleString() + '원'}</button>
      </div>`;
    }).join('');
  }

  list.addEventListener('click', (e) => {
    const b = e.target.closest('.upg-buy');
    if (!b || b.disabled) return;
    const d = DEFS.find(x => x.key === b.dataset.k);
    const cost = d.costs[levels[d.key]];
    if (spendMoney(cost, '🔧 강화')) {
      levels[d.key]++; playSound('triple'); msg.textContent = ''; render();
    } else {
      msg.textContent = '예수금이 부족합니다!';
    }
  });

  dock.addEventListener('click', () => { msg.textContent = ''; render(); ov.classList.add('open'); });
  ov.querySelector('#upgClose').addEventListener('click', () => ov.classList.remove('open'));
  ov.addEventListener('click', (e) => { if (e.target === ov) ov.classList.remove('open'); });
}