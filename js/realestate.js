// =============================================================================
// js/realestate.js — 부동산 투자 · 책자(카탈로그) UI · 저변동 시세 · 임대수익/유지비 정산
// =============================================================================
const ACQ_TAX = 0.02;          // 취득세·중개 (매수 시)
const SELL_FEE = 0.01;         // 중개 (매도 시)
const VACANCY = 0.08;          // 임대형 공실 확률(턴당)
const AUCTION_TRIGGER = 0.15;  // 체납 세금이 시세의 15% 초과 시 압류 경매
const AUCTION_RATIO = 0.9;     // 경매 낙찰가 = 시세의 90%
const HIST_MAX = 40;

// mode: RENTAL(임대수익형: 턴당 임대료) / CAPITAL(시세차익형: 임대 없음, 더 높은 drift)
// rent/maint: 시세 대비 턴당 비율, drift: 턴당 평균 상승률, beta: 거시 경기 민감도, vol: 개별 변동성
export const CATALOG = [
  { id: 're01', name: '서천 시골 단독주택',     region: '충남 서천군',       type: '단독주택',  base: 450000,   mode: 'RENTAL',  rent: 0.0045, maint: 0.0012, drift: 0.0015, beta: 0.6, vol: 0.006, residential: true,  blurb: '텃밭 딸린 20년 된 기와집. 입문용 최저가.' },
  { id: 're02', name: '대전 둔산 투룸 빌라',    region: '대전 서구 둔산동',  type: '빌라',      base: 800000,   mode: 'RENTAL',  rent: 0.0055, maint: 0.0011, drift: 0.0020, beta: 0.8, vol: 0.006, residential: true,  blurb: '관공서 밀집 지역의 꾸준한 월세 수요.' },
  { id: 're03', name: '인천 부평 구축 아파트',  region: '인천 부평구',       type: '아파트',    base: 1300000,  mode: 'RENTAL',  rent: 0.0052, maint: 0.0010, drift: 0.0025, beta: 0.9, vol: 0.006, residential: true,  blurb: '재건축 기대감이 은은하게 깔린 25년차 단지.' },
  { id: 're04', name: '대전 유성 신축 아파트',  region: '대전 유성구',       type: '아파트',    base: 2400000,  mode: 'RENTAL',  rent: 0.0048, maint: 0.0009, drift: 0.0030, beta: 1.0, vol: 0.006, residential: true,  blurb: '연구단지 수요를 업은 신축 대단지.' },
  { id: 're05', name: '판교 테크노밸리 오피스텔', region: '경기 성남시 판교', type: '오피스텔',  base: 2000000,  mode: 'RENTAL',  rent: 0.0060, maint: 0.0012, drift: 0.0025, beta: 1.0, vol: 0.007, residential: true,  blurb: 'IT 종사자 임차 수요. 공실 변동은 다소 큼.' },
  { id: 're06', name: '수원 영통 역세권 아파트', region: '경기 수원시 영통구', type: '아파트',   base: 3800000,  mode: 'RENTAL',  rent: 0.0046, maint: 0.0009, drift: 0.0030, beta: 1.0, vol: 0.006, residential: true,  blurb: '지하철 더블 역세권, 학군 수요 탄탄.' },
  { id: 're07', name: '양평 전원 단독주택',     region: '경기 양평군',       type: '단독주택',  base: 5000000,  mode: 'CAPITAL', rent: 0,      maint: 0.0008, drift: 0.0045, beta: 0.9, vol: 0.007, residential: true,  blurb: '임대보다 시세차익을 노리는 세컨드하우스.' },
  { id: 're08', name: '강릉 안목 해변 별장',    region: '강원 강릉시',       type: '별장',      base: 6000000,  mode: 'CAPITAL', rent: 0,      maint: 0.0010, drift: 0.0050, beta: 1.3, vol: 0.009, residential: true,  blurb: '바다가 보이는 테라스. 경기·관광에 민감.' },
  { id: 're09', name: '서울 마포 상가건물',     region: '서울 마포구',       type: '상가',      base: 8500000,  mode: 'RENTAL',  rent: 0.0062, maint: 0.0014, drift: 0.0028, beta: 1.1, vol: 0.008, residential: false, blurb: '유동인구 많은 먹자골목 4층 건물.' },
  { id: 're10', name: '서울 서초 고급 아파트',  region: '서울 서초구',       type: '아파트',    base: 13000000, mode: 'CAPITAL', rent: 0,      maint: 0.0008, drift: 0.0050, beta: 1.1, vol: 0.007, residential: true,  blurb: '희소성 높은 대장 단지. 시세차익 중심.' },
  { id: 're11', name: '제주 애월 오션뷰 별장',  region: '제주 제주시 애월읍', type: '별장',     base: 10000000, mode: 'CAPITAL', rent: 0,      maint: 0.0011, drift: 0.0050, beta: 1.4, vol: 0.010, residential: true,  blurb: '인피니티풀 딸린 프리미엄 별장.' },
  { id: 're12', name: '강남 프라임 오피스빌딩', region: '서울 강남구 테헤란로', type: '오피스빌딩', base: 32000000, mode: 'RENTAL', rent: 0.0058, maint: 0.0012, drift: 0.0032, beta: 1.2, vol: 0.007, residential: false, blurb: '대기업 본사가 입주한 A급 빌딩. 최고가 자산.' }
];
const BY_ID = Object.fromEntries(CATALOG.map(c => [c.id, c]));
const TYPE_ICON = { '단독주택': '🏡', '빌라': '🏘️', '아파트': '🏢', '오피스텔': '🏙️', '별장': '🏖️', '상가': '🏬', '오피스빌딩': '🏛️' };
// 테마 뉴스가 거시 경기(cycle)에 미치는 충격
const THEME_SHOCK = { value_up_rate: 0.012, travel_consumption: 0.004, k_culture: 0.002 };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const gauss = () => clamp(Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()), -2.5, 2.5);
const round100 = (v) => Math.max(100, Math.round(v / 100) * 100);
const won = (n) => `${Math.round(n).toLocaleString()}원`;
const fmtBig = (n) => n >= 10000 ? `${(n / 10000).toLocaleString(undefined, { maximumFractionDigits: 1 })}만원` : won(n);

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
let spread = 0;
let ctx = {
  spendMoney: () => false, gainMoney() {}, chargeMoney: () => 0, notify() {}, playSound() {},
  getDay: () => 0, isResidence: () => false, onResidenceSold() {}, moveIn: () => false,
  mountHousing() {}, onChange() {}
};
let viewEl, elL, elR, elInfo, elSide;

