// =============================================================================
// js/realestate.js — 부동산 시세·임대·거래 및 소유권
// =============================================================================
import { PLOTS } from './city-map.js';
import { mountCityPanel } from './city-panel.js';

const ACQ_TAX = 0.02;          // 취득세·중개 (매수 시)
const SELL_FEE = 0.01;         // 중개 (매도 시)
const VACANCY = 0.08;          // 임대형 공실 확률(턴당)
const AUCTION_TRIGGER = 0.15;  // 체납 세금이 시세의 15% 초과 시 압류 경매
const AUCTION_RATIO = 0.9;     // 경매 낙찰가 = 시세의 90%
const HIST_MAX = 40;

// mode: RENTAL(임대수익형: 턴당 임대료) / CAPITAL(시세차익형: 임대 없음, 더 높은 drift)
// rent/maint: 시세 대비 턴당 비율, drift: 턴당 평균 상승률, beta: 거시 경기 민감도, vol: 개별 변동성
export const CATALOG = [
  { id: 're01', name: '솔밭동 기와집', region: '한결시 솔밭동 솔내길 8', type: '단독주택', base: 450000, mode: 'RENTAL', rent: 0.0045, maint: 0.0012, drift: 0.0015, beta: 0.6, vol: 0.006, residential: true, blurb: '솔내길 끝에 있는 텃밭 딸린 기와집. 시내에서 가장 저렴한 임대 매물이에요.' },
  { id: 're02', name: '중앙동 투룸 빌라', region: '한결시 중앙동 시청샛길 12', type: '빌라', base: 800000, mode: 'RENTAL', rent: 0.0055, maint: 0.0011, drift: 0.0020, beta: 0.8, vol: 0.006, residential: true, blurb: '한결시청 뒤편의 조용한 빌라. 구청과 시청 근무자의 월세 수요가 꾸준해요.' },
  { id: 're03', name: '중앙동 한결주공', region: '한결시 중앙동 중앙누리로 28', type: '아파트', base: 1300000, mode: 'RENTAL', rent: 0.0052, maint: 0.0010, drift: 0.0025, beta: 0.9, vol: 0.006, residential: true, blurb: '중앙시장 너머의 25년 된 단지. 주민들 사이에서 재건축 이야기가 나와요.' },
  { id: 're04', name: '새봄동 연구마을 아파트', region: '한결시 새봄동 새봄연구로 41', type: '아파트', base: 2400000, mode: 'RENTAL', rent: 0.0048, maint: 0.0009, drift: 0.0030, beta: 1.0, vol: 0.006, residential: true, blurb: '새봄 연구단지와 셔틀로 연결되는 신축 대단지예요.' },
  { id: 're05', name: '업무지구 한결테크 오피스텔', region: '한결시 업무지구 한결테크로 18', type: '오피스텔', base: 2000000, mode: 'RENTAL', rent: 0.0060, maint: 0.0012, drift: 0.0025, beta: 1.0, vol: 0.007, residential: true, blurb: '테크단지 직장인이 주로 찾는 오피스텔. 임대 수요는 많지만 공실 변동도 있어요.' },
  { id: 're06', name: '한결역 환승광장 아파트', region: '한결시 한결역세권 환승광장로 33', type: '아파트', base: 3800000, mode: 'RENTAL', rent: 0.0046, maint: 0.0009, drift: 0.0030, beta: 1.0, vol: 0.006, residential: true, blurb: '한결역과 시내 순환선 환승광장에 가까워 통근 수요가 탄탄해요.' },
  { id: 're07', name: '물안동 전원주택', region: '한결시 물안동 버들둑길 7', type: '단독주택', base: 5000000, mode: 'CAPITAL', rent: 0, maint: 0.0008, drift: 0.0045, beta: 0.9, vol: 0.007, residential: true, blurb: '버들둑을 따라 올라가면 나오는 전원주택. 임대보다는 시세차익을 노리는 매물이에요.' },
  { id: 're08', name: '강변지구 물빛 테라스 별장', region: '한결시 강변지구 물빛산책로 16', type: '별장', base: 6000000, mode: 'CAPITAL', rent: 0, maint: 0.0010, drift: 0.0050, beta: 1.3, vol: 0.009, residential: true, blurb: '테라스에서 한결강 산책로가 보여요. 강변 관광 경기의 영향을 많이 받아요.' },
  { id: 're09', name: '상업지구 달포시장 상가', region: '한결시 상업지구 달포장터길 24', type: '상가', base: 8500000, mode: 'RENTAL', rent: 0.0062, maint: 0.0014, drift: 0.0028, beta: 1.1, vol: 0.008, residential: false, blurb: '달포시장 먹거리 골목의 4층 상가. 저녁과 주말에 손님이 몰려요.' },
  { id: 're10', name: '물안동 한결강 리버팰리스', region: '한결시 물안동 강마루로 101', type: '아파트', base: 13000000, mode: 'CAPITAL', rent: 0, maint: 0.0008, drift: 0.0050, beta: 1.1, vol: 0.007, residential: true, blurb: '한결강이 한눈에 보이는 고급 단지. 조망권이 있는 세대가 드물어요.' },
  { id: 're11', name: '강변공원 수변 별장', region: '한결시 강변지구 수변정원길 5', type: '별장', base: 10000000, mode: 'CAPITAL', rent: 0, maint: 0.0011, drift: 0.0050, beta: 1.4, vol: 0.010, residential: true, blurb: '강변공원 끝자락의 별장. 수영장에서 한결강과 강 건너 불빛을 볼 수 있어요.' },
  { id: 're12', name: '업무지구 한결 센트럴타워', region: '한결시 업무지구 새결대로 120', type: '오피스빌딩', base: 32000000, mode: 'RENTAL', rent: 0.0058, maint: 0.0012, drift: 0.0032, beta: 1.2, vol: 0.007, residential: false, blurb: '새결대로에 면한 업무지구 최고가 빌딩. 여러 기업의 본사가 입주해 있어요.' }
];
const BY_ID = Object.fromEntries(CATALOG.map(c => [c.id, c]));
const PLOT_BY_ID = Object.fromEntries(PLOTS.map(p => [p.id, p]));
// 테마 뉴스가 거시 경기(cycle)에 미치는 충격
const THEME_SHOCK = { value_up_rate: 0.012, travel_consumption: 0.004, k_culture: 0.002 };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const gauss = () => clamp(Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()), -2.5, 2.5);
const round100 = (v) => Math.max(100, Math.round(v / 100) * 100);
const won = (n) => `${Math.round(n).toLocaleString()}원`;

