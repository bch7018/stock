// =============================================================================
// js/manager.js — 펀드 매니저 AI v2 (목표주가 예측 · 실시간 괴리율 매매 · 체결 대기열)
//  - 유형(riskType)별로 가상 계좌 1개. A-e / C-e 는 같은 계좌를 공유하고 총보수만 다름
//  - 가상 계좌는 플레이어 돈과 무관한 100만원짜리 장부 (NAV = 평가금액 / 1000좌)
//  - 숙련도(적중률 acc)는 플레이어 투자금(AUM)으로 결정되며 '턴 시작 시점'에만 반영
// =============================================================================
import * as DATA from './data.js';
const { FUND_STRATEGIES, MANAGER_TIERS, COMPANY_BLUEPRINTS } = DATA;

const START_CAPITAL = 1000000, NAV_UNITS = 1000;
const LIQ_RATIO = 0.1, MAX_LOG = 8;
const BORROW_FEE = 0.001;                       // 개인/일반 포지션 차입비
const HEDGE_BORROW_FEE = 0.004;                 // 헤지 가상계좌 전용 차입비
const BANKRUPT_RATIO = 0.05;                    // 계좌가 원금의 5% 미만이면 펀드 청산 → 신규 매니저 부임

// ---------------------------------------------------------------- 튜닝 상수
const CFG = {
  STABLE: { wNews: 0.45, wFin: 0.55, enter: 0.07,  cap: 0.15, sizeMult: 2.0, minW: 0.05 },
  GROWTH: { wNews: 0.55, wFin: 0.45, enter: 0.055, cap: 0.25, sizeMult: 3.0, minW: 0.08 },
  HEDGE:  { wNews: 0.70, wFin: 0.30, enter: 0.06,  slot: 0.10, marginCap: 0.40, invSlot: 0.20 }
};
const EXIT = 0.005;                         // 매수 청산 +0.5% 이하 / 숏 청산 -0.5% 이상
const DEFENSE_ON = -0.015, DEFENSE_OFF = -0.005;   // 시장 평균 기대수익률 대피 진입/해제(히스테리시스)
const COOLDOWN_TICKS = 10;                  // 청산 직후 재진입 대기(채터링 방지)
const FIN_NOISE = 0.045;                    // 재무 예측 오차 σ = FIN_NOISE × (1-acc)
const FIN_DEBT_W = 0.4, FIN_OP_W = 0.6;     // 재무 예측 = 부채비율 점수 / 영업이익 점수 가중합
const OP_PER_TURN = 0.055;                  // 16턴 전망 신호 → 1턴 변동률 환산 계수
const AFTER_PENALTY = 0.06;                 // 광기 캔들 직후 급락 패널티
const STABLE_MAX_DEBT = 1.0;                // 안정형: 업종 기준 부채배율 상한

// ---- 안정형 채권 이자 및 헤지 펀드 야수성/리스크 상수 ----
const BOND_RATE = { STABLE: 0.004, GROWTH: 0, HEDGE: 0 };   // 안정형 현금(채권) 턴당 0.4% 이자
const HEDGE_ACC_MULT = 0.78;                // 헤지 유효 적중률 보정 (과도한 정답 독점 완화)
const HEDGE_NEWS_SIGMA_MULT = 1.45;         // 헤지 1차 뉴스 해석 노이즈 배율
const HEDGE_INTERPRET_SD = 0.25;            // 헤지 2차 해석 편차(자기 확신 중심 정규분포 추가)
const HEDGE_TP_NOISE = 0.035;               // 헤지 목표가 자체 과신 노이즈 (±3.5%)
const HEDGE_AFTER_RATE = 0.35;              // 광기 후 폭락 확정 포착 확률 배율
const HEDGE_FILL_COST = 0.0015;             // 헤지 체결당 비용 (수수료 + 슬리피지)
const HEDGE_IMPULSE = 0.002;                // 틱당 충동 매매 확률
const HEDGE_PERF_FEE = 0.20;                // 헤지 전고점(HWM) 돌파 시 초과수익 20% 성과보수 차감

// ---- [패치4] 매니저 체결 대기열 / 뉴스 벡터 해석 상수 ----
const QUEUE_SIZE = 100, SLOT_MS = 40;
const QUEUE_PROFILE = {
  STABLE: { center: 60, sigma: 15 },
  GROWTH: { center: 50, sigma: 15 },
  HEDGE:  { center: 45, sigma: 18 }
};
const BASE_SIGMA = 0.9;
const NEWS_NORM = 0.15;

// 부채배율(= 부채비율 / 업종 기본 부채) → 아키타입 역산. drift 는 1턴 평균 기대 변동률
const ARCH = [
  { m: 0.78, drift: 0.006 },   // VALUE
  { m: 1.15, drift: 0.032 },   // GROWTH
  { m: 1.25, drift: 0.018 },   // TURNAROUND
  { m: 1.32, drift: -0.002 },  // VOLATILE
  { m: 1.48, drift: -0.012 }   // FADE
];