// ------------------------------------------------------------------ 외부 API
export const getOwnedResidential = () =>
  Object.keys(owned).filter(id => BY_ID[id].residential).map(id => ({ id, name: BY_ID[id].name }));
export const totalValue = () =>
  Object.entries(owned).reduce((s, [id, o]) => s + mk.prices[id].price - o.unpaid, 0);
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

// ------------------------------------------------------------------ UI
const CSS = `
#viewRealEstate { align-items: stretch; }
.tab-btn.active.re-tab { border-bottom: 2px solid #f472b6; }
.re-layout { width: 100%; height: 100%; display: grid; grid-template-columns: 1fr 330px; gap: 12px; padding: 12px; overflow: hidden; }
.re-book-wrap { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; min-width: 0; perspective: 1800px; }
.re-book { display: grid; grid-template-columns: 1fr 14px 1fr; width: 100%; max-width: 980px; height: min(620px, 100%);
  background: #5b3a1e; border-radius: 14px; padding: 12px; box-shadow: 0 24px 60px rgba(0,0,0,0.65); }
.re-page { background: var(--paper-bg); color: var(--paper-ink); padding: 20px 22px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; position: relative; }
.re-page.left { border-radius: 8px 0 0 8px; transform-origin: right center; background: linear-gradient(90deg, #f8f5ec 90%, #e6dfcc 100%); }
.re-page.right { border-radius: 0 8px 8px 0; transform-origin: left center; background: linear-gradient(270deg, #f8f5ec 90%, #e6dfcc 100%); }
.re-spine { background: linear-gradient(90deg, #3b2412, #7a5230 50%, #3b2412); }
.re-page.turn-out-r { animation: reOutR 0.18s ease-in forwards; }
.re-page.turn-out-l { animation: reOutL 0.18s ease-in forwards; }
.re-page.turn-in { animation: reIn 0.22s ease-out; }
@keyframes reOutR { to { transform: rotateY(-70deg); opacity: 0.4; } }
@keyframes reOutL { to { transform: rotateY(70deg); opacity: 0.4; } }
@keyframes reIn { from { opacity: 0.3; transform: scaleX(0.96); } to { opacity: 1; transform: none; } }
.re-badge { display: inline-block; font-size: 11px; font-weight: 900; padding: 2px 8px; border-radius: 10px; background: #1e293b; color: #f8fafc; }
.re-badge.cap { background: #b45309; } .re-badge.rent { background: #047857; }
.re-name { font-size: 20px; font-weight: 900; line-height: 1.3; }
.re-region { font-size: 12px; color: #64748b; font-weight: 700; }
.re-blurb { font-size: 12px; color: #475569; line-height: 1.5; }
.re-price { font-size: 24px; font-weight: 900; font-variant-numeric: tabular-nums; }
.re-chg { font-size: 12px; font-weight: 800; }
.re-chg.up { color: #dc2626; } .re-chg.down { color: #2563eb; }
.re-spark { width: 100%; height: 56px; background: #fff; border: 1px solid #d6cfc0; border-radius: 6px; }
.re-table { width: 100%; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; }
.re-table td { padding: 5px 4px; border-bottom: 1px dashed #d6cfc0; }
.re-table td:last-child { text-align: right; font-weight: 800; }
.re-actions { display: flex; gap: 6px; margin-top: auto; flex-wrap: wrap; }
.re-btn { border: none; border-radius: 8px; padding: 9px 14px; font-size: 13px; font-weight: 900; cursor: pointer; color: #fff; background: #1e293b; }
.re-btn.buy { background: #dc2626; } .re-btn.sell { background: #2563eb; } .re-btn.home { background: #047857; }
.re-resident { font-size: 12px; font-weight: 900; color: #047857; align-self: center; }
.re-pageno { text-align: center; font-size: 11px; color: #94a3b8; margin-top: 4px; }
.re-nav { display: flex; align-items: center; gap: 14px; font-size: 13px; font-weight: 800; }
.re-nav button { background: #232938; border: 1px solid #323a4e; color: var(--text-main); border-radius: 8px; padding: 7px 16px; font-weight: 900; cursor: pointer; }
.re-nav button:disabled { opacity: 0.35; cursor: default; }
.re-side { display: flex; flex-direction: column; gap: 10px; overflow-y: auto; min-width: 0; }
.re-card { background: var(--panel-bg); border: 1px solid var(--border-color); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 6px; font-size: 12px; }
.re-card h3 { font-size: 14px; font-weight: 900; }
.re-own { background: #12151e; border: 1px solid #252b3b; border-radius: 8px; padding: 7px 9px; display: flex; flex-direction: column; gap: 2px; cursor: pointer; }
.re-own:hover { border-color: var(--accent-yellow); }
.re-own .l1 { display: flex; justify-content: space-between; font-weight: 800; }
.re-own .l2 { color: var(--text-muted); font-size: 11px; font-variant-numeric: tabular-nums; }
.re-empty { color: var(--text-muted); font-size: 11px; }
`;