function freshMarket() {
  const prices = {};
  CATALOG.forEach(c => {
    const arr = [c.base];
    for (let i = 0; i < 14; i++) arr.unshift(round100(arr[0] / (1 + c.drift + c.vol * gauss())));  // 과거 이력 역산
    prices[c.id] = { price: c.base, prev: arr[arr.length - 2], hist: arr };
  });
  return { cycle: 0, prices };
}

let mk = freshMarket();
let owned = {};                                   // id -> { buyPrice, unpaid, day }
let stats = { rent: 0, maint: 0, realized: 0, turns: 0 };
const freshPlots = () => Object.fromEntries(PLOTS.map(({ id, plotType }) => [id, { plotType, isOwned: false, builtStructure: null }]));
let plots = freshPlots();
let ctx = {
  spendMoney: () => false, gainMoney() {}, chargeMoney: () => 0, notify() {}, playSound() {},
  getDay: () => 0, isResidence: () => false, onResidenceSold() {}, moveIn: () => false,
  mountHousing() {}, onChange() {}
};
let panel;

// ------------------------------------------------------------------ 외부 API
export const getOwnedResidential = () =>
  Object.keys(owned).filter(id => BY_ID[id].residential).map(id => ({ id, name: BY_ID[id].name }));
export const totalValue = () =>
  Object.entries(owned).reduce((s, [id, o]) => s + mk.prices[id].price - o.unpaid, 0)
  + PLOTS.reduce((s, p) => s + (plots[p.id].isOwned ? p.base : 0), 0);
