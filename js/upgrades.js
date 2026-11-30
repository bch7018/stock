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
const MART_COMBO_CAPS = [2, 2.5, 3];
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
    effect: (lv) => lv ? '담배·봉투를 정렬된 상태로 꺼냄' : '무작위 각도로 꺼냄' },
  { key: 'martComboTime', icon: '🧺', name: '매대 콤보 유지 시간', costs: [4000, 9000, 20000, 42000],
    effect: (lv) => `콤보 유지 ${20 + 5 * lv}초` },
  { key: 'martComboCap', icon: '📦', name: '매대 콤보 배율 한도', costs: [15000, 35000],
    effect: (lv) => `최대 ×${MART_COMBO_CAPS[lv].toFixed(1)}` },
  { key: 'quickPlace', icon: '⌨️', name: '원터치 빠른 진열', costs: [120000],
    effect: (lv) => lv ? '1·2·3 키로 상품을 골라 빈 칸을 누르면 바로 진열' : '미해금 (드래그·클릭만)' }
);
const levels = { mart: 0, commission: 0, speed: 0, comboTime: 0, comboCap: 0, pos: 0, payCard: 0, payMobile: 0, rackSort: 0, martComboTime: 0, martComboCap: 0, quickPlace: 0 };
export const cardUnlocked = () => levels.payCard > 0;
export const mobileUnlocked = () => levels.payMobile > 0;
export const rackSorted = () => levels.rackSort > 0;
export const martMult = () => 1 + 0.25 * levels.mart;
export const cashCommission = () => 0.14 + 0.02 * levels.commission;   // 기본 14% (기존 10%에서 상향)
export const cashInterval = () => [10, 8, 6, 4][levels.speed];          // 초
export const cashComboTimeout = () => (30 + 10 * levels.comboTime) * 1000;   // 계산대 콤보 유지 시간(ms)
export const cashComboMax = () => COMBO_CAPS[levels.comboCap];                // 계산대 콤보 최대 배율 (×2 → ×2.5 → ×3)
export const martComboTimeout = () => (20 + 5 * levels.martComboTime) * 1000; // 매대 콤보 유지 시간(ms)
export const martComboMax = () => MART_COMBO_CAPS[levels.martComboCap];        // 매대 콤보 최대 배율 (×2 → ×2.5 → ×3)
export const quickPlaceUnlocked = () => levels.quickPlace > 0;
export const posLevel = () => levels.pos;                                      // 0: 없음 / 1: 받은 돈 / 2: 받은 돈 + 거스름돈
export const getUpgradeLevels = () => ({ ...levels });
export const setUpgradeLevels = (saved) => { if (saved) Object.assign(levels, saved); };


export function initUpgrades({ spendMoney, playSound = () => {}, saveGame = () => {}, onChange = () => {} }) {

  const dock = document.createElement('button');
  dock.className = 'menu-card';
  dock.innerHTML = '<strong>알바 업그레이드</strong><span>매대 수익과 계산대 장비 강화</span>';
  document.getElementById('extraMenu').appendChild(dock);

  const ov = document.createElement('div');
  ov.className = 'upg-overlay';
  ov.innerHTML = `<div class="upg-card"><div class="upg-head"><span>🔧 알바 수익성 강화</span><button id="upgClose">닫기 ✕</button></div><div id="upgList"></div><div class="upg-msg" id="upgMsg"></div></div>`;
  document.body.appendChild(ov);

  const side = document.getElementById('workUpgrades');
  side.innerHTML = '<h2>알바 업그레이드</h2><div class="upg-list" tabindex="0" aria-label="구매 가능한 업그레이드"></div><p class="upg-msg" role="status"></p>';
  const panels = [
    { list: ov.querySelector('#upgList'), msg: ov.querySelector('#upgMsg') },
    { list: side.querySelector('.upg-list'), msg: side.querySelector('.upg-msg') }
  ];

  function render() {
    const rows = DEFS.map(d => {
      const lv = levels[d.key], max = d.costs.length, maxed = lv >= max;
      return `<div class="upg-row">
        <div class="upg-ico">${d.icon}</div>
        <div class="upg-info"><b>${d.name} Lv.${lv}/${max}</b>현재 <em>${d.effect(lv)}</em>${maxed ? '' : ` → 다음 <em>${d.effect(lv + 1)}</em>`}</div>
        <button class="upg-buy" data-k="${d.key}" aria-label="${d.name} ${maxed ? '최대 레벨' : d.costs[lv].toLocaleString() + '원에 구매'}" ${maxed ? 'disabled' : ''}>${maxed ? '최대' : d.costs[lv].toLocaleString() + '원'}</button>
      </div>`;
    }).join('');
    panels.forEach(({ list }) => { list.innerHTML = rows; });
  }

  panels.forEach(({ list, msg }) => list.addEventListener('click', (e) => {
    const b = e.target.closest('.upg-buy');
    if (!b || b.disabled) return;
    const d = DEFS.find(x => x.key === b.dataset.k);
    const cost = d.costs[levels[d.key]];
    if (spendMoney(cost, '🔧 강화')) {
      const top = list.scrollTop;
      levels[d.key]++; playSound('triple'); render(); saveGame(); onChange();
      list.scrollTop = top;
      const next = list.querySelector(`[data-k="${d.key}"]`);
      if (!next.disabled) next.focus({ preventScroll: true });
      msg.textContent = `${d.name} ${levels[d.key]}단계로 올렸어요.`;
    } else {
      msg.textContent = '예수금이 부족합니다!';
    }
  }));

  render();
  dock.addEventListener('click', () => { panels[0].msg.textContent = ''; ov.classList.add('open'); });
  ov.querySelector('#upgClose').addEventListener('click', () => ov.classList.remove('open'));
  ov.addEventListener('click', (e) => { if (e.target === ov) ov.classList.remove('open'); });
}