export function initRealEstate(c) {
  ctx = { ...ctx, ...c };
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);

  const tab = document.createElement('button');
  tab.className = 'tab-btn re-tab'; tab.id = 'btnTabRealEstate'; tab.textContent = '🏠 부동산';
  tab.addEventListener('click', () => window.switchTab('realestate'));
  document.querySelector('.nav-tabs').appendChild(tab);            // initCashier 이후 호출 → 계산대 탭 옆에 붙음

  viewEl = document.createElement('div');
  viewEl.className = 'view-section'; viewEl.id = 'viewRealEstate';
  viewEl.innerHTML = `
    <div class="re-layout">
      <div class="re-book-wrap">
        <div class="re-book"><div class="re-page left" id="rePageL"></div><div class="re-spine"></div><div class="re-page right" id="rePageR"></div></div>
        <div class="re-nav"><button id="rePrev">◀ 이전 장</button><span id="reInfo"></span><button id="reNext">다음 장 ▶</button></div>
      </div>
      <div class="re-side" id="reSide">
        <div id="reHousingMount"></div>
        <div class="re-card"><h3>🏘️ 내 부동산</h3><div id="reOwned"></div></div>
        <div class="re-card"><h3>📊 부동산 시장</h3><div id="reMarket"></div></div>
      </div>
    </div>`;
  document.getElementById('viewFin').after(viewEl);
  elL = viewEl.querySelector('#rePageL'); elR = viewEl.querySelector('#rePageR'); elInfo = viewEl.querySelector('#reInfo');

  viewEl.querySelector('#rePrev').addEventListener('click', () => turn(-1));
  viewEl.querySelector('#reNext').addEventListener('click', () => turn(1));
  viewEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b) {
      const id = b.dataset.id;
      if (b.dataset.act === 'buy') buy(id);
      else if (b.dataset.act === 'sell') sell(id);
      else if (b.dataset.act === 'movein') ctx.moveIn(id);
      return;
    }
    const o = e.target.closest('[data-goto]');
    if (o) { const idx = CATALOG.findIndex(c => c.id === o.dataset.goto); spread = Math.floor(idx / 2); render(); }
  });
  ctx.mountHousing(viewEl.querySelector('#reHousingMount'));
  render();
}