let getPrice = () => 0;
let getName = (id) => String(id);
let isMarketOpen = () => true;
let funds = [];
let feeFactor = {};
let hwm = {};                               // 펀드별 전고점(High-Water Mark) 기록용
let accts = {};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pct = (v) => `${Math.round(v * 100)}%`;
const pctS = (v) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`;
const gauss = () => clamp(Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()), -2, 2);
const newAcct = () => ({
  cash: START_CAPITAL, spot: {}, margin: [], log: [], brief: '첫 리밸런싱 대기 중…', appliedTier: 0, turns: 0, nextId: 1,
  day: 0, ids: [], base: {}, fin: {}, aft: {}, newsEff: {}, tp: {}, chg: {}, mktView: 0, reserve: 0.5,
  defense: false, ready: false, cool: {},
  pending: [], nextOrd: 1
});

// ---------------------------------------------------------------- 장부 계산
const mPnl = (p, px) => (p.side === 'LONG' ? px - p.entry : p.entry - px) * p.qty;
const mEquity = (p, px) => Math.max(0, p.margin + mPnl(p, px) - p.fees);

function equity(a) {
  let v = a.cash;
  for (const [id, s] of Object.entries(a.spot)) v += s.qty * getPrice(Number(id));
  a.margin.forEach(p => { v += mEquity(p, getPrice(p.assetId)); });
  (a.pending || []).forEach(o => { v += o.reserved || 0; });
  return v;
}

export function tierIndex(aum) {
  let idx = 0;
  MANAGER_TIERS.forEach((t, i) => { if (aum >= t.minAum) idx = i; });
  return idx;
}

// ---------------------------------------------------------------- 주문 헬퍼
function sellSpot(a, id, qty) {
  const s = a.spot[id]; if (!s) return;
  const q = Math.min(qty, s.qty);
  a.cash += q * getPrice(id);
  s.qty -= q;
  if (s.qty < 1e-6) delete a.spot[id];
}
function buySpot(a, id, value) {
  value = Math.min(value, a.cash);
  if (value <= 0) return;
  const q = value / getPrice(id);
  a.cash -= value;
  const s = a.spot[id] || (a.spot[id] = { qty: 0, avg: 0 });
  s.avg = (s.qty * s.avg + value) / (s.qty + q);
  s.qty += q;
}
const etfValue = (a) => (a.spot[100]?.qty || 0) * getPrice(100);

function openMargin(a, assetId, side, lev, marginAmt, why, acts) {
  marginAmt = Math.min(marginAmt, a.cash);
  if (marginAmt < 1000) return;
  const px = getPrice(assetId), notional = marginAmt * lev, qty = notional / px;
  a.cash -= marginAmt;
  a.margin.push({ id: a.nextId++, assetId, side, lev, qty, entry: px, margin: marginAmt, fees: 0, borrow: side === 'LONG' ? notional - marginAmt : notional });
  const inv = assetId === 101 ? '곱버스 ' : '';
  acts.push(`${why} → ${getName(assetId)} ${lev}배 ${inv}${side === 'LONG' ? '롱' : '숏'} 진입!`);
}
function closeMargin(a, p, why, acts) {
  const eq = mEquity(p, getPrice(p.assetId));
  a.cash += eq;
  a.margin = a.margin.filter(x => x !== p);
  const pl = (eq - p.margin) / p.margin;
  const text = `${getName(p.assetId)} ${p.lev}배 ${p.side === 'LONG' ? '롱' : '숏'} ${why} (${pl >= 0 ? '+' : ''}${(pl * 100).toFixed(1)}%)`;
  if (acts) acts.push(text);
  return text;
}

// ================================================================ [패치4] 매니저 체결 대기열
const rollSlot = (type) => {
  const { center, sigma } = QUEUE_PROFILE[type];
  return clamp(Math.round(center + sigma * gauss()), 1, QUEUE_SIZE);
};
function enqueue(type, a, o) {
  if (!a.pending) a.pending = [];
  const slot = rollSlot(type);
  a.pending.push({ id: a.nextOrd++, slot, fillAt: Date.now() + slot * SLOT_MS, refPx: getPrice(o.assetId), reserved: 0, ...o });
}
const isEntry = (o) => o.kind === 'SPOT_BUY' || o.kind === 'MARGIN_OPEN';
const hasPendingEntry = (a) => (a.pending || []).some(isEntry);
const hasPending = (a, kind, key) => (a.pending || []).some(o => o.kind === kind && o.key === key);

function queueSell(type, a, id, why, acts) {
  const s = a.spot[id];
  if (!s || hasPending(a, 'SPOT_SELL', id)) return false;
  enqueue(type, a, { kind: 'SPOT_SELL', assetId: id, key: id, qty: s.qty, why });
  acts.push(`${why} → ${getName(id)} 매도 주문 접수`);
  return true;
}
function queueBuy(type, a, id, value, why, acts) {
  value = Math.min(value, a.cash);
  if (value <= 0) return false;
  const eq = Math.max(1, equity(a));
  a.cash -= value;
  enqueue(type, a, { kind: 'SPOT_BUY', assetId: id, reserved: value, why });
  acts.push(`${why} → ${getName(id)} 매수 주문 접수 ${pct(value / eq)}`);
  return true;
}
function queueOpenMargin(type, a, assetId, side, lev, marginAmt, why, acts) {
  marginAmt = Math.min(marginAmt, a.cash);
  if (marginAmt < 1000) return false;
  a.cash -= marginAmt;
  enqueue(type, a, { kind: 'MARGIN_OPEN', assetId, side, lev, reserved: marginAmt, why });
  acts.push(`${why} → ${getName(assetId)} ${lev}배 ${assetId === 101 ? '곱버스 ' : ''}${side === 'LONG' ? '롱' : '숏'} 진입 주문 접수`);
  return true;
}
function queueCloseMargin(type, a, p, why, acts) {
  if (hasPending(a, 'MARGIN_CLOSE', p.id)) return false;
  enqueue(type, a, { kind: 'MARGIN_CLOSE', assetId: p.assetId, key: p.id, posId: p.id, why });
  acts.push(`${getName(p.assetId)} ${p.lev}배 ${p.side === 'LONG' ? '롱' : '숏'} ${why} → 청산 주문 접수`);
  return true;
}
function queueFund(type, a, need, acts) {
  const s = a.spot[100];
  if (!s || hasPending(a, 'SPOT_SELL', 100)) return false;
  const qty = Math.min(s.qty, (need / getPrice(100)) * 1.0000001);
  enqueue(type, a, { kind: 'SPOT_SELL', assetId: 100, key: 100, qty, why: '진입 자금 확보' });
  acts.push('진입 자금 확보 → 마켓16 매도 주문 접수');
  return true;
}

function fillOrder(a, o) {
  a.pending = (a.pending || []).filter(x => x !== o);
  const px = getPrice(o.assetId), name = getName(o.assetId), acts = [];
  if (!(px > 0)) { a.cash += o.reserved || 0; return; }
  const slip = o.refPx > 0 ? pctS(px / o.refPx - 1) : '+0.0%';
  let notional = 0;

  if (o.kind === 'SPOT_BUY') {
    notional = o.reserved;
    a.cash += o.reserved;
    buySpot(a, o.assetId, o.reserved);
    acts.push(`${o.why} → ${name} 매수 체결 (주문 대비 ${slip})`);
  } else if (o.kind === 'SPOT_SELL') {
    const s = a.spot[o.assetId]; if (!s) return;
    notional = Math.min(o.qty, s.qty) * px;
    const pl = px / s.avg - 1;
    sellSpot(a, o.assetId, o.qty);
    acts.push(`${o.why} → ${name} 매도 체결 (수익 ${pctS(pl)}, 주문 대비 ${slip})`);
  } else if (o.kind === 'MARGIN_OPEN') {
    notional = o.reserved * o.lev;
    a.cash += o.reserved;
    openMargin(a, o.assetId, o.side, o.lev, o.reserved, `${o.why} · 체결 괴리 ${slip}`, acts);
  } else if (o.kind === 'MARGIN_CLOSE') {
    const p = a.margin.find(x => x.id === o.posId); if (!p) return;
    notional = p.qty * px;
    closeMargin(a, p, `${o.why} 청산 체결(주문 대비 ${slip})`, acts);
  }

  // 헤지 가상계좌: 체결 정산 직후 거래대금 비례 수수료·슬리피지 차감
  if (a === accts.HEDGE && notional > 0) {
    a.cash = Math.max(0, a.cash - notional * HEDGE_FILL_COST);
  }

  if (acts.length) record(a, acts, 'fill');
}

function cancelPending(a, reason, silent = false) {
  if (!a.pending || !a.pending.length) return;
  a.pending.forEach(o => { a.cash += o.reserved || 0; });
  const n = a.pending.length;
  a.pending = [];
  if (!silent) record(a, [`${reason}: 미체결 주문 ${n}건 취소`], 'cancel');
}
export function cancelAllPending(reason = '장 마감') { Object.values(accts).forEach(a => cancelPending(a, reason)); }

export function processQueue() {
  const open = isMarketOpen(), now = Date.now();
  for (const a of Object.values(accts)) {
    if (!a.pending || !a.pending.length) continue;
    if (!open) { cancelPending(a, '휴장'); continue; }
    a.pending.filter(o => o.fillAt <= now).sort((x, y) => x.fillAt - y.fillAt).forEach(o => fillOrder(a, o));
  }
}

function record(a, acts, kind) {
  a.brief = acts.slice(0, 3).join(' / ');
  a.log.unshift({ day: a.day, kind, text: a.brief });
  if (a.log.length > MAX_LOG) a.log.length = MAX_LOG;
}

// ---------------------------------------------------------------- 유관 기업 그래프 (블라인드 오답 후보용)
let REL = null;
const grams = (s) => {
  const t = String(s).replace(/[\s·,.()\-]/g, ''), set = new Set();
  for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2));
  return set;
};
const jaccard = (A, B) => { let n = 0; A.forEach(x => { if (B.has(x)) n++; }); return n / Math.max(1, A.size + B.size - n); };
function buildRel() {
  const bps = COMPANY_BLUEPRINTS, link = {};
  (DATA.SECTOR_THEME_NEWS || []).forEach(t => t.companyIds.forEach(x => t.companyIds.forEach(y => {
    if (x === y) return;
    link[x] = link[x] || {}; link[x][y] = (link[x][y] || 0) + 1;
  })));
  const info = {};
  bps.forEach(b => { info[b.id] = { sec: grams(b.sector), pro: grams(b.profile), tok: new Set(b.sector.split(/[\s·]+/).filter(w => w.length >= 2)) }; });
  REL = {};
  bps.forEach(a => {
    REL[a.id] = bps.filter(b => b.id !== a.id).map(b => {
      let tokOv = 0; info[a.id].tok.forEach(w => { if (info[b.id].tok.has(w)) tokOv++; });
      const score = 3 * ((link[a.id] || {})[b.id] || 0) + 2 * tokOv
        + 4 * jaccard(info[a.id].sec, info[b.id].sec) + 2 * jaccard(info[a.id].pro, info[b.id].pro);
      return { id: b.id, score };
    }).sort((x, y) => y.score - x.score);
  });
}
function pickDecoys(truth) {
  if (!REL) buildRel();
  const pool = (REL[truth] || []).slice(0, 4).map(x => x.id), wts = [4, 3, 2, 1], out = [];
  while (out.length < 2 && pool.length) {
    const ws = pool.map((_, i) => wts[i]);
    let r = Math.random() * ws.reduce((s, v) => s + v, 0), k = 0;
    for (; k < pool.length; k++) { r -= ws[k]; if (r <= 0) break; }
    out.push(pool.splice(Math.min(k, pool.length - 1), 1)[0]);
  }
  return out;
}

// ---------------------------------------------------------------- ① 재무제표 역산 (1일 1회, 기업당 2연산)
function nearestArch(m) {
  return ARCH.reduce((best, x) => (Math.abs(x.m - m) < Math.abs(best.m - m) ? x : best), ARCH[0]);
}
function computeFin(a, state, acc) {
  const sigma = FIN_NOISE * (1 - acc);
  a.fin = {};
  state.companies.forEach(c => {
    const f = c.financials;
    if (!f || !f.rev || !f.op) { a.fin[c.id] = { mult: 99, debt: 0, op: 0, v: 0 }; return; }
    const mult = f.debtRatio / Math.max(1, c.baseDebt);
    const debt = nearestArch(mult).drift + gauss() * sigma;
    const s1 = ((f.rev[3] / Math.max(1, f.rev[2])) - 1 - 0.04) / 0.42;
    const s2 = ((f.rev[1] / Math.max(1, f.rev[0])) - 1 - 0.01) / 0.22;
    const est = clamp(0.75 * s1 + 0.25 * s2, -0.6, 0.6);
    const mt = f.op[3] / Math.max(1, f.rev[3]) - f.op[2] / Math.max(1, f.rev[2]);
    const op = est * OP_PER_TURN + clamp(mt * 0.3, -0.01, 0.01) + gauss() * sigma;
    a.fin[c.id] = { mult, debt, op, v: FIN_DEBT_W * debt + FIN_OP_W * op };
  });
}

// ---------------------------------------------------------------- ② 뉴스 3단계 추적 (뉴스 교체 시)
const newsKey = (n) => `${n.day}|${n.phase}|${n.title}`;
function newsMagnitude(n) {
  const h = Math.max(1, n.horizon || 1);
  if (n.mad) return 0.18 / h;                                   // 광기 평균 18% 반영
  if (n.strength >= 0.8) return n.isTheme ? 0.08 : (n.dir > 0 ? 0.10 : 0.12);
  return clamp(n.strength, 0.005, 0.15) / h;
}
function newsVector(n) {
  if (!n.dir || !(n.strength > 0)) return 0;
  return clamp((n.dir * newsMagnitude(n)) / NEWS_NORM, -1, 1);
}
function interpretNews(n, acc, type) {
  const V = newsVector(n);
  if (V === 0) return [];
  const sigma = BASE_SIGMA * (1 - acc) * (type === 'HEDGE' ? HEDGE_NEWS_SIGMA_MULT : 1);
  let Vhat = clamp(V + gauss() * sigma, -1, 1);

  // 헤지는 1차 해석치를 중심으로 한 번 더 자기 확신(정규분포) 편차를 얹음
  if (type === 'HEDGE') {
    Vhat = clamp(Vhat + gauss() * HEDGE_INTERPRET_SD, -1, 1);
  }

  const mag = Vhat * NEWS_NORM;
  if (n.companyId >= 0 && !n.isTheme) return [[n.companyId, mag]];
  const out = [];
  (n.targets || []).forEach(t => {
    const [d1, d2] = pickDecoys(t);
    const slots = Math.random() < acc
      ? [[t, 0.6], [d1, 0.3], [d2, 0.1]]
      : Math.random() < 0.75 ? [[d1, 0.6], [t, 0.3], [d2, 0.1]] : [[d1, 0.6], [d2, 0.3], [t, 0.1]];
    slots.forEach(([id, w]) => { if (id !== undefined) out.push([id, mag * w]); });
  });
  return out;
}
function ingestNews(a, list, acc, type) {
  let added = 0;
  for (const n of list || []) {
    const key = newsKey(n);
    if (key in a.newsEff) continue;
    a.newsEff[key] = interpretNews(n, acc, type);
    if (a.newsEff[key].length) added++;
  }
  return added;
}

// ---------------------------------------------------------------- ③ 단일 최종 예상 주가
function buildTargets(type, a) {
  const W = CFG[type], newsSum = {};
  Object.values(a.newsEff).forEach(effs => effs.forEach(([id, d]) => { newsSum[id] = (newsSum[id] || 0) + d; }));
  a.tp = {}; a.chg = {};
  let sum = 0, n = 0;
  for (const id of a.ids) {
    const base = a.base[id]; if (!base) continue;
    const fin = a.fin[id]?.v || 0;
    const news = clamp(newsSum[id] || 0, -0.25, 0.25);
    const special = a.aft[id] ? -AFTER_PENALTY * a.aft[id] : 0;  // 광기 크기에 비례한 하락 기대
    let chg = clamp(fin * W.wFin + news * W.wNews + special, -0.3, 0.3);
    if (type === 'HEDGE') chg = clamp(chg + gauss() * HEDGE_TP_NOISE, -0.3, 0.3);
    a.chg[id] = chg;
    a.tp[id] = Math.round(base * (1 + chg));
    sum += chg; n++;
  }
  a.mktView = n ? sum / n : 0;
  if (type === 'STABLE') a.reserve = a.mktView >= 0.01 ? 0.4 : a.mktView <= -0.01 ? 0.6 : 0.5;
}
function summarize(type, a, kind, newCount) {
  const ranked = a.ids.filter(id => a.chg[id] !== undefined).sort((x, y) => a.chg[y] - a.chg[x]);
  const top = ranked[0], bot = ranked[ranked.length - 1], parts = [];
  if (type === 'STABLE') parts.push(`현금(채권) ${pct(a.reserve)} 유지`);
  if (top !== undefined && a.chg[top] > 0.01) parts.push(`유망 ${getName(top)} ${pctS(a.chg[top])}`);
  if (bot !== undefined && a.chg[bot] < -0.01) parts.push(`경계 ${getName(bot)} ${pctS(a.chg[bot])}`);
  if (!parts.length) parts.push('뚜렷한 시그널 없음');
  record(a, [`${kind === 'mid' ? `속보 ${newCount}건 반영` : '목표주가 갱신'} · ${parts.join(' · ')}`], kind);
}

// ---------------------------------------------------------------- ④ 매초 매매 (잔여 기대수익률 기준)
const eligibleStable = (a, id) => (a.fin[id]?.mult ?? 99) <= STABLE_MAX_DEBT;

function enterSpot(type, a, cfg, id, e, acts) {
  const eq = equity(a), reserveCash = (type === 'STABLE' ? a.reserve : 0.03) * eq;
  const w = clamp(e * cfg.sizeMult, cfg.minW, cfg.cap);
  const cashAvail = a.cash - reserveCash;
  const want = Math.min(w * eq, cashAvail + etfValue(a));
  if (want < eq * 0.02) return false;
  if (cashAvail < want - 1) { queueFund(type, a, want - cashAvail, acts); return true; }
  return queueBuy(type, a, id, want, `재무·첩보 저평가(${pctS(e)})`, acts);
}

function spotTrade(type, a, cfg, er, acts) {
  for (const idStr of Object.keys(a.spot)) {
    const id = Number(idStr); if (id === 100) continue;
    const e = er[id], bad = type === 'STABLE' && !eligibleStable(a, id);
    if (e === undefined || e <= EXIT || bad) {
      const why = e === undefined ? '시그널 소멸'
        : e > EXIT ? '부채비율 경고'
        : e >= -EXIT ? '목표가 도달 익절(+0.5% 이내)' : `예상 하향 손절(${pctS(e)})`;
      if (queueSell(type, a, id, why, acts) && (e === undefined || Math.abs(e) < cfg.enter)) a.cool[id] = COOLDOWN_TICKS;
    }
  }
  if (hasPendingEntry(a)) return;
  const cands = a.ids.filter(id => er[id] !== undefined && er[id] >= cfg.enter && !a.cool[id] && !a.spot[id]
      && !hasPending(a, 'SPOT_SELL', id) && (type !== 'STABLE' || eligibleStable(a, id)))
    .sort((x, y) => er[y] - er[x]);
  for (const id of cands) { if (enterSpot(type, a, cfg, id, er[id], acts)) break; }
}

function hedgeTrade(type, a, cfg, er, mktEr, acts) {
  const eq = equity(a);
  [...a.margin].forEach(p => {
    if (p.assetId === 101) return;
    const e = er[p.assetId];
    if (e === undefined) { queueCloseMargin(type, a, p, '시그널 소멸 청산', acts); return; }
    if (p.side === 'LONG' && e <= EXIT) {
      if (queueCloseMargin(type, a, p, e >= -EXIT ? '목표가 도달 익절(+0.5% 이내)' : `예상 하향 손절(${pctS(e)})`, acts) && Math.abs(e) < cfg.enter) a.cool[p.assetId] = COOLDOWN_TICKS;
    } else if (p.side === 'SHORT' && e >= -EXIT) {
      if (queueCloseMargin(type, a, p, e <= EXIT ? '목표가 도달 익절(-0.5% 이내)' : `예상 상향 손절(${pctS(e)})`, acts) && Math.abs(e) < cfg.enter) a.cool[p.assetId] = COOLDOWN_TICKS;
    }
  });
  const inv = a.margin.find(p => p.assetId === 101);
  if (!a.defense && inv) queueCloseMargin(type, a, inv, '시장 안정 → 인버스 해제', acts);
  if (hasPendingEntry(a)) return;

  if (a.defense && !inv) {
    const amt = eq * cfg.invSlot;
    if (a.cash < amt) { queueFund(type, a, amt - a.cash, acts); return; }
    queueOpenMargin(type, a, 101, 'LONG', 3, amt, `시장 전반 하락 예측(${pctS(mktEr)})`, acts);
    return;
  }

  let entered = false;
  const cands = a.ids.filter(id => er[id] !== undefined && Math.abs(er[id]) >= cfg.enter && !a.cool[id]
      && !a.margin.some(p => p.assetId === id) && !(a.pending || []).some(o => o.kind === 'MARGIN_CLOSE' && o.assetId === id))
    .sort((x, y) => Math.abs(er[y]) - Math.abs(er[x]));

  for (const id of cands) {
    const used = a.margin.filter(p => p.assetId !== 101).reduce((s, p) => s + p.margin, 0);
    if (used + eq * cfg.slot > eq * cfg.marginCap) continue;
    const e = er[id], m = Math.abs(e);

    // 시그널 크기만으로 5배 안 걸리게 제한 + 가끔 객기 레버리지 추가
    let lev = m >= 0.09 ? 3 : 2;
    if (m >= 0.12 && Math.random() < 0.35) lev = 5;
    if (Math.random() < 0.08) lev = Math.min(5, lev + 1 + (Math.random() < 0.5 ? 1 : 0));

    const amt = Math.min(eq * cfg.slot, a.cash + etfValue(a));
    if (amt < 1000) continue;
    if (a.cash < amt - 1) { queueFund(type, a, amt - a.cash, acts); entered = true; break; }
    const why = e > 0 ? `재무·첩보 저평가(${pctS(e)})` : (a.aft[id] ? `광기 후 폭락 노림수(${pctS(e)})` : `재무·첩보 고평가(${pctS(e)})`);
    if (queueOpenMargin(type, a, id, e > 0 ? 'LONG' : 'SHORT', lev, amt, why, acts)) entered = true;
    break;
  }

  // 충동 매매 (야수 플레이 → 가끔 박살 연출)
  if (!entered && !hasPendingEntry(a) && Math.random() < HEDGE_IMPULSE && a.margin.length < 3) {
    const id = a.ids[Math.floor(Math.random() * a.ids.length)];
    if (id !== undefined && !a.margin.some(p => p.assetId === id)) {
      const side = Math.random() < 0.5 ? 'LONG' : 'SHORT';
      const amt = Math.min(eq * cfg.slot, a.cash);
      queueOpenMargin(type, a, id, side, Math.random() < 0.5 ? 5 : 3, amt, '감(感) 충동 매매', acts);
    }
  }
}

function parkIdle(type, a, mktEr, wasDef, acts) {
  const eq = equity(a); if (eq <= 0) return;
  if (a.defense) {
    if (a.spot[100]) queueSell(type, a, 100, `시장 전반 하락 예측(${pctS(mktEr)}) 현금 대피`, acts);
    return;
  }
  if (wasDef && type !== 'HEDGE') acts.push(`시장 안정 회복(${pctS(mktEr)}) → 마켓16 복귀`);
  if (hasPendingEntry(a)) return;
  const reserve = type === 'STABLE' ? a.reserve : 0.03;
  const idle = a.cash - reserve * eq;
  if (idle > eq * 0.02) queueBuy(type, a, 100, idle, '유휴 자금 마켓16 대기', acts);
  else if (idle < -eq * 0.02) queueFund(type, a, -idle, acts);
}

function tradeTick(type, a) {
  const cfg = CFG[type], acts = [];
  Object.keys(a.cool).forEach(k => { if (--a.cool[k] <= 0) delete a.cool[k]; });
  const er = {};
  let sum = 0, n = 0;
  for (const id of a.ids) {
    const px = getPrice(id), tp = a.tp[id];
    if (px > 0 && tp) { er[id] = (tp - px) / px; sum += er[id]; n++; }
  }
  if (!n) return;
  const mktEr = sum / n, wasDef = a.defense;
  if (!a.defense && mktEr < DEFENSE_ON) a.defense = true;
  else if (a.defense && mktEr > DEFENSE_OFF) a.defense = false;

  if (type === 'HEDGE') hedgeTrade(type, a, cfg, er, mktEr, acts);
  else spotTrade(type, a, cfg, er, acts);
  parkIdle(type, a, mktEr, wasDef, acts);
  if (acts.length) record(a, acts, 'tick');
}

// ---------------------------------------------------------------- 진입점
export function init(defs, opts = {}) {
  funds = defs;
  if (opts.getPrice) getPrice = opts.getPrice;
  if (opts.getName) getName = opts.getName;
  if (opts.isMarketOpen) isMarketOpen = opts.isMarketOpen;
  Object.keys(FUND_STRATEGIES).forEach(k => { if (!accts[k]) accts[k] = newAcct(); });
  defs.forEach(f => {
    if (!(f.id in feeFactor)) feeFactor[f.id] = 1;
    if (!(f.id in hwm)) hwm[f.id] = 1000;
  });
}

export const isStarted = () => Object.values(accts).some(a => a.turns > 0);

function resetBankrupt(type, state) {
  const old = accts[type];
  const navs = funds.filter(f => f.riskType === type).map(f => [f.id, getFundNav(f.id)]);
  const fresh = newAcct();
  fresh.turns = old.turns; fresh.log = old.log; fresh.day = state.day;
  accts[type] = fresh;
  navs.forEach(([id, nav]) => {
    feeFactor[id] = (Number.isFinite(nav) && nav >= 1 ? nav : 1) / (START_CAPITAL / NAV_UNITS);
    hwm[id] = Math.max(1000, nav || 1000);
  });
  const text = '🔄 펀드 청산 · 신규 매니저 부임 (원금 100만 원 재출발, 기준가 승계)';
  fresh.brief = text;
  fresh.log.unshift({ day: state.day, kind: 'reset', text });
  if (fresh.log.length > MAX_LOG) fresh.log.length = MAX_LOG;
  return fresh;
}

// 안정형 펀드 주기적 기준가 리셋 (1,000원 복귀 후 좌수 배수 반환)
export function rebaseFund(fundId) {
  const nav = getFundNav(fundId);
  if (!(nav > 1000)) return 1;
  feeFactor[fundId] *= (1000 / nav);
  hwm[fundId] = 1000;
  return nav / 1000;
}

export function onTurnStart(state) {
  for (const type of Object.keys(accts)) {
    let a = accts[type];
    cancelPending(a, '', true);
    if (a.turns > 0) {
      const eq0 = equity(a);
      if (!Number.isFinite(eq0) || eq0 < START_CAPITAL * BANKRUPT_RATIO) a = resetBankrupt(type, state);
    }
    if (a.turns > 0) {
      // 안정형 현금(채권 비중) 이자 지급
      if (BOND_RATE[type]) a.cash += a.cash * BOND_RATE[type];

      const bf = type === 'HEDGE' ? HEDGE_BORROW_FEE : BORROW_FEE;
      a.margin.forEach(p => { p.fees += p.borrow * bf; });

      funds.filter(f => f.riskType === type).forEach(f => {
        feeFactor[f.id] *= (1 - f.turnFee);

        // 헤지 펀드: 전고점(HWM) 돌파 시 초과수익의 20% 성과보수 차감
        if (type === 'HEDGE') {
          const curNav = getFundNav(f.id);
          const peak = hwm[f.id] || 1000;
          if (curNav > peak) {
            const gain = curNav - peak;
            const targetNav = curNav - gain * HEDGE_PERF_FEE;
            feeFactor[f.id] *= (targetNav / curNav);
            hwm[f.id] = getFundNav(f.id);
          }
        }
      });
    }
    a.appliedTier = tierIndex(state.aum?.[type] || 0);
    const acc = MANAGER_TIERS[a.appliedTier].acc;
    const accEff = type === 'HEDGE' ? acc * HEDGE_ACC_MULT : acc;

    a.day = state.day;
    a.ids = state.companies.map(c => c.id);
    a.base = {}; a.cool = {}; a.aft = {}; a.newsEff = {};
    state.companies.forEach(c => { a.base[c.id] = getPrice(c.id); });
    if (type === 'HEDGE') {
      state.companies.forEach(c => {
        const last = c.pastCandles[c.pastCandles.length - 1];
        if (last && last.isMadness && last.ret >= 0.10 && Math.random() < acc * HEDGE_AFTER_RATE) {
          a.aft[c.id] = Math.min(1, last.ret / 0.18);
        }
      });
    }
    computeFin(a, state, accEff);
    ingestNews(a, state.news, accEff, type);
    buildTargets(type, a);
    a.ready = true;
    summarize(type, a, 'open', 0);
    a.turns++;
  }
}

// 장중 속보 — 모든 유형이 뉴스 캐시·목표가를 갱신 (실제 매매는 onTick)
export function onMidNews(state) {
  for (const type of Object.keys(accts)) {
    const a = accts[type];
    if (a.turns <= 0 || !a.ready) continue;
    const rawAcc = MANAGER_TIERS[a.appliedTier].acc;
    const accEff = type === 'HEDGE' ? rawAcc * HEDGE_ACC_MULT : rawAcc;
    const added = ingestNews(a, state.news, accEff, type);
    if (!added) continue;
    buildTargets(type, a);
    summarize(type, a, 'mid', added);
  }
}

// 매초 호출 — 강제청산 감시 + 목표가 괴리율 매매
export function onTick() {
  processQueue();
  for (const [type, a] of Object.entries(accts)) {
    [...a.margin].forEach(p => {
      if (mEquity(p, getPrice(p.assetId)) <= p.margin * LIQ_RATIO) {
        const text = closeMargin(a, p, '💥 강제청산');
        a.brief = text;
        a.log.unshift({ day: '-', kind: 'liq', text });
        if (a.log.length > MAX_LOG) a.log.length = MAX_LOG;
      }
    });
    if (!a.ready || a.turns <= 0 || !isMarketOpen()) continue;
    tradeTick(type, a);
  }
}

export function applyReverseSplit(assetId, n) {
  for (const a of Object.values(accts)) {
    const s = a.spot[assetId];
    if (s) { s.qty /= n; s.avg *= n; }
    a.margin.forEach(p => { if (p.assetId === assetId) { p.qty /= n; p.entry *= n; } });
  }
}

export function getFundNav(fundId) {
  const f = funds.find(x => x.id === fundId);
  if (!f) return 1000;
  const gross = equity(accts[f.riskType]) / NAV_UNITS;
  return Math.max(1, Math.round(gross * feeFactor[fundId] * 100) / 100);
}

export function getManagerInfo(type, aum) {
  const a = accts[type], st = FUND_STRATEGIES[type];
  const idx = tierIndex(aum), next = MANAGER_TIERS[idx + 1];
  const eq = Math.max(1, equity(a));
  const parts = Object.entries(a.spot)
    .map(([id, s]) => ({ id: Number(id), w: (s.qty * getPrice(Number(id))) / eq }))
    .sort((x, y) => y.w - x.w).slice(0, 3)
    .map(x => `${getName(x.id)} ${pct(x.w)}`);
  a.margin.forEach(p => {
    const px = getPrice(p.assetId);
    parts.push(`${getName(p.assetId)} ${p.lev}배 ${p.side === 'LONG' ? '롱' : '숏'} (${(mPnl(p, px) / p.margin * 100 >= 0 ? '+' : '')}${(mPnl(p, px) / p.margin * 100).toFixed(0)}%)`);
  });
  parts.push(`현금 ${pct(a.cash / eq)}`);
  if ((a.pending || []).length) parts.push(`⏳ 체결 대기 ${a.pending.length}건`);
  if (a.defense) parts.push('🛡 대피 모드');
  return {
    manager: st.manager, tags: st.tags,
    tier: MANAGER_TIERS[idx], appliedTier: MANAGER_TIERS[a.appliedTier],
    pendingChange: idx !== a.appliedTier,
    nextTier: next || null, toNext: next ? Math.max(0, next.minAum - aum) : 0,
    brief: a.brief, positions: parts.join(' · '), log: a.log
  };
}

export const getSaveData = () => ({
  accts: Object.fromEntries(Object.entries(accts).map(([k, a]) => [k, {
    ...a, pending: (a.pending || []).map(o => ({ ...o, remainMs: Math.max(0, o.fillAt - Date.now()) }))
  }])),
  feeFactor,
  hwm
});

export function loadSaveData(d) {
  if (!d) return;
  if (d.accts) Object.keys(d.accts).forEach(k => {
    const merged = { ...newAcct(), ...d.accts[k] };
    delete merged.read;
    merged.pending = (merged.pending || []).map(o => ({ ...o, fillAt: Date.now() + (o.remainMs || 0) }));
    merged.nextOrd = merged.nextOrd || 1;
    accts[k] = merged;
  });
  if (d.feeFactor) Object.assign(feeFactor, d.feeFactor);
  if (d.hwm) Object.assign(hwm, d.hwm);
}

export function alignFund(fundId, nav) {
  const f = funds.find(x => x.id === fundId);
  if (!f || !nav) return;
  feeFactor[fundId] = nav / (equity(accts[f.riskType]) / NAV_UNITS);
  hwm[fundId] = Math.max(1000, nav);
}