export function onThemeNews(themeId) {
  const d = THEME_SHOCK[themeId];
  if (!d) return;
  mk.cycle = clamp(mk.cycle + d, -0.04, 0.05);
  if (themeId === 'value_up_rate') ctx.notify('🏘️ 금리 인하 기대감 → 부동산 시세 상승 압력');
}

// ------------------------------------------------------------------ 시세 (매 턴 마감 시 1회)
function stepMarket() {
  mk.cycle = clamp(mk.cycle * 0.82 + gauss() * 0.004, -0.04, 0.05);     // 완만한 거시 경기 AR(1)
  CATALOG.forEach(c => {
    const s = mk.prices[c.id];
    const r = clamp(c.drift + c.beta * mk.cycle + c.vol * gauss(), -0.05, 0.06);   // 턴당 -5% ~ +6% 상한
    s.prev = s.price;
    s.price = round100(s.price * (1 + r));
    s.hist.push(s.price);
    if (s.hist.length > HIST_MAX) s.hist.shift();
  });
}

// ------------------------------------------------------------------ 턴 정산
export function settleTurn() {
  stepMarket();
  stats.turns++;
  const ids = Object.keys(owned);
  if (ids.length) {
    let rent = 0, maint = 0;
    const vacant = [];
    ids.forEach(id => {                                           // 1) 임대수익 먼저
      const c = BY_ID[id], price = mk.prices[id].price;
      if (c.mode !== 'RENTAL' || ctx.isResidence(id)) return;
      if (Math.random() < VACANCY) { vacant.push(c.name); return; }
      rent += Math.round(price * c.rent);
    });
    if (rent > 0) { ctx.gainMoney(rent, '🏘️ 임대수익'); stats.rent += rent; }
    [...ids].forEach(id => {                                      // 2) 유지비(세금·관리비) 납부
      const c = BY_ID[id], o = owned[id], price = mk.prices[id].price;
      const due = Math.max(100, Math.round(price * c.maint)) + o.unpaid;
      const paid = ctx.chargeMoney(due, '🏘️ 유지비');
      o.unpaid = due - paid; maint += paid;
      if (o.unpaid > price * AUCTION_TRIGGER) auction(id);
    });
    stats.maint += maint;
    ctx.notify(`🏘️ 부동산 정산 · 임대 +${won(rent)} · 유지비 -${won(maint)}` + (vacant.length ? ` · 공실: ${vacant.join(', ')}` : ''));
  }
  render(); ctx.onChange();
}

function auction(id) {
  const c = BY_ID[id], o = owned[id], price = mk.prices[id].price;
  const proceeds = Math.round(price * AUCTION_RATIO) - o.unpaid;
  const wasHome = ctx.isResidence(id);
  delete owned[id];
  if (proceeds > 0) ctx.gainMoney(proceeds, '🔨 경매 정산');
  stats.realized += proceeds - o.buyPrice;
  ctx.playSound('paper');
  ctx.notify(`🔨 ${c.name} 세금 체납으로 압류 경매 — 낙찰가 90%에서 체납금 정산 후 ${won(Math.max(0, proceeds))} 회수`);
  if (wasHome) ctx.onResidenceSold('자택 압류 경매');
}

// ------------------------------------------------------------------ 거래
function buy(id) {
  const c = BY_ID[id], p = mk.prices[id].price;
  if (owned[id]) return;
  const cost = p + Math.round(p * ACQ_TAX);
  if (!ctx.spendMoney(cost, '🏘️ 부동산 매수')) { ctx.notify(`🏘️ 예수금 부족 — ${c.name} 매수에 ${won(cost)} 필요 (취득세 2% 포함)`); return; }
  owned[id] = { buyPrice: cost, unpaid: 0, day: ctx.getDay() };
  ctx.playSound('triple');
  ctx.notify(`🏘️ ${c.name} 매수 완료 · ${won(p)} + 취득세 ${won(cost - p)}`);
  render(); ctx.onChange();
}