const spreads = () => Math.ceil(CATALOG.length / 2);
function turn(dir) {
  const n = clamp(spread + dir, 0, spreads() - 1);
  if (n === spread) return;
  const page = dir > 0 ? elR : elL;
  page.classList.add(dir > 0 ? 'turn-out-r' : 'turn-out-l');
  ctx.playSound('paper');
  setTimeout(() => {
    spread = n; render();
    page.classList.remove('turn-out-r', 'turn-out-l');
    elL.classList.add('turn-in'); elR.classList.add('turn-in');
    setTimeout(() => { elL.classList.remove('turn-in'); elR.classList.remove('turn-in'); }, 240);
  }, 180);
}

function spark(hist) {
  const pts = hist.slice(-24), mn = Math.min(...pts), mx = Math.max(...pts), r = (mx - mn) || 1;
  const d = pts.map((v, i) => `${(i / Math.max(1, pts.length - 1)) * 220},${50 - ((v - mn) / r) * 42 - 4}`).join(' ');
  const col = pts[pts.length - 1] >= pts[0] ? '#dc2626' : '#2563eb';
  return `<svg viewBox="0 0 220 50" preserveAspectRatio="none" class="re-spark"><polyline points="${d}" fill="none" stroke="${col}" stroke-width="2"/></svg>`;
}

function pageHTML(c, no) {
  if (!c) return `<div class="re-blurb" style="margin:auto;">— 끝 —</div>`;
  const s = mk.prices[c.id], ch = (s.price / s.prev - 1) * 100, cum = (s.price / c.base - 1) * 100;
  const own = owned[c.id], resident = ctx.isResidence(c.id);
  const maint = Math.max(100, Math.round(s.price * c.maint));
  const yieldTxt = c.mode === 'RENTAL'
    ? `${won(Math.round(s.price * c.rent))} <span style="color:#64748b;font-weight:600;">(공실 시 0)</span>` : '없음 (시세차익형)';
  const cls = (v) => v >= 0 ? 'up' : 'down', sg = (v) => v >= 0 ? '+' : '';
  const cost = s.price + Math.round(s.price * ACQ_TAX);
  let actions = '';
  if (!own) actions = `<button class="re-btn buy" data-act="buy" data-id="${c.id}">매수 ${fmtBig(cost)}</button>`;
  else {
    const pl = s.price - Math.round(s.price * SELL_FEE) - own.unpaid - own.buyPrice;
    actions = `<button class="re-btn sell" data-act="sell" data-id="${c.id}">매도 (손익 ${sg(pl)}${fmtBig(pl)})</button>` +
      (c.residential ? (resident ? `<span class="re-resident">🏡 거주 중</span>` : `<button class="re-btn home" data-act="movein" data-id="${c.id}">🏡 입주하기</button>`) : '');
  }
  return `
    <div><span class="re-badge">${TYPE_ICON[c.type] || '🏠'} ${c.type}</span>
      <span class="re-badge ${c.mode === 'RENTAL' ? 'rent' : 'cap'}">${c.mode === 'RENTAL' ? '임대수익형' : '시세차익형'}</span>
      ${own ? '<span class="re-badge" style="background:#b45309;">보유 중</span>' : ''}</div>
    <div class="re-name">${c.name}</div>
    <div class="re-region">📍 ${c.region}</div>
    <div class="re-blurb">${c.blurb}</div>
    <div class="re-price">${won(s.price)}</div>
    <div class="re-chg ${cls(ch)}">전 턴 대비 ${sg(ch)}${ch.toFixed(2)}% · 최초 대비 ${sg(cum)}${cum.toFixed(1)}%</div>
    ${spark(s.hist)}
    <table class="re-table">
      <tr><td>턴당 유지비 (세금·관리비)</td><td>-${won(maint)}</td></tr>
      <tr><td>턴당 임대 수익</td><td>${resident ? '거주 중 (임대 없음)' : yieldTxt}</td></tr>
      <tr><td>매수 시 취득세 / 매도 시 중개</td><td>2% / 1%</td></tr>
      <tr><td>실거주</td><td>${c.residential ? '가능 (자가 주거 해금)' : '불가 (투자 전용)'}</td></tr>
    </table>
    <div class="re-actions">${actions}</div>
    <div class="re-pageno">— ${no} —</div>`;
}

export function render() {
  if (!elL) return;
  elL.innerHTML = pageHTML(CATALOG[spread * 2], spread * 2 + 1);
  elR.innerHTML = pageHTML(CATALOG[spread * 2 + 1], spread * 2 + 2);
  elInfo.textContent = `${spread + 1} / ${spreads()} 면`;
  viewEl.querySelector('#rePrev').disabled = spread === 0;
  viewEl.querySelector('#reNext').disabled = spread >= spreads() - 1;

  const ids = Object.keys(owned);
  viewEl.querySelector('#reOwned').innerHTML = ids.length ? ids.map(id => {
    const c = BY_ID[id], o = owned[id], p = mk.prices[id].price, pl = p - o.buyPrice;
    return `<div class="re-own" data-goto="${id}">
      <div class="l1"><span>${TYPE_ICON[c.type]} ${c.name}${ctx.isResidence(id) ? ' 🏡' : ''}</span><span>${fmtBig(p)}</span></div>
      <div class="l2">매입 ${fmtBig(o.buyPrice)} · 평가손익 <span style="color:${pl >= 0 ? '#ef4444' : '#3b82f6'}">${pl >= 0 ? '+' : ''}${fmtBig(pl)}</span>${o.unpaid > 0 ? ` · ⚠️체납 ${won(o.unpaid)}` : ''}</div></div>`;
  }).join('') : `<div class="re-empty">보유한 부동산이 없습니다. 책자를 넘겨 매물을 확인하세요.</div>`;

  const mood = mk.cycle > 0.008 ? '🔥 호황' : mk.cycle < -0.008 ? '🧊 침체' : '😐 보합';
  viewEl.querySelector('#reMarket').innerHTML =
    `거시 경기 <b>${mood}</b> (지수 ${(mk.cycle * 100).toFixed(2)}%)<br>보유 부동산 평가액 <b>${won(totalValue())}</b><br>` +
    `누적 임대수익 +${won(stats.rent)} · 누적 유지비 -${won(stats.maint)}<br>실현손익 ${stats.realized >= 0 ? '+' : ''}${won(stats.realized)}<br>` +
    `<span class="re-empty">※ 금리 인하 등 거시 이벤트에 완만하게 반응하며, 주식보다 변동성이 훨씬 낮습니다.</span>`;
}

// ------------------------------------------------------------------ 세이브
export const getSaveData = () => ({ mk, owned, stats, spread });
export function loadSaveData(d) {
  mk = freshMarket();
  if (d && d.mk && d.mk.prices) {
    mk.cycle = d.mk.cycle || 0;
    CATALOG.forEach(c => { const sp = d.mk.prices[c.id]; if (sp && sp.hist && sp.hist.length) mk.prices[c.id] = sp; });
  }
  owned = {};
  if (d && d.owned) Object.keys(d.owned).forEach(id => { if (BY_ID[id]) owned[id] = { buyPrice: 0, unpaid: 0, day: 0, ...d.owned[id] }; });
  stats = { rent: 0, maint: 0, realized: 0, turns: 0, ...((d && d.stats) || {}) };
  spread = clamp((d && d.spread) || 0, 0, spreads() - 1);
  render();
}