function sell(id) {
  const c = BY_ID[id], o = owned[id];
  if (!o) return;
  const home = ctx.isResidence(id);
  if (home && !confirm(`${c.name}은(는) 현재 거주 중입니다. 매각하면 옥탑방으로 이주합니다. 계속할까요?`)) return;
  const p = mk.prices[id].price;
  const proceeds = p - Math.round(p * SELL_FEE) - o.unpaid;
  delete owned[id];
  ctx.gainMoney(Math.max(0, proceeds), '🏘️ 부동산 매도');
  stats.realized += proceeds - o.buyPrice;
  ctx.playSound('trade');
  const pl = proceeds - o.buyPrice;
  ctx.notify(`🏘️ ${c.name} 매도 · 회수 ${won(proceeds)} (매입가 대비 ${pl >= 0 ? '+' : ''}${won(pl)})`);
  if (home) ctx.onResidenceSold('자택 매각');
  render(); ctx.onChange();
}

function getListing(id) {
  const plot = PLOT_BY_ID[id];
  if (plot) return { ...plot, ...plots[id], type: '개발 부지', isPlot: true, price: plot.base, cost: plot.base };
  const c = BY_ID[id];
  if (!c) return null;
  const { price, prev, hist } = mk.prices[id];
  const position = owned[id];
  return { ...c, price, hist, change: (price / prev - 1) * 100, isOwned: !!position,
    resident: ctx.isResidence(id), rent: Math.round(price * c.rent), maintenance: Math.max(100, Math.round(price * c.maint)),
    cost: price + Math.round(price * ACQ_TAX), unpaid: position?.unpaid,
    saleProfit: position ? price - Math.round(price * SELL_FEE) - position.unpaid - position.buyPrice : 0 };
}

function buyPlot(id) {
  const plot = PLOT_BY_ID[id];
  if (!plot || plots[id].isOwned) return false;
  if (!ctx.spendMoney(plot.base, '개발 부지 매입')) { ctx.notify(`예수금이 부족해요. ${plot.name} 매입에 ${won(plot.base)}이 필요해요.`); return false; }
  plots[id].isOwned = true;
  ctx.playSound('trade'); ctx.notify(`${plot.name} 매입을 완료했어요.`);
  render(); ctx.onChange(); return true;
}

export function initRealEstate(c) {
  ctx = { ...ctx, ...c };
  panel = mountCityPanel(document.getElementById('viewRealEstate'), {
    groups: [{ label: '주거 매물', items: CATALOG.filter(item => item.residential) }, { label: '상가·업무 매물', items: CATALOG.filter(item => !item.residential) }, { label: '개발 부지', items: PLOTS }],
    getListing, mountHousing: ctx.mountHousing,
    getOwned: () => [...Object.keys(owned), ...PLOTS.filter(p => plots[p.id].isOwned).map(p => p.id)].map(getListing),
    getMarket: () => ({ cycle: mk.cycle, ...stats, value: totalValue() }),
    action(action, id) {
      if (action === 'buy' && PLOT_BY_ID[id]) { if (buyPlot(id)) c.saveGame(); return; }
      if (!BY_ID[id]) return;
      if (action === 'buy') buy(id);
      if (action === 'sell') sell(id);
      if (action === 'movein') ctx.moveIn(id);
      c.saveGame();
    }
  });
}

export function render() { panel?.render(); }

// ------------------------------------------------------------------ 세이브
export const getSaveData = () => ({ mk, owned, stats, plots });
export function loadSaveData(d) {
  mk = freshMarket();
  if (d && d.mk && d.mk.prices) {
    mk.cycle = d.mk.cycle || 0;
    CATALOG.forEach(c => { const sp = d.mk.prices[c.id]; if (sp && sp.hist && sp.hist.length) mk.prices[c.id] = sp; });
  }
  owned = {};
  if (d && d.owned) Object.keys(d.owned).forEach(id => { if (BY_ID[id]) owned[id] = { buyPrice: 0, unpaid: 0, day: 0, ...d.owned[id] }; });
  stats = { rent: 0, maint: 0, realized: 0, turns: 0, ...((d && d.stats) || {}) };
  plots = freshPlots();
  for (const { id } of PLOTS) {
    const saved = d?.plots?.[id];
    if (saved?.isOwned === true) plots[id] = { ...plots[id], isOwned: true, builtStructure: saved.builtStructure ?? null };
  }
  render();
}
