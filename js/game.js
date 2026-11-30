import * as DATA from './data.js';
import { initCashier } from './cashier.js';
import { initMart } from './mart.js';
import * as Manager from './manager.js';
import { initUpgrades, martMult, martComboTimeout, martComboMax, quickPlaceUnlocked, getUpgradeLevels, setUpgradeLevels } from './upgrades.js';
import * as Housing from './housing.js';
import * as RealEstate from './realestate.js';
import * as Lottery from './lottery.js';
import * as Bonds from './bonds.js';
import { initSpaces } from './spaces.js';
const { COMPANY_BLUEPRINTS, GENERIC_BLIND_NEWS, PRODUCTS } = DATA;
const SECTOR_THEME_NEWS = DATA.SECTOR_THEME_NEWS || [];

  // =========================================================================
  // 1. Web Audio API 효과음
  // =========================================================================
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  function playSound(type) {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;

    if (type === 'paper') {
      const bufferSize = audioCtx.sampleRate * 0.16;
      const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (audioCtx.sampleRate * 0.045));
      }
      const noise = audioCtx.createBufferSource();
      noise.buffer = buffer;

      const filter = audioCtx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(3200, now + 0.14);

      const gain = audioCtx.createGain();
      gain.gain.setValueAtTime(0.35, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.16);

      noise.connect(filter); filter.connect(gain); gain.connect(audioCtx.destination);
      noise.start(now);
      return;
    }

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    if (type === 'select') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.connect(gain); gain.connect(audioCtx.destination);
      osc.start(now); osc.stop(now + 0.05);
    } else if (type === 'place') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(300, now);
      osc.frequency.exponentialRampToValueAtTime(550, now + 0.08);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.08);
      osc.connect(gain); gain.connect(audioCtx.destination);
      osc.start(now); osc.stop(now + 0.08);
    } else if (type === 'trade') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(880, now + 0.06);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain); gain.connect(audioCtx.destination);
      osc.start(now); osc.stop(now + 0.16);
    } else if (type === 'news') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.setValueAtTime(1174.66, now + 0.07);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(gain); gain.connect(audioCtx.destination);
      osc.start(now); osc.stop(now + 0.2);
    } else if (type === 'line' || type === 'triple') {
      const freqs = type === 'triple'
        ? [523.25, 659.25, 783.99, 1046.50, 1318.51]
        : [523.25, 659.25, 783.99];
      freqs.forEach((f, i) => {
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = type === 'triple' ? 'sine' : 'triangle';
        o.frequency.setValueAtTime(f, now + i * 0.045);
        g.gain.setValueAtTime(0.13, now + i * 0.045);
        g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.045 + 0.35);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(now + i * 0.045); o.stop(now + i * 0.045 + 0.35);
      });
    }
  }

  // =========================================================================
  // 2. 뉴스 타이틀 포맷터
  // =========================================================================
  function newsTitle(n) {
    const prefix = n.isBreaking ? '🔴 [속보] ' : '';
    const compTag = (n.companyId >= 0 && !n.isTheme) ? `[${companies[n.companyId].name}] ` : '';
    return `${prefix}${compTag}${n.title}`;
  }

  // =========================================================================
  // 3. 슬라이딩 윈도우 & 멀티 타임프레임 줌
  // =========================================================================
  const INITIAL_PAST_DAYS = 10;
  const FUTURE_WINDOW_SIZE = 16;
  const MAX_HISTORY_CANDLES = 60;
  const ARCHETYPES = ["GROWTH", "TURNAROUND", "FADE", "VOLATILE", "VALUE"];

  // ---- 가격제한폭: 전일 종가(= 당일 시가) 대비 ±30% 안전망 ----
  const LIMIT_RATE = 0.30, PRICE_FLOOR = 1000;
  const limitBand = (ref) => ({
    hi: Math.floor((ref * (1 + LIMIT_RATE)) / 10) * 10,
    lo: Math.max(PRICE_FLOOR, Math.ceil((ref * (1 - LIMIT_RATE)) / 10) * 10)
  });
  const clampLimit = (p, ref) => { const b = limitBand(ref); return Math.min(b.hi, Math.max(b.lo, p)); };

  // ---- 광기 발생 확률 (종가·다음 턴 주가와 무관하게 장중 세부 파동만 요동) ----
  const MADNESS_NATURAL = 0.012, MADNESS_NEWS_SHARE = 0.016;

  const TIMEFRAMES = ["2S", "10S", "1D", "5D"];
  let chartTimeframe = "2S";

  let companies = [];
  let currentDay = INITIAL_PAST_DAYS + 1;
  let secondsLeft = 60;
  let midNewsTriggered = false;
  let breakNewsTriggered = false;
  let phase = 'market';
  const MARKET_SECS = 60, BREAK_SECS = 60;
  let selectedCompanyId = 0;
  let dossierSelectedId = "NEWS_TODAY";
  let balance = 10000;
  let holdings = {};
  let dailyEightNews = [];

  function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function createNewsDeck(pool) {
    let deck = shuffleArray(pool);
    let idx = 0;
    return () => {
      if (idx >= deck.length) {
        deck = shuffleArray(pool);
        idx = 0;
      }
      return deck[idx++];
    };
  }

  const mildUpDeck = createNewsDeck(GENERIC_BLIND_NEWS.MILD_UP);
  const mildDownDeck = createNewsDeck(GENERIC_BLIND_NEWS.MILD_DOWN);
  const flatDeck = createNewsDeck(GENERIC_BLIND_NEWS.FLAT);
  const sectorThemeDeck = SECTOR_THEME_NEWS.length ? createNewsDeck(SECTOR_THEME_NEWS) : null;

  // =========================================================================
  // 3-A. 36턴(1년) 단위 국가 기대 성장률 사이클 (범위: -0.5% ~ +1.0%, 기댓값: +0.25%)
  // =========================================================================
  const MACRO_CYCLE_TURNS = 36;
  const macroGrowthByYear = {};

  function getMacroGrowth(turnNumber) {
    const yearIdx = Math.floor((turnNumber - 1) / MACRO_CYCLE_TURNS);
    if (macroGrowthByYear[yearIdx] === undefined) {
      const g = -0.005 + Math.random() * 0.015;
      macroGrowthByYear[yearIdx] = Math.round(g * 10000) / 10000;
    }
    return macroGrowthByYear[yearIdx];
  }

  function generateSingleCandle(comp, prevClose, turnNumber, isCompletedPast = false) {
    const macroG = getMacroGrowth(turnNumber);

    comp.regimeTurnsLeft--;
    if (comp.regimeTurnsLeft <= 0) {
      comp.archetype = ARCHETYPES[Math.floor(Math.random() * ARCHETYPES.length)];
      comp.regimeTurnsLeft = 6 + Math.floor(Math.random() * 7);
      comp.regimeStep = 0;
    }
    comp.regimeStep++;

    // 광기 여부는 다음 턴 주가나 직전 광기 여부와 무관하게 독립 확률로 결정
    const isMadness = Math.random() < MADNESS_NATURAL;

    // 종가(targetClose)는 원래의 정상 시장 흐름대로 계산
    let alphaDrift = 0;
    let vol = 0.048 * (comp.volMult || 1);
    const type = comp.archetype;

    if (type === "GROWTH")          alphaDrift = 0.021;
    else if (type === "TURNAROUND") alphaDrift = comp.regimeStep <= 3 ? -0.024 : 0.021;
    else if (type === "FADE")       alphaDrift = comp.regimeStep <= 3 ? 0.011 : -0.034;
    else if (type === "VOLATILE") { alphaDrift = -0.004; vol = 0.092 * (comp.volMult || 1); }
    else                            alphaDrift = -0.004;

    const shock = (Math.random() - 0.5) * vol * 2;
    const ret = Math.max(-0.15, Math.min(0.17, macroG + alphaDrift + shock));
    const targetClose = clampLimit(Math.round((prevClose * (1 + ret)) / 10) * 10, prevClose);

    if (isCompletedPast) {
      const dt = genDayTicks(prevClose, targetClose, isMadness);
      return {
        turn: turnNumber,
        open: prevClose,
        close: targetClose,
        targetClose: targetClose,
        high: Math.max(...dt),
        low: Math.min(...dt),
        ret: (targetClose - prevClose) / prevClose,
        isMadness
      };
    }

    return {
      turn: turnNumber,
      open: prevClose,
      close: prevClose,
      targetClose: targetClose,
      high: prevClose,
      low: prevClose,
      ret: (targetClose - prevClose) / prevClose,
      isMadness
    };
  }

  function initRollingMarket() {
    companies = COMPANY_BLUEPRINTS.map(bp => {
      const comp = {
        ...bp,
        archetype: ARCHETYPES[Math.floor(Math.random() * ARCHETYPES.length)],
        regimeTurnsLeft: 6 + Math.floor(Math.random() * 7),
        regimeStep: 0,
        lastWasMadness: false,
        lastMadRet: 0,
        pastCandles: [],
        futureCandles: [],
        ticks: [],
        intradayTicks: [],
        posDeck: createNewsDeck(bp.blindNews.pos),
        negDeck: createNewsDeck(bp.blindNews.neg),
        madnessDeck: createNewsDeck(bp.blindNews.madness),
        financials: {}
      };

      let price = bp.basePrice;

      for (let d = 1; d <= INITIAL_PAST_DAYS; d++) {
        const pastCandle = generateSingleCandle(comp, price, d, true);
        comp.pastCandles.push(pastCandle);
        {
          const dt = genDayTicks(pastCandle.open, pastCandle.close, pastCandle.isMadness);
          dt.forEach(v => comp.ticks.push(v));
          pastCandle.high = Math.max(...dt);
          pastCandle.low = Math.min(...dt);
        }
        price = pastCandle.close;
      }

      for (let i = 0; i < FUTURE_WINDOW_SIZE; i++) {
        const turnNum = INITIAL_PAST_DAYS + 1 + i;
        const futureCandle = generateSingleCandle(comp, price, turnNum, false);
        comp.futureCandles.push(futureCandle);
        price = futureCandle.targetClose;
      }

      comp.intradayTicks = [{ sec: 0, price: comp.futureCandles[0].open }];
      comp.ticks.push(comp.futureCandles[0].open);

      updateCompanyRollingFinancials(comp);
      return comp;
    });

    initNews();
  }

  function updateCompanyRollingFinancials(comp) {
    const fc = comp.futureCandles;
    const startP = fc[0].open;
    const midP = fc[7].targetClose;
    const endP = fc[fc.length - 1].targetClose;

    const totalReturn = (endP - startP) / startP;
    const secondHalfReturn = (endP - midP) / midP;

    const noiseFactor = (Math.random() - 0.5) * (Math.random() < 0.25 ? 0.6 : 0.24);
    const estSignal = totalReturn + noiseFactor;

    const revQ1 = comp.baseRev;
    const revQ2 = Math.round(revQ1 * (1 + estSignal * 0.22 + 0.01));
    const revQ3 = Math.round(revQ2 * (1 + secondHalfReturn * 0.30 + 0.02));
    const revEst = Math.round(revQ3 * (1 + estSignal * 0.42 + 0.04));

    const opMarginBase = estSignal > 0.12 ? 0.17 : (estSignal < -0.1 ? 0.05 : 0.11);
    const opQ1 = Math.round(revQ1 * (opMarginBase - 0.015));
    const opQ2 = Math.round(revQ2 * opMarginBase);
    const opQ3 = Math.round(revQ3 * (opMarginBase + (secondHalfReturn > 0 ? 0.035 : -0.025)));
    const opEst = Math.round(revEst * (opMarginBase + estSignal * 0.11));

    const band = 0.15 + Math.random() * 0.15;
    const revRange = [Math.round(revEst * (1 - band)), Math.round(revEst * (1 + band))];
    const opRange = [Math.round(opEst - Math.abs(opEst) * band * 1.5), Math.round(opEst + Math.abs(opEst) * band * 1.5)];

    let debtMult = 1.0;
    if (comp.archetype === "GROWTH") debtMult = 1.15;
    else if (comp.archetype === "TURNAROUND") debtMult = 1.25;
    else if (comp.archetype === "FADE") debtMult = 1.48;
    else if (comp.archetype === "VOLATILE") debtMult = 1.32;
    else debtMult = 0.78;

    const debtRatio = Math.max(18, Math.round(comp.baseDebt * debtMult));
    const isHighDebtForSector = debtRatio > comp.baseDebt * 1.3;
    const roe = +(estSignal * 16 + 8.5).toFixed(1);
    const per = estSignal > 0.12 ? +(9.0 + Math.random() * 4.5).toFixed(1) : +(21.0 + Math.random() * 15).toFixed(1);

    let analystComment = "";
    if (comp.id === 8 || comp.id === 13) {
      analystComment = estSignal > 0.1
        ? `금융지주 특성상 고객 수신이 부채로 잡혀 부채비율(${debtRatio}%)이 높게 보이나, 향후 16턴간 주주환원과 실질 자본여력은 최상위권이 전망됩니다.`
        : `수신 기반의 부채비율(${debtRatio}%) 구조 속에서 부동산 PF 충당금 적립 부담이 향후 몇 분기 동안 수익성을 압박할 가능성이 있습니다.`;
    } else if (comp.id === 7 && estSignal > 0.1) {
      analystComment = `대규모 선박 수주 선수금 유입으로 장부상 부채비율(${debtRatio}%)은 높지만, 향후 16턴에 걸쳐 매출로 인식될 우량 잔고가 탄탄합니다.`;
    } else if (estSignal > 0.22) {
      analystComment = isHighDebtForSector
        ? `설비투자 확대로 부채비율(${debtRatio}%)이 업종 평균을 다소 상회하나, 향후 16턴간 가파른 영업이익 성장이 레버리지 부담을 상쇄할 전망입니다.`
        : `본업의 영업이익률이 꾸준히 개선되며 향후 16턴간 우상향 실적 흐름이 기대됩니다. 재무 건전성(부채비율 ${debtRatio}%) 역시 매우 탄탄합니다.`;
    } else if (secondHalfReturn > 0.18 && estSignal > 0) {
      analystComment = `단기 부채 부담(부채비율 ${debtRatio}%)과 초기 비용으로 주춤할 수 있으나, 중반 이후 수주 물량이 반영되며 턴어라운드가 예상됩니다.`;
    } else if (estSignal < -0.15) {
      analystComment = `본업 매출 정체와 업종 평균을 웃도는 부채비율(${debtRatio}%)로 금융비용 부담이 큽니다. 단기 테마 급등 시 추격 매수에 각별히 유의하세요.`;
    } else {
      analystComment = `안정적인 현금흐름(ROE ${roe}%, 부채비율 ${debtRatio}%)을 유지하고 있으나, 향후 16턴간 폭발적인 실적 모멘텀은 제한적일 전망입니다.`;
    }

    comp.financials = {
      rev: [revQ1, revQ2, revQ3, revEst],
      op: [opQ1, opQ2, opQ3, opEst],
      revRange,
      opRange,
      debtRatio,
      roe,
      per,
      analystComment
    };
  }

  function applyIntradayTargetShock(compId, pctDelta) {
    const comp = companies[compId];
    const cur = comp.futureCandles[0];
    const newTarget = clampLimit(Math.round((cur.targetClose * (1 + pctDelta)) / 10) * 10, cur.open);
    cur.targetClose = newTarget;
    cur.ret = (newTarget - cur.open) / cur.open;
    cur.plan = null;
  }

  // =========================================================================
  // 3-B. 뉴스 슬롯
  // =========================================================================
  const PHASES = ['close', 'break', 'open', 'mid'];
  const PHASE_LABEL = { close: '🌆 마감', break: '☕ 휴장', open: '🔔 개장', mid: '📣 장중' };
  let newsSlots = { close: [], break: [], open: [], mid: [] };
  const allNews = () => PHASES.flatMap(p => newsSlots[p]);
  const randComp = () => companies[Math.floor(Math.random() * companies.length)];

  function mkNews(ph, comp, obj, extra) {
    return { phase: ph, day: currentDay, companyId: comp ? comp.id : -1, horizon: 1, cat: obj.cat, title: obj.title,
             body: obj.body, strength: 0.9, isTheme: false, isBreaking: ph === 'mid',
             targets: comp ? [comp.id] : [], dir: 0, mad: false, ...extra };
  }

  function newsFromLookahead(comp, ph, used) {
    const horizon = 1 + Math.floor(Math.random() * 3);
    const startPrice = comp.futureCandles[0].open;
    const rangeRet = (comp.futureCandles[horizon - 1].targetClose - startPrice) / startPrice;
    const isMad = comp.futureCandles.slice(0, horizon).some(c => c.isMadness);
    let obj, strength = Math.abs(rangeRet);
    if (isMad) { obj = comp.madnessDeck(); strength = 0.99; }
    else if (rangeRet >= 0.035) obj = comp.posDeck();
    else if (rangeRet <= -0.035) obj = comp.negDeck();
    else if (rangeRet > 0.005) obj = mildUpDeck();
    else if (rangeRet < -0.005) obj = mildDownDeck();
    else obj = flatDeck();
    if (used.has(obj.title)) return null;
    if (strength <= 0.035 && Math.random() > 0.3) return null;
    const dir = Math.abs(rangeRet) > 0.005 ? Math.sign(rangeRet) : 0;
    return mkNews(ph, comp, obj, { horizon, strength, isTheme: isMad, mad: isMad, dir });
  }

  function newsFromTheme(ph, used) {
    if (!sectorThemeDeck) return null;
    const theme = sectorThemeDeck();
    const art = theme.articles[Math.floor(Math.random() * theme.articles.length)];
    if (used.has(art.title)) return null;
    theme.companyIds.forEach(cid => applyIntradayTargetShock(cid, 0.05 + Math.random() * 0.06));
    RealEstate.onThemeNews(theme.id);
    return mkNews(ph, null, art, { strength: 0.85, isTheme: true, targets: theme.companyIds, dir: 1 });
  }

  function newsFromMadness(ph, used) {
    const comp = randComp();
    const obj = comp.madnessDeck();
    if (used.has(obj.title)) return null;

    // 이미 잡혀 있는 targetClose는 건드리지 않고, 이번 턴 장중 파동만 광기로 전환
    const cur = comp.futureCandles[0];
    cur.isMadness = true;
    cur.plan = null;

    return mkNews(ph, comp, obj, { strength: 0.99, isTheme: true, mad: true, dir: 0 });
  }

  function newsFromShock(ph, used) {
    const comp = randComp();
    const isPos = Math.random() < 0.5;
    const obj = isPos ? comp.posDeck() : comp.negDeck();
    if (used.has(obj.title)) return null;
    applyIntradayTargetShock(comp.id, isPos ? 0.07 + Math.random() * 0.07 : -(0.08 + Math.random() * 0.08));
    return mkNews(ph, comp, obj, { dir: isPos ? 1 : -1 });
  }

  function pickNewsBatch(ph, count = 2, lookaheadOnly = false) {
    const used = new Set(allNews().map(n => n.title));
    const batch = [];
    let guard = 0;
    while (batch.length < count && guard++ < 60) {
      const r = lookaheadOnly ? 1 : Math.random();
      let item;
      if (r < 0.12) item = newsFromTheme(ph, used);
      else if (r < 0.12 + MADNESS_NEWS_SHARE) item = newsFromMadness(ph, used);
      else if (r < 0.12 + MADNESS_NEWS_SHARE + 0.23) item = newsFromShock(ph, used);
      else item = newsFromLookahead(randComp(), ph, used);
      if (!item) continue;
      used.add(item.title);
      batch.push(item);
    }
    while (batch.length < count) {
      const g = flatDeck();
      batch.push(mkNews(ph, null, g, { strength: 0, isTheme: true }));
    }
    return batch;
  }

  function publishNews(ph, silent = false) {
    newsSlots[ph] = pickNewsBatch(ph, 2, silent);
    dailyEightNews = allNews();
    renderLiveNewsBoard();
    if (silent) return;
    document.getElementById('unreadNewsDot').classList.add('show');
    playSound('news');
    if (document.getElementById('dossierOverlay').classList.contains('open') && dossierSelectedId === 'NEWS_TODAY') {
      renderDossierContent();
    }
  }

  function initNews() {
    PHASES.forEach(ph => publishNews(ph, true));
    document.getElementById('unreadNewsDot').classList.add('show');
  }

  function renderLiveNewsBoard() {
    const board = document.getElementById('liveNewsBoard');
    const titleEl = document.getElementById('liveNewsBoardTitle');
    if (titleEl) titleEl.textContent = `🗞️ 시장 첩보 뉴스 (${dailyEightNews.length}선)`;
    board.innerHTML = dailyEightNews.map((n, idx) => `
      <button class="blind-news-card" onclick="openDossier('NEWS_TODAY')" ${n.isBreaking ? 'data-breaking' : ''}>
        <span class="blind-news-cat">
          <span>#${idx + 1} ${PHASE_LABEL[n.phase]} · [${n.cat}]</span>
          <span>DAY ${n.day}</span>
        </span>
        <strong>${newsTitle(n)}</strong>
      </button>
    `).join('');
  }

  // =========================================================================
  // 4. 1초 틱 · 장(60초) → 휴장(60초) 사이클 · 광기 경로
  // =========================================================================
  function startRealtimeMarketLoop() {
    setInterval(() => { tickMarketOneSecond(); }, 1000);
  }

  function buildIntradayPlan(startSec, p0, target, isMad) {
    const R = (a, b) => a + Math.random() * (b - a);
    const gauss = () => Math.sqrt(-2 * Math.log(Math.random() || 1e-9)) * Math.cos(2 * Math.PI * Math.random());
    const span = Math.max(8, 59 - startSec);
    const step = p0 * (isMad ? 0.012 : 0.005);

    // 평균 경로: 정상장은 완만한 곡선, 광기장은 중간 지지선을 흔들어 박스권·되돌림을 만든다
    const knots = [[0, p0], [1, target]];
    if (isMad) {
      const n = 2 + Math.floor(Math.random() * 3);
      for (let k = 1; k <= n; k++) {
        const u = (k / (n + 1)) + R(-0.06, 0.06);
        const lvl = p0 * (1 + R(-0.07, 0.07));
        knots.splice(knots.length - 1, 0, [u, lvl]);
        if (Math.random() < 0.5) knots.splice(knots.length - 1, 0, [Math.min(0.95, u + R(0.04, 0.1)), lvl * (1 + R(-0.01, 0.01))]);
      }
      knots.sort((a, b) => a[0] - b[0]);
    }
    const meanAt = u => {
      for (let i = 1; i < knots.length; i++) {
        if (u <= knots[i][0]) {
          const [u0, v0] = knots[i - 1], [u1, v1] = knots[i];
          return v0 + (v1 - v0) * (u1 === u0 ? 1 : (u - u0) / (u1 - u0));
        }
      }
      return target;
    };

    // 변동성 폭발 구간: 광기장은 거의 항상, 정상장은 가끔
    const burst = Math.random() < (isMad ? 0.85 : 0.3) ? { from: Math.floor(R(0, span - 8)), len: Math.floor(R(4, 11)), mult: R(2.2, 3.4) } : null;

    // 장중 윗꼬리·아랫꼬리 스파이크 (한두 틱 뒤 원래 경로로 복귀)
    const spikes = [];
    const spikeCount = isMad ? 1 + Math.floor(Math.random() * 3) : (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < spikeCount; i++) {
      spikes.push({
        at: Math.floor(R(2, span - 5)),
        w: 1 + Math.floor(Math.random() * 3),
        h: p0 * (isMad ? R(0.025, 0.09) : R(0.006, 0.016)) * (Math.random() < 0.5 ? 1 : -1)
      });
    }

    // 브라운 다리: 임의 보행을 만든 뒤 양 끝이 0이 되도록 선형 성분을 빼고, 평균 경로를 더한다
    const W = [0];
    for (let i = 1; i <= span; i++) {
      const inBurst = burst && i >= burst.from && i < burst.from + burst.len;
      W.push(W[i - 1] + gauss() * step * (inBurst ? burst.mult : 1));
    }
    const pts = [];
    for (let i = 0; i <= span; i++) {
      const sec = startSec + i;
      if (i === span) { pts.push([sec, target]); break; }
      let price = meanAt(i / span) + (W[i] - (i / span) * W[span]);
      for (const sp of spikes) {
        const d = Math.abs(i - sp.at);
        if (d < sp.w + 1) price += sp.h * (1 - d / (sp.w + 1));
      }
      pts.push([sec, clampLimit(Math.round(price / 10) * 10, p0)]);
    }
    pts[0][1] = p0;
    pts.push([60, target]);
    return pts;
  }

  function planValue(plan, sec) {
    for (let i = 1; i < plan.length; i++) {
      if (sec <= plan[i][0]) {
        const [t0, v0] = plan[i - 1], [t1, v1] = plan[i];
        const f = t1 === t0 ? 1 : Math.max(0, Math.min(1, (sec - t0) / (t1 - t0)));
        return v0 + (v1 - v0) * f;
      }
    }
    return plan[plan.length - 1][1];
  }

  function nextTickPrice(comp, remainingSec, elapsed) {
    const cur = comp.futureCandles[0];
    const prev = cur.close;
    if (!cur.plan) {
      cur.plan = buildIntradayPlan(Math.max(0, elapsed - 1), prev, cur.targetClose, cur.isMadness);
    }
    const base = planValue(cur.plan, elapsed);
    return clampLimit(Math.round(base / 10) * 10, cur.open);
  }

  function genDayTicks(open, target, isMad) {
    const t = [open];
    const plan = buildIntradayPlan(0, open, target, isMad);
    for (let i = 1; i < 60; i++) {
      t.push(clampLimit(Math.round(planValue(plan, i) / 10) * 10, open));
    }
    t[59] = target;
    return t;
  }

  function stepPrices(elapsedSec) {
    companies.forEach(comp => {
      const cur = comp.futureCandles[0];
      const livePrice = nextTickPrice(comp, secondsLeft, elapsedSec);
      cur.close = livePrice;
      if (livePrice > cur.high) cur.high = livePrice;
      if (livePrice < cur.low) cur.low = livePrice;
      comp.intradayTicks.push({ sec: elapsedSec, price: livePrice });
      comp.ticks.push(livePrice);
    });
    syncEtfs();
    checkLiquidations();
  }

  function closeMarket() {
    cancelAllPendingOrders('장 마감');
    Manager.cancelAllPending('장 마감');
    companies.forEach(comp => {
      const finishedCandle = comp.futureCandles.shift();
      finishedCandle.close = finishedCandle.targetClose;
      finishedCandle.ret = (finishedCandle.close - finishedCandle.open) / finishedCandle.open;
      comp.ticks[comp.ticks.length - 1] = finishedCandle.targetClose;
      if (finishedCandle.close > finishedCandle.high) finishedCandle.high = finishedCandle.close;
      if (finishedCandle.close < finishedCandle.low) finishedCandle.low = finishedCandle.close;

      comp.pastCandles.push(finishedCandle);
      if (comp.pastCandles.length > MAX_HISTORY_CANDLES) comp.pastCandles.shift();

      {
        const nx = comp.futureCandles[0];
        nx.open = finishedCandle.close;
        nx.close = nx.high = nx.low = nx.open;
        nx.targetClose = clampLimit(nx.targetClose, nx.open);
        nx.ret = (nx.targetClose - nx.open) / nx.open;
        nx.plan = null;
      }
      const lastFuture = comp.futureCandles[comp.futureCandles.length - 1];
      comp.futureCandles.push(generateSingleCandle(comp, lastFuture.targetClose, lastFuture.turn + 1, false));

      comp.intradayTicks = [{ sec: 0, price: comp.futureCandles[0].open }];
      comp.ticks.push(comp.futureCandles[0].open);
      updateCompanyRollingFinancials(comp);
    });

    settleTurnProducts();
    currentDay++;
    Bonds.refreshBondDay();
    phase = 'break';
    secondsLeft = BREAK_SECS;
    breakNewsTriggered = false;
    syncEtfs();
    applyEtfMerges();
    publishNews('close');
    if (document.getElementById('dossierOverlay').classList.contains('open')) renderDossierContent();
  }

  function openMarket() {
    phase = 'market';
    secondsLeft = MARKET_SECS;
    midNewsTriggered = false;
    publishNews('open');
    Manager.onTurnStart(marketState('open'));
  }

  function forceNextTurn() {
    if (phase === 'market') {
      while (secondsLeft > 1) {
        secondsLeft--;
        const elapsed = MARKET_SECS - secondsLeft;
        if (elapsed >= 30 && !midNewsTriggered) { midNewsTriggered = true; publishMid(); }
        stepPrices(elapsed);
      }
    } else {
      if (!breakNewsTriggered) { breakNewsTriggered = true; publishNews('break'); }
      secondsLeft = 1;
    }
    tickMarketOneSecond();
  }

  function tickMarketOneSecond() {
    secondsLeft--;
    if (phase === 'market') {
      if (secondsLeft <= 0) {
        closeMarket();
      } else {
        const elapsed = MARKET_SECS - secondsLeft;
        if (elapsed >= 30 && !midNewsTriggered) { midNewsTriggered = true; publishMid(); }
        stepPrices(elapsed);
      }
    } else {
      const elapsed = BREAK_SECS - secondsLeft;
      if (secondsLeft <= 0) openMarket();
      else if (elapsed >= 30 && !breakNewsTriggered) { breakNewsTriggered = true; publishNews('break'); }
    }

    syncEtfs();
    checkLiquidations();
    Manager.onTick();
    updateTimerUI();
    updateTopBarAssets();
    if (document.getElementById('viewFin').classList.contains('active')) { renderFinPositions(); renderFundCards(); }
    if (document.getElementById('viewStock').classList.contains('active')) updateStockDetailView();
  }

  function updateTimerUI() {
    const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
    const ss = String(secondsLeft % 60).padStart(2, '0');
    const isMarket = phase === 'market';
    document.getElementById('timerDisplay').textContent = `${isMarket ? '장 마감' : '개장까지'} ${mm}:${ss}`;
    document.getElementById('turnBadge').textContent = `${currentDay}일차`;
    document.getElementById('watchStatus').textContent = isMarket ? '● 장중' : '○ 휴장';
    const btn = document.getElementById('skipTurnBtn');
    if (btn) btn.textContent = isMarket ? '장 마감하기' : '다음 장 열기';
  }

  // =========================================================================
  // 5. 멀티 타임프레임 줌 & 차트 렌더링
  // =========================================================================
  const BUCKET_OPTS = [2, 10, 60, 300];
  const TF_SPAN = { "2S": 120, "10S": 600, "1D": 1800, "5D": 7200 };
  const PAD_L = 18, PAD_R = 68, PAD_T = 26, PAD_B = 28;
  let viewSpan = 120;
  let viewEnd = null;
  let dragState = null;

  function currentBucket() {
    for (const b of BUCKET_OPTS) if (viewSpan / b <= 100) return b;
    return 300;
  }
  function bucketTf(b) { return b === 2 ? "2S" : b === 10 ? "10S" : b === 60 ? "1D" : "5D"; }
  function syncTfButtons() {
    const tf = bucketTf(currentBucket());
    chartTimeframe = tf;
    document.querySelectorAll('.tf-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.tf === tf));
  }
  function setChartTimeframe(tf) {
    if (!TF_SPAN[tf]) return;
    viewSpan = TF_SPAN[tf];
    viewEnd = null;
    syncTfButtons();
    playSound('select');
    drawCandleChart();
  }
  function chartRange(n) {
    let R = viewEnd === null ? n + viewSpan * 0.06 : Math.min(viewEnd, n + viewSpan * 0.3);
    R = Math.max(R, viewSpan * 0.7);
    return [R - viewSpan, R];
  }
  function plotWidth() {
    return document.getElementById('canvasWrapper').getBoundingClientRect().width - PAD_L - PAD_R;
  }

  const wrapperEl = document.getElementById('canvasWrapper');
  wrapperEl.addEventListener('wheel', (e) => {
    e.preventDefault();
    const n = companies[0].ticks.length;
    const rect = wrapperEl.getBoundingClientRect();
    const [L] = chartRange(n);
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left - PAD_L) / plotWidth()));
    const tc = L + frac * viewSpan;
    const ns = Math.max(20, Math.min(9000, viewSpan * (e.deltaY < 0 ? 0.8 : 1.25)));
    if (viewEnd !== null) viewEnd = tc - frac * ns + ns;
    viewSpan = ns;
    syncTfButtons();
    drawCandleChart();
  }, { passive: false });

  wrapperEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || dragState) return;
    const n = companies[0].ticks.length;
    dragState = { id: e.pointerId, x: e.clientX, R: chartRange(n)[1] };
    wrapperEl.setPointerCapture(e.pointerId);
  });
  wrapperEl.addEventListener('pointermove', (e) => {
    if (e.pointerId !== dragState?.id) return;
    const n = companies[0].ticks.length;
    let R = dragState.R - ((e.clientX - dragState.x) / plotWidth()) * viewSpan;
    viewEnd = R >= n + viewSpan * 0.06 ? null : R;
    drawCandleChart();
  });
  wrapperEl.addEventListener('lostpointercapture', (e) => { if (e.pointerId === dragState?.id) dragState = null; });
  wrapperEl.addEventListener('dblclick', () => { viewEnd = null; drawCandleChart(); });
  wrapperEl.addEventListener('keydown', (e) => {
    if (!['Home', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const n = getAsset(selectedCompanyId).ticks.length;
    const end = chartRange(n)[1] + viewSpan * (e.key === 'ArrowLeft' ? -.12 : .12);
    viewEnd = e.key === 'Home' || end >= n + viewSpan * .06 ? null : end;
    drawCandleChart();
  });

  function drawCandleChart() {
    const canvas = document.getElementById('stockCanvas');
    const rect = canvas.parentElement.getBoundingClientRect();
    if (rect.width === 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    const w = rect.width, h = rect.height;
    ctx.clearRect(0, 0, w, h);

    const comp = getAsset(selectedCompanyId);
    const ticks = comp.ticks;
    const n = ticks.length;
    if (!n) return;
    const [L, R] = chartRange(n);
    const bk = currentBucket();

    const candles = [];
    for (let k = Math.max(0, Math.floor(L / bk)); k <= Math.floor((R - 1) / bk); k++) {
      const s0 = k * bk, e0 = s0 + bk;
      if (s0 >= n) break;
      if (bk >= 60 && e0 > n) break;
      const end = Math.min(e0, n);
      const o = s0 > 0 ? ticks[s0 - 1] : ticks[s0];
      const c = ticks[end - 1];
      let hi = o, lo = o;
      for (let i = s0; i < end; i++) { if (ticks[i] > hi) hi = ticks[i]; if (ticks[i] < lo) lo = ticks[i]; }
      candles.push({ s: s0, e: e0, o, c, hi, lo });
    }

    const livePrice = ticks[n - 1];
    let minP = livePrice, maxP = livePrice;
    candles.forEach(c => { if (c.lo < minP) minP = c.lo; if (c.hi > maxP) maxP = c.hi; });
    const pos = holdings[selectedCompanyId];
    if (pos && pos.qty > 0) { minP = Math.min(minP, pos.avgPrice); maxP = Math.max(maxP, pos.avgPrice); }
    const pad = (maxP - minP) * 0.14 || 200;
    minP -= pad; maxP += pad;

    const plotW = w - PAD_L - PAD_R, plotH = h - PAD_T - PAD_B;
    const toY = (p) => PAD_T + ((maxP - p) / (maxP - minP)) * plotH;
    const toX = (t) => PAD_L + ((t - L) / viewSpan) * plotW;

    const tfName = bk === 2 ? "2초봉" : bk === 10 ? "10초봉" : bk === 60 ? "1일봉" : "5일봉";
    ctx.fillStyle = 'rgba(148, 163, 184, 0.6)';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(`${tfName} · 현재 DAY ${currentDay}` + (viewEnd !== null ? '  ◀ 과거 보는 중 (더블클릭: 현재로)' : ''), PAD_L, 15);

    ctx.lineWidth = 1;
    ctx.font = '11px sans-serif';
    for (let i = 0; i <= 4; i++) {
      const p = minP + ((maxP - minP) * i) / 4, y = toY(p);
      ctx.strokeStyle = '#283344';
      ctx.beginPath(); ctx.moveTo(PAD_L, y); ctx.lineTo(w - PAD_R, y); ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.fillText(Math.round(p).toLocaleString(), w - PAD_R + 6, y + 4);
    }

    const dayCount = viewSpan / 60;
    if (dayCount <= 60) {
      for (let t = Math.ceil(L / 60) * 60; t < R; t += 60) {
        const x = toX(t);
        ctx.strokeStyle = 'rgba(100,116,139,0.35)';
        ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.moveTo(x, PAD_T); ctx.lineTo(x, h - PAD_B); ctx.stroke();
        ctx.setLineDash([]);
        if (dayCount <= 20 || (t / 60) % 5 === 0) {
          ctx.fillStyle = '#64748b';
          ctx.fillText(`D${t / 60 + 1}`, x + 3, h - 8);
        }
      }
    }

    if (pos && pos.qty > 0) {
      const y = toY(pos.avgPrice);
      ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = '#f59e0b';
      ctx.beginPath(); ctx.moveTo(PAD_L, y); ctx.lineTo(w - PAD_R, y); ctx.stroke();
      ctx.fillStyle = '#f59e0b';
      ctx.fillText(`평단 ${Math.round(pos.avgPrice).toLocaleString()}`, PAD_L + 4, y - 4);
      ctx.restore();
    }

    ctx.save();
    ctx.beginPath(); ctx.rect(PAD_L, 0, plotW, h); ctx.clip();
    candles.forEach(c => {
      const x = toX((c.s + c.e) / 2);
      const cw = Math.max(2, (bk / viewSpan) * plotW * 0.7);
      const color = c.c >= c.o ? '#ef4444' : '#3b82f6';
      ctx.strokeStyle = color; ctx.fillStyle = color;
      ctx.lineWidth = cw < 6 ? 1 : 1.5;
      ctx.beginPath(); ctx.moveTo(x, toY(c.hi)); ctx.lineTo(x, toY(c.lo)); ctx.stroke();
      const yo = toY(c.o), yc = toY(c.c);
      ctx.fillRect(x - cw / 2, Math.min(yo, yc), cw, Math.max(1.5, Math.abs(yc - yo)));
    });
    ctx.restore();

    const liveY = toY(livePrice);
    const up = livePrice >= comp.futureCandles[0].open;
    ctx.save();
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = up ? 'rgba(239,68,68,0.6)' : 'rgba(59,130,246,0.6)';
    ctx.beginPath(); ctx.moveTo(PAD_L, liveY); ctx.lineTo(w - PAD_R, liveY); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = up ? '#ef4444' : '#3b82f6';
    ctx.fillRect(w - PAD_R + 1, liveY - 8, PAD_R - 3, 16);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(livePrice.toLocaleString(), w - PAD_R + 5, liveY + 4);
    ctx.restore();
  }

  // =========================================================================
  // 6. 계좌 및 거래소 UI 렌더링
  // =========================================================================
  function floatMoney(text, color, isJackpot = false) {
    const el = document.createElement('div');
    el.className = 'floating-money' + (isJackpot ? ' jackpot' : '');
    if (color) el.style.color = color;
    el.textContent = text;
    document.getElementById('walletBox').appendChild(el);
    setTimeout(() => el.remove(), 1000);
  }

  function addMoney(amount, label = "", isJackpot = false) {
    const seized = Housing.garnish(amount);
    const net = amount - seized;
    balance += net;
    updateTopBarAssets();
    floatMoney(`+${net.toLocaleString()}원 ${label}` + (seized > 0 ? ` (🔒압류 -${seized.toLocaleString()})` : ''), null, isJackpot);
  }
  function gainMoney(amount, label = "", isJackpot = false) {
    amount = Math.round(amount);
    if (amount <= 0) return;
    balance += amount;
    updateTopBarAssets();
    floatMoney(`+${amount.toLocaleString()}원 ${label}`, null, isJackpot);
  }
  function chargeMoney(amount, label = "") {
    const paid = Math.min(balance, Math.max(0, Math.round(amount)));
    if (paid > 0) {
      balance -= paid;
      updateTopBarAssets();
      floatMoney(`-${paid.toLocaleString()}원 ${label}`, 'var(--accent-red)');
    }
    return paid;
  }

  function getCurrentPrice(compId) {
    return getAsset(compId).futureCandles[0].close;
  }
  function loseMoney(amount, label = "") {
    const lost = Math.min(balance, amount);
    balance -= lost;
    updateTopBarAssets();
    const el = document.createElement('div');
    el.className = 'floating-money';
    el.style.color = 'var(--accent-red)';
    el.textContent = `-${lost.toLocaleString()}원 ${label}`;
    document.getElementById('walletBox').appendChild(el);
    setTimeout(() => el.remove(), 1000);
  }

  function spendMoney(amount, label = "") {
    if (balance < amount) return false;
    balance -= amount;
    updateTopBarAssets();
    const el = document.createElement('div');
    el.className = 'floating-money';
    el.style.color = 'var(--accent-red)';
    el.textContent = `-${amount.toLocaleString()}원 ${label}`;
    document.getElementById('walletBox').appendChild(el);
    setTimeout(() => el.remove(), 1000);
    return true;
  }

  function updateTopBarAssets() {
    let stockVal = 0;
    for (const [idStr, pos] of Object.entries(holdings)) {
      if (pos.qty > 0) {
        stockVal += pos.qty * getCurrentPrice(Number(idStr));
      }
    }
    const total = balance + stockVal + productsValue() + pendingBuyReserved()
      + RealEstate.totalValue() + Housing.depositValue() + Bonds.bondValue();
    document.getElementById('balanceDisplay').textContent = `${balance.toLocaleString()} 원`;
    document.getElementById('totalAssetDisplay').textContent = `${total.toLocaleString()} 원`;
    document.getElementById('cityCash').textContent = `예수금 ${balance.toLocaleString()}원`;
    document.getElementById('shiftPay').textContent = `${balance.toLocaleString()}원`;
  }

  function renderCompanyList() {
    const listEl = document.getElementById('companyList');
    const focusedId = listEl.contains(document.activeElement) ? document.activeElement.dataset.symbol : undefined;
    listEl.innerHTML = [...companies, ...etfs].map(comp => {
      const curCandle = comp.futureCandles[0];
      const cur = curCandle.close;
      const base = curCandle.open;
      const rate = ((cur - base) / base) * 100;
      const cls = rate >= 0 ? 'up' : 'down';
      const sign = rate >= 0 ? '+' : '';
      const lim = comp.id < 100 ? limitBand(base) : null;
      const limTag = lim && cur >= lim.hi ? ' 🔺상한가' : (lim && cur <= lim.lo && Math.ceil(base * (1 - LIMIT_RATE) / 10) * 10 >= PRICE_FLOOR ? ' 🔻하한가' : '');
      const pos = holdings[comp.id];
      const hasQty = pos && pos.qty > 0;

      return `
        ${comp.id === 100 ? '<div class="list-divider">ETF 상품</div>' : ''}<button class="company-row ${comp.id === selectedCompanyId ? 'selected' : ''}" data-symbol="${comp.id}" aria-pressed="${comp.id === selectedCompanyId}" onclick="selectCompany(${comp.id})">
          <span class="comp-info">
            <span class="comp-name">
              ${comp.name}
              ${hasQty ? `<span class="holding-dot">${pos.qty}주</span>` : ''}
            </span>
            <span class="comp-sector">${comp.sector}</span>
          </span>
          <span class="comp-price-box">
            <span class="comp-price ${cls}">${cur.toLocaleString()}</span>
            <span class="comp-rate ${cls}">${sign}${rate.toFixed(2)}%${limTag}</span>
          </span>
        </button>
      `;
    }).join('');
    if (focusedId !== undefined) listEl.querySelector(`[data-symbol="${focusedId}"]`)?.focus({ preventScroll: true });
  }

  function selectCompany(id) {
    selectedCompanyId = id;
    playSound('select');
    updateStockDetailView();
  }

  function updateStockDetailView() {
    renderCompanyList();
    const comp = getAsset(selectedCompanyId);
    const curCandle = comp.futureCandles[0];
    const cur = curCandle.close;
    const base = curCandle.open;
    const rate = ((cur - base) / base) * 100;
    const cls = rate >= 0 ? 'up' : 'down';
    const sign = rate >= 0 ? '+' : '';

    document.getElementById('chartTitle').textContent = comp.name;
    document.getElementById('chartSub').textContent = `${comp.sector}  |  DAY ${currentDay} ${phase === 'market' ? '장중 실시간 호가' : '휴장 중 (호가 정지)'}`;
    const priceEl = document.getElementById('chartPrice');
    priceEl.textContent = `${cur.toLocaleString()} 원`;
    priceEl.className = `banner-price ${cls}`;

    const rateEl = document.getElementById('chartRate');
    rateEl.textContent = `시가대비 ${sign}${rate.toFixed(2)}%`;
    rateEl.className = `comp-rate ${cls}`;

    const pos = holdings[selectedCompanyId] || { qty: 0, avgPrice: 0 };
    document.getElementById('posQty').textContent = `${pos.qty.toLocaleString()} 주`;
    document.getElementById('posAvg').textContent = `${Math.round(pos.avgPrice).toLocaleString()} 원`;

    const profitEl = document.getElementById('posProfit');
    if (pos.qty > 0) {
      const diff = (cur - pos.avgPrice) * pos.qty;
      const pRate = ((cur - pos.avgPrice) / pos.avgPrice) * 100;
      const pSign = diff >= 0 ? '+' : '';
      profitEl.textContent = `${pSign}${Math.round(diff).toLocaleString()} 원 (${pSign}${pRate.toFixed(2)}%)`;
      profitEl.className = diff >= 0 ? 'up' : 'down';
    } else {
      profitEl.textContent = `0 원 (0.00%)`;
      profitEl.className = '';
    }

    updateEstOrderAmount();
    syncPosList(document.getElementById('marginList'), marginPositions.filter(p => p.assetId === selectedCompanyId), false);
    drawCandleChart();
  }

  function updateEstOrderAmount() {
    const qty = Math.max(0, parseInt(document.getElementById('orderQtyInput').value) || 0);
    const total = qty * getCurrentPrice(selectedCompanyId);
    const lab = document.getElementById('estLabel'), val = document.getElementById('estTotalDisplay');
    if (orderMode === 'SPOT') {
      const cur = getCurrentPrice(selectedCompanyId);
      const buyP = orderPriceFor('BUY', priceMode, cur), sellP = orderPriceFor('SELL', priceMode, cur);
      lab.textContent = '매수 예상 주문금액';
      val.textContent = `${(qty * buyP).toLocaleString()} 원`;
      const pm = PRICE_MODES[priceMode];
      document.getElementById('priceHint').innerHTML =
        `매수 지정가 <b>${buyP.toLocaleString()}</b> · 매도 지정가 <b>${sellP.toLocaleString()}</b><br>예상 대기 약 ${(pm.center * SLOT_MS / 1000).toFixed(1)}초 (대기번호 ${pm.center}번 근처)`;
    } else {
      lab.textContent = `필요 증거금 (포지션 ${total.toLocaleString()}원)`;
      val.textContent = `${Math.ceil(total / orderLev).toLocaleString()} 원`;
    }
  }
  document.getElementById('orderQtyInput').addEventListener('input', updateEstOrderAmount);

  function setOrderPct(pct) {
    const price = getCurrentPrice(selectedCompanyId);
    const mult = orderMode === 'SPOT' ? 1 : orderLev;
    const maxBuy = Math.floor((balance * pct * mult) / price);
    document.getElementById('orderQtyInput').value = Math.max(1, maxBuy);
    updateEstOrderAmount();
  }

  function setSellAllQty() {
    let q;
    if (orderMode === 'SPOT') {
      q = availableQty(selectedCompanyId);
    } else {
      q = marginPositions.filter(p => p.assetId === selectedCompanyId && p.side === orderMode).reduce((a, p) => a + p.qty, 0);
    }
    document.getElementById('orderQtyInput').value = q;
    updateEstOrderAmount();
  }

  // ===== 체결 대기열 =====
  const QUEUE_SIZE = 100, SLOT_MS = 40;
  const SHOW_QUEUE_POSITION = true;
  const PRICE_MODES = {
    FAST:   { label: '최대 유리', buyMult: 1.02, sellMult: 0.98, center: 14, sigma: 8 },
    MARKET: { label: '시장가',    buyMult: 1,    sellMult: 1,    center: 50, sigma: 15 },
    BEST:   { label: '최대 이득', buyMult: 0.98, sellMult: 1.02, center: 86, sigma: 8 }
  };
  let priceMode = 'MARKET';
  let pendingOrders = [], nextOrderId = 1;

  function gaussian() {
    return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  }
  function rollQueueSlot(mode) {
    const { center, sigma } = PRICE_MODES[mode];
    for (let i = 0; i < 50; i++) {
      const s = Math.round(center + sigma * gaussian());
      if (s >= 1 && s <= QUEUE_SIZE) return s;
    }
    return center;
  }
  const orderPriceFor = (type, mode, cur) =>
    Math.max(1, Math.round(cur * (type === 'BUY' ? PRICE_MODES[mode].buyMult : PRICE_MODES[mode].sellMult)));

  const lockedSellQty = (id) => pendingOrders.filter(o => o.type === 'SELL' && o.assetId === id).reduce((a, o) => a + o.qty, 0);
  const availableQty = (id) => Math.max(0, (holdings[id]?.qty || 0) - lockedSellQty(id));
  const pendingBuyReserved = () => pendingOrders.reduce((a, o) => a + (o.type === 'BUY' ? o.reserved : 0), 0);

  function setPriceMode(m) {
    priceMode = m;
    document.querySelectorAll('#priceModeTabs .mode-btn').forEach(b => b.classList.toggle('active', b.dataset.pm === m));
    playSound('select');
    updateEstOrderAmount();
  }

  function renderPendingOrders() {
    const el = document.getElementById('pendingOrders');
    if (!el) return;
    el.innerHTML = pendingOrders.map(o => `
      <div class="pending-order ${o.type === 'BUY' ? 'buy' : 'sell'}">
        <span>${o.type === 'BUY' ? '매수' : '매도'} ${assetName(o.assetId)} ${o.qty}주 @${o.price.toLocaleString()}</span>
        <span class="pending-q" data-q="${o.id}"></span>
      </div>`).join('');
    updatePendingProgress();
  }
  function updatePendingProgress() {
    pendingOrders.forEach(o => {
      const span = document.querySelector(`[data-q="${o.id}"]`);
      if (!span) return;
      if (!SHOW_QUEUE_POSITION) { span.textContent = '체결 대기중…'; return; }
      const done = Math.min(QUEUE_SIZE, Math.max(0, o.slot - Math.ceil((o.fillAt - Date.now()) / SLOT_MS)));
      span.textContent = `대기번호 ${o.slot} · 처리중 ${done}`;
    });
  }

  function queueOrder(type, assetId, qty) {
    const cur = getCurrentPrice(assetId);
    const price = orderPriceFor(type, priceMode, cur);
    const slot = rollQueueSlot(priceMode);
    const reserved = type === 'BUY' ? qty * price : 0;
    if (type === 'BUY') balance -= reserved;
    pendingOrders.push({ id: nextOrderId++, type, assetId, qty, price, reserved, slot, fillAt: Date.now() + slot * SLOT_MS });
    playSound('select');
    notify(`⏳ ${assetName(assetId)} ${type === 'BUY' ? '매수' : '매도'} ${qty}주 @${price.toLocaleString()} (${PRICE_MODES[priceMode].label}) 접수${SHOW_QUEUE_POSITION ? ` · 대기번호 ${slot}` : ''}`);
    renderPendingOrders();
    updateTopBarAssets();
  }

  // 모든 금융상품(주식·ETF·펀드·롱·숏) 실현수익 과세: 기본 금융세 + 주거 가산세
  function settleStockFee(assetId, profit, label = '') {
    profit = Math.round(profit);
    if (profit <= 0) return 0;
    const { fee, tax, surcharge, surRate, tier } = Housing.calcProfitFee(profit);
    if (fee > 0) notify(`💸 ${label ? label + ' ' : ''}수익 ${profit.toLocaleString()}원 → 금융세 ${Math.round(Housing.FIN_TAX * 100)}% -${tax.toLocaleString()} + 주거가산[${tier}] ${Math.round(surRate * 100)}% -${surcharge.toLocaleString()} = -${fee.toLocaleString()}원`);
    return fee;
  }

  function fillOrder(o) {
    pendingOrders = pendingOrders.filter(x => x !== o);
    const market = getCurrentPrice(o.assetId);
    const name = assetName(o.assetId);
    if (!holdings[o.assetId]) holdings[o.assetId] = { qty: 0, avgPrice: 0 };
    const pos = holdings[o.assetId];
    const gap = ((market - o.price) / o.price) * 100;
    const gapTxt = `체결가 ${o.price.toLocaleString()} · 지금 시세 ${market.toLocaleString()} (${gap >= 0 ? '+' : ''}${gap.toFixed(2)}%)`;

    if (o.type === 'BUY') {
      pos.avgPrice = (pos.qty * pos.avgPrice + o.reserved) / (pos.qty + o.qty);
      pos.qty += o.qty;
      notify(`✅ ${name} 매수 ${o.qty}주 체결 · ${gapTxt}`);
    } else {
      const q = Math.min(o.qty, pos.qty);
      const fee = settleStockFee(o.assetId, (o.price - pos.avgPrice) * q);
      pos.qty -= q;
      if (pos.qty === 0) pos.avgPrice = 0;
      balance += q * o.price - fee;
      notify(`✅ ${name} 매도 ${q}주 체결 · ${gapTxt}`);
    }
    playSound('trade');
    renderPendingOrders();
    updateTopBarAssets();
    updateStockDetailView();
  }

  function cancelAllPendingOrders(reason) {
    if (!pendingOrders.length) return;
    pendingOrders.forEach(o => { if (o.type === 'BUY') balance += o.reserved; });
    notify(`🚫 ${reason}: 미체결 주문 ${pendingOrders.length}건 취소 (매수 대금 환불)`);
    pendingOrders = [];
    renderPendingOrders();
  }

  setInterval(() => {
    const now = Date.now();
    pendingOrders.filter(o => o.fillAt <= now).sort((a, b) => a.fillAt - b.fillAt).forEach(fillOrder);
    updatePendingProgress();
  }, 100);

  function executeTrade(type) {
    if (phase !== 'market') { notify('🌙 휴장 중입니다. 개장 후 거래할 수 있어요.'); return; }
    if (orderMode !== 'SPOT') {
      if (type === 'BUY') openMargin(orderMode); else closeSideAll(orderMode);
      return;
    }
    const qty = parseInt(document.getElementById('orderQtyInput').value) || 0;
    if (qty <= 0) return;

    if (type === 'BUY') {
      const need = qty * orderPriceFor('BUY', priceMode, getCurrentPrice(selectedCompanyId));
      if (balance < need) {
        alert("예수금이 부족합니다! 편의점 매대 알바 탭에서 시드머니를 벌어오세요.");
        return;
      }
    } else if (availableQty(selectedCompanyId) < qty) {
      alert("매도 가능 수량이 부족합니다. (체결 대기 중인 매도 물량 제외)");
      return;
    }
    queueOrder(type, selectedCompanyId, qty);

    document.getElementById('orderQtyInput').value = 1;
    updateTopBarAssets();
    updateStockDetailView();
  }

  // =========================================================================
  // 7. 좌측 하단 기밀 서류 폴더
  // =========================================================================
  let dossierTrigger;
  function openDossier(mode = 'NEWS_TODAY') {
    dossierTrigger = document.activeElement;
    playSound('paper');
    document.getElementById('unreadNewsDot').classList.remove('show');
    document.getElementById('dossierOverlay').classList.add('open');
    dossierSelectedId = mode === 'COMPANY' ? selectedCompanyId : 'NEWS_TODAY';
    renderDossierSidebar();
    renderDossierContent();
    document.querySelector('.close-folder-btn').focus();
  }

  function closeDossier() {
    playSound('paper');
    document.getElementById('dossierOverlay').classList.remove('open');
    if (dossierTrigger?.isConnected) dossierTrigger.focus({ preventScroll: true });
  }

  function closeDossierOnBg(e) {
    if (e.target.id === 'dossierOverlay') closeDossier();
  }

  function selectDossierTab(id) {
    dossierSelectedId = id;
    playSound('select');
    renderDossierSidebar();
    renderDossierContent();
  }

  function renderDossierSidebar() {
    const side = document.getElementById('dossierSidebar');
    side.innerHTML = `
      <div class="paper-comp-item news-special ${dossierSelectedId === 'NEWS_TODAY' ? 'active' : ''}" onclick="selectDossierTab('NEWS_TODAY')">
        <span>🗞️ 금일 첩보 가판대</span>
        <span class="news-count">${dailyEightNews.length}건</span>
      </div>
      <div class="sidebar-divider">16개 상장사 기업 개요 & 롤링 재무제표</div>
      ${companies.map(c => `
        <div class="paper-comp-item ${c.id === dossierSelectedId ? 'active' : ''}" onclick="selectDossierTab(${c.id})">
          <span>${c.name}</span>
          <span style="font-size:11px; opacity:0.7;">#${c.id + 1}</span>
        </div>
      `).join('')}
    `;
  }

  function renderDossierContent() {
    const content = document.getElementById('dossierContent');

    if (dossierSelectedId === 'NEWS_TODAY') {
      content.innerHTML = `
        <div class="doc-header">
          <div>
            <div class="doc-title">🗞️ DAY ${currentDay} 시장 첩보 뉴스 (${dailyEightNews.length}선)</div>
            <div class="doc-meta">※ 배치 순서: 🌆마감 → ☕휴장 → 🔔개장 → 📣장중 (각 2건). 개장·장중 뉴스는 당일, 마감·휴장 뉴스는 익일 1~3턴 정보이며 해당 시점마다 2건씩만 교체됩니다.</div>
          </div>
        </div>

        <div class="analyst-note">
          🕵️ <b>추리 가이드:</b> 종목명이 없는 기사는 <b>사명·소재지·주력 제품·섹터 연관성</b>에서 수혜 종목을 추리해 보세요. 장중 속보가 오전 호재와 겹치면 2단 급등, 악재와 겹치면 추세 반전이 일어납니다.
        </div>

        <div class="newspaper-grid">
          ${dailyEightNews.map((n, idx) => `
            <div class="newspaper-article ${n.isBreaking ? 'is-breaking' : ''}">
              <div class="article-cat">
                ${PHASE_LABEL[n.phase]} · DAY ${n.day} 발행 · ${n.cat}
              </div>
              <div class="article-title">${newsTitle(n)}</div>
              <div class="article-body">${n.body}</div>
            </div>
          `).join('')}
        </div>
      `;
      return;
    }

    const comp = companies[dossierSelectedId];
    const fin = comp.financials;
    const curPrice = comp.futureCandles[0].close;

    content.innerHTML = `
      <div class="doc-header">
        <div>
          <div class="doc-title">${comp.name} 기업 분석 리포트</div>
          <div class="doc-meta">산업 분류: ${comp.sector}  |  현재 실시간 주가: <b>${curPrice.toLocaleString()}원</b></div>
        </div>
        <button onclick="jumpToTradeFromDossier(${comp.id})" style="background:#1e293b; color:white; border:none; padding:8px 14px; border-radius:6px; font-weight:800; font-size:12px; cursor:pointer;">
          이 종목 거래하러 가기 →
        </button>
      </div>

      <div>
        <div class="fin-section-title">🏢 기업 개요 및 배경 정보 (테마 연관성 단서)</div>
        <div class="profile-box">${comp.profile}</div>
      </div>

      <div>
        <div class="fin-section-title">📊 요약 재무제표 및 향후 16턴 롤링 전망 (단위: 억원, %)</div>
        <table class="fin-table">
          <thead>
            <tr>
              <th>계정 과목</th>
              <th>직전 1기</th>
              <th>직전 2기</th>
              <th>직전 3기</th>
              <th style="background:#fef3c7; color:#92400e;">향후 16턴 전망(추정 범위)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>매출액</td>
              <td>${fin.rev[0].toLocaleString()}</td>
              <td>${fin.rev[1].toLocaleString()}</td>
              <td>${fin.rev[2].toLocaleString()}</td>
              <td style="font-weight:900; color:#b45309;">${fin.revRange[0].toLocaleString()} ~ ${fin.revRange[1].toLocaleString()}</td>
            </tr>
            <tr>
              <td>영업이익</td>
              <td>${fin.op[0].toLocaleString()}</td>
              <td>${fin.op[1].toLocaleString()}</td>
              <td>${fin.op[2].toLocaleString()}</td>
              <td style="font-weight:900; color:${fin.op[3] >= fin.op[0] ? '#dc2626' : '#2563eb'};">${fin.opRange[0].toLocaleString()} ~ ${fin.opRange[1].toLocaleString()}</td>
            </tr>
            <tr>
              <td>핵심 재무지표</td>
              <td colspan="4" style="text-align:center; font-weight:800; background:#f8fafc;">
                부채비율: <span style="color:${fin.debtRatio > comp.baseDebt * 1.3 ? '#dc2626' : '#059669'}">${fin.debtRatio}%</span>
                &nbsp;|&nbsp; 자기자본이익률(ROE): <span>${fin.roe}%</span>
                &nbsp;|&nbsp; 예상 PER: <span>${fin.per}배</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="analyst-note">
        💡 <b>리서치 센터 펀더멘털 요약:</b> ${fin.analystComment}<br><span style="font-size:11px; opacity:0.8;">※ 전망치는 오차가 클 수 있으며 실제 흐름과 다를 수 있습니다.</span>
      </div>
    `;
  }

  function jumpToTradeFromDossier(compId) {
    closeDossier();
    switchTab('stock');
    selectCompany(compId);
  }

  // =========================================================================
  // 10. 금융상품: ETF / 펀드 6종 (A-e·C-e) / 예금(세후 1.8%) / 적금(세후 3.4%·3.8%)
  // =========================================================================
  const ETF_BASE = 10000;
  const ALL16 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  const ETF_DEFS = [
    { id: 100, name: '마켓16 인덱스 ETF', sector: 'ETF · 16종목 동일가중 지수 추종', members: ALL16, k: 1 },
    { id: 101, name: '마켓16 인버스 ETF', sector: 'ETF · 지수와 반대로 움직임 (-1배)', members: ALL16, k: -1 },
    { id: 102, name: '마켓16 레버리지 2X ETF', sector: 'ETF · 지수 일일 수익률 2배', members: ALL16, k: 2 },
    { id: 103, name: '첨단테크 TOP4 ETF', sector: 'ETF · 반도체·AI플랫폼·로봇·양자AI', members: [0, 6, 11, 15], k: 1 },
    { id: 104, name: 'K-소비재 ETF', sector: 'ETF · 음료·제과·식품·엔터·항공', members: [1, 4, 9, 10, 12, 14], k: 1 },
    { id: 105, name: '미래산업 ETF', sector: 'ETF · 바이오·배터리·모빌리티·조선', members: [2, 3, 5, 7], k: 1 }
  ];
  let etfs = [];

  const REBASE_EVERY = 12;   // 안정형 펀드 기준가 리셋 주기 (12턴 = 1년)
  const FUNDS = DATA.FUND_DEFS.map(f => ({ ...f, risk: DATA.FUND_STRATEGIES[f.riskType].risk, riskCls: DATA.FUND_STRATEGIES[f.riskType].riskCls,
    nav: 1000, navHist: [1000], units: 0, cost: 0, pendingBuy: 0, pendingSell: 0, lastRet: 0, rebaseCnt: 0 }));

  let fundFilter = 'ALL';

  // ---- 예·적금: 12턴 = 1년 / 기간 6·12·24턴 / 12턴마다 시장금리 변경(기존 가입분 고정) / 12턴 단위 세금감면 ----
  const TURNS_PER_YEAR = 12;
  const PROD_TERMS = [6, 12, 24];
  const INT_TAX_BASE = 0.154, INT_TAX_RELIEF = 0.077;      // 이자소득세 15.4%, 12턴 단위마다 7.7%p 감면
  const TERM_PREMIUM = { 6: -0.003, 12: 0, 24: 0.004 };    // 기간별 금리 가산
  let rates = { dep: 0.02, sav: 0.04, epoch: 0 };          // 신규 가입 기준 시장금리(세전, 연)
  const intTax = (t) => Math.max(0, INT_TAX_BASE - INT_TAX_RELIEF * Math.floor(t / TURNS_PER_YEAR));
  const fmtTax = (t) => intTax(t) <= 0 ? '비과세' : `${(intTax(t) * 100).toFixed(1)}%`;
  const turnsToRateChange = () => TURNS_PER_YEAR - ((currentDay - 1) % TURNS_PER_YEAR);

  function depositProducts() {
    return PROD_TERMS.map(t => {
      const pre = rates.dep + TERM_PREMIUM[t], tax = intTax(t), after = pre * (1 - tax);
      return { id: 'd' + t, name: `정기예금 ${t}턴 (${t / TURNS_PER_YEAR}년)`, turns: t, preYearRate: pre, tax, afterYearRate: after, rate: after / TURNS_PER_YEAR };
    });
  }
  function savingProducts() {
    return PROD_TERMS.map(t => {
      const pre = rates.sav + TERM_PREMIUM[t], tax = intTax(t), after = pre * (1 - tax);
      const totalReturnRate = after * (t / TURNS_PER_YEAR);          // 완납 시 총 납입원금 대비 세후 수익률
      return { id: 's' + t, name: `정기적금 ${t}턴 (${t / TURNS_PER_YEAR}년)`, turns: t, preYearRate: pre, tax, afterYearRate: after,
        rate: totalReturnRate / ((t + 1) / 2), totalReturnRate, isSpecial: false };
    });
  }
  function rerollRates() {
    const shock = Math.max(-0.015, Math.min(0.015, gaussian() * 0.007));
    const q = (v) => Math.round(v * 2000) / 2000;                    // 0.05%p 단위
    const pd = rates.dep, ps = rates.sav;
    rates.dep = q(Math.min(0.05, Math.max(0.005, rates.dep + shock)));
    rates.sav = q(Math.min(0.08, Math.max(0.015, rates.sav + shock * 1.5)));
    rates.epoch++;
    renderProductPickers();
    notify(`🏦 [연간 금리 개편] 예금 ${(pd * 100).toFixed(2)}% → ${(rates.dep * 100).toFixed(2)}% · 적금 ${(ps * 100).toFixed(2)}% → ${(rates.sav * 100).toFixed(2)}% (신규 가입분부터 적용, 기존 상품은 고정)`);
  }
  let depositsList = [], savingsList = [], prodUid = 1;

  const LIQ_RATIO = 0.1;
  const BORROW_FEE = 0.001;
  let marginPositions = [], nextPosId = 1;
  let orderMode = 'SPOT', orderLev = 2;

  function getAsset(id) { return id >= 100 ? etfs[id - 100] : companies[id]; }
  function assetName(id) { return getAsset(id).name; }

  function notify(msg) {
    let box = document.getElementById('toastBox');
    if (!box) { box = document.createElement('div'); box.id = 'toastBox'; box.className = 'toast-box'; box.setAttribute('role', 'status'); document.body.appendChild(box); }
    const t = document.createElement('div');
    t.className = 'toast'; t.textContent = msg;
    box.appendChild(t);
    while (box.children.length > 2) box.firstChild.remove();
    setTimeout(() => t.remove(), 3200);
  }

  function relAt(m, i) { return companies[m].ticks[i] / companies[m].basePrice; }
  function etfIdx(e, i) { let s = 0; e.members.forEach(m => { s += relAt(m, i); }); return s / e.members.length; }
  
  function syncEtfs() {
    const n = companies[0].ticks.length;
    etfs.forEach(e => {
      if (!e.ticks.length) e.ticks.push(ETF_BASE);
      const start = Math.max(1, e.ticks.length - 1);
      e.ticks.length = start;
      const openIdx = Math.max(0, n - 1 - (phase === 'market' ? 60 - secondsLeft : 0));
      if (e.ticks.length > n) e.ticks.length = n;
      for (let i = start; i < n; i++) {
        const r = etfIdx(e, i) / etfIdx(e, i - 1) - 1;
        let px = Math.max(100, Math.round(e.ticks[i - 1] * (1 + e.k * r)));
        if (i > openIdx && e.ticks[openIdx] > 0) {
          const o = e.ticks[openIdx];
          px = Math.min(Math.round(o * (1 + LIMIT_RATE)), Math.max(Math.round(o * (1 - LIMIT_RATE)), px));
        }
        e.ticks.push(px);
      }
      const fc = e.futureCandles[0];
      fc.open = e.ticks[openIdx];
      fc.close = e.ticks[n - 1];
    });
  }

  const ETF_MERGE_BELOW = 3000;
  function applyEtfMerges() {
    etfs.forEach(e => {
      const last = e.ticks[e.ticks.length - 1];
      if (!(last > 0) || last >= ETF_MERGE_BELOW) return;
      mergeEtf(e, Math.min(100, Math.max(2, Math.round(ETF_BASE / last))));
    });
  }
  function mergeEtf(e, n) {
    e.ticks = e.ticks.map(v => v * n);
    e.futureCandles.forEach(c => { c.open *= n; c.close *= n; });
    const newPx = e.futureCandles[0].close;
    const h = holdings[e.id];
    if (h && h.qty > 0) {
      const nq = Math.floor(h.qty / n), frac = h.qty / n - nq;
      const cashIn = Math.round(frac * newPx);
      h.qty = nq; h.avgPrice = nq > 0 ? h.avgPrice * n : 0;
      if (cashIn > 0) balance += cashIn;
    }
    marginPositions.forEach(p => { if (p.assetId === e.id) { p.qty /= n; p.entry *= n; } });
    Manager.applyReverseSplit(e.id, n);
    notify(`🔀 ${e.name} 액면병합 ${n}:1 — 보유 수량·평단 조정 완료 (평가금액 불변)`);
  }

  function posPnl(p, price) { return (p.side === 'LONG' ? price - p.entry : p.entry - price) * p.qty; }
  function posEquity(p, price) { return Math.max(0, p.margin + posPnl(p, price) - p.fees); }
  function posLiqPrice(p) {
    const room = (1 - LIQ_RATIO) * p.margin - p.fees;
    return p.side === 'LONG' ? p.entry - room / p.qty : p.entry + room / p.qty;
  }

  function setOrderMode(m) {
    orderMode = m;
    document.querySelectorAll('#orderModeTabs .mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === m));
    const levs = m === 'LONG' ? [2, 3, 5] : m === 'SHORT' ? [1, 2, 3, 5] : [];
    document.getElementById('levRow').style.display = levs.length ? 'flex' : 'none';
    if (levs.length && !levs.includes(orderLev)) orderLev = levs[0];
    document.getElementById('levBtns').innerHTML = levs.map(l =>
      `<button class="lev-btn ${l === orderLev ? 'active' : ''}" onclick="setLev(${l})">${l}x</button>`).join('');
    document.getElementById('btnBuyMain').textContent = m === 'SPOT' ? '매수' : m === 'LONG' ? '롱 진입' : '숏 진입';
    document.getElementById('btnSellMain').textContent = m === 'SPOT' ? '매도' : m === 'LONG' ? '롱 전량청산' : '숏 전량청산';
    document.getElementById('priceModeTabs').style.display = m === 'SPOT' ? 'grid' : 'none';
    document.getElementById('priceHint').style.display = m === 'SPOT' ? 'block' : 'none';
    playSound('select');
    updateEstOrderAmount();
  }
  function setLev(l) { orderLev = l; setOrderMode(orderMode); }

  function openMargin(side) {
    const qty = parseInt(document.getElementById('orderQtyInput').value) || 0;
    if (qty <= 0) return;
    const price = getCurrentPrice(selectedCompanyId);
    const notional = qty * price;
    const margin = Math.ceil(notional / orderLev);
    if (balance < margin) { notify(`증거금이 부족합니다. (필요 ${margin.toLocaleString()}원)`); return; }
    balance -= margin;
    marginPositions.push({
      id: nextPosId++, assetId: selectedCompanyId, side, lev: orderLev, qty, entry: price, margin, fees: 0,
      borrow: side === 'LONG' ? notional - margin : notional
    });
    playSound('trade');
    notify(`${side === 'LONG' ? '📈 롱' : '📉 숏'} ${orderLev}x 진입 · ${assetName(selectedCompanyId)} ${qty}주 (증거금 ${margin.toLocaleString()}원)`);
    document.getElementById('orderQtyInput').value = 1;
    updateTopBarAssets();
    updateStockDetailView();
  }

  function closeMarginPos(id, forced = false) {
    if (!forced && phase !== 'market') { notify('🌙 휴장 중에는 청산할 수 없어요.'); return; }
    const i = marginPositions.findIndex(p => p.id === id);
    if (i < 0) return;
    const p = marginPositions[i];
    const eq = Math.round(posEquity(p, getCurrentPrice(p.assetId)));
    marginPositions.splice(i, 1);
    const fee = settleStockFee(p.assetId, eq - p.margin);
    balance += eq - fee;
    const pl = eq - p.margin - fee;
    notify(`${forced ? '💥 강제청산' : '✅ 청산'} · ${assetName(p.assetId)} ${p.side === 'LONG' ? '롱' : '숏'} ${p.lev}x · 손익 ${pl >= 0 ? '+' : ''}${pl.toLocaleString()}원`);
    playSound(forced ? 'paper' : 'trade');
    updateTopBarAssets();
    if (document.getElementById('viewStock').classList.contains('active')) updateStockDetailView();
    if (document.getElementById('viewFin').classList.contains('active')) renderFinPositions();
  }

  function closeSideAll(side) {
    const mine = marginPositions.filter(p => p.assetId === selectedCompanyId && p.side === side);
    if (!mine.length) { notify('청산할 포지션이 없습니다.'); return; }
    mine.forEach(p => closeMarginPos(p.id));
  }

  function checkLiquidations() {
    [...marginPositions].forEach(p => {
      if (posEquity(p, getCurrentPrice(p.assetId)) <= p.margin * LIQ_RATIO) closeMarginPos(p.id, true);
    });
  }

  function syncPosList(el, list, withName) {
    const key = list.map(p => p.id).join(',') + (withName ? 'n' : '');
    if (el.dataset.key !== key) {
      el.dataset.key = key;
      el.innerHTML = list.length ? list.map(p => `
        <div class="pos-item" data-id="${p.id}">
          <div class="pos-line1">
            <span class="pos-tag ${p.side === 'LONG' ? 'long' : 'short'}">${p.side === 'LONG' ? '롱' : '숏'} ${p.lev}x</span>
            <span>${withName ? assetName(p.assetId) + ' · ' : ''}${p.qty.toLocaleString()}주 @ ${p.entry.toLocaleString()}</span>
            <button class="pos-close" onclick="closeMarginPos(${p.id})">청산</button>
          </div>
          <div class="pos-line2"><span data-f="pnl"></span><span data-f="liq"></span></div>
        </div>`).join('') : `<div class="pos-empty">보유한 레버리지·숏 포지션이 없습니다.</div>`;
    }
    list.forEach(p => {
      const row = el.querySelector(`[data-id="${p.id}"]`);
      if (!row) return;
      const price = getCurrentPrice(p.assetId);
      const net = posEquity(p, price) - p.margin;
      const pct = (net / p.margin) * 100;
      const pnl = row.querySelector('[data-f="pnl"]');
      pnl.textContent = `${net >= 0 ? '+' : ''}${Math.round(net).toLocaleString()}원 (${net >= 0 ? '+' : ''}${pct.toFixed(1)}%)`;
      pnl.className = net >= 0 ? 'up' : 'down';
      row.querySelector('[data-f="liq"]').textContent = `청산가 ${Math.max(0, Math.round(posLiqPrice(p))).toLocaleString()}`;
    });
  }
  function renderFinPositions() { syncPosList(document.getElementById('finPosList'), marginPositions, true); }

  const fundNav = (f) => Manager.getFundNav(f.id);
  function fundAumByStrategy() {
    const o = {};
    FUNDS.forEach(f => { o[f.riskType] = (o[f.riskType] || 0) + f.units * fundNav(f) + f.pendingBuy; });
    return o;
  }
  function marketState(kind) {
    return {
      day: currentDay, companies, etfs, aum: fundAumByStrategy(),
      news: kind === 'mid' ? newsSlots.mid : [...newsSlots.close, ...newsSlots.break, ...newsSlots.open]
    };
  }
  function publishMid() {
    publishNews('mid');
    Manager.onMidNews(marketState('mid'));
    if (document.getElementById('viewFin').classList.contains('active')) renderFundCards();
  }
  function renderMgrBox(card, f) {
    const info = Manager.getManagerInfo(f.riskType, fundAumByStrategy()[f.riskType] || 0);
    const q = (k) => card.querySelector(`[data-f="${k}"]`);
    q('mgrName').textContent = `🧑‍💼 ${info.manager} · ${info.tier.name}`;
    q('mgrAcc').textContent = `적중률 ${Math.round(info.appliedTier.acc * 100)}%` + (info.pendingChange ? ` → 다음 턴 ${Math.round(info.tier.acc * 100)}%` : '');
    q('mgrBrief').textContent = `📢 ${info.brief}`;
    q('mgrPos').textContent = `보유: ${info.positions}`;
    q('mgrNext').textContent = info.nextTier ? `다음 등급(${info.nextTier.name} ${Math.round(info.nextTier.acc * 100)}%)까지 ${info.toNext.toLocaleString()}원` : '최고 등급 매니저';
    const logEl = q('mgrLog'), html = info.log.map(l => `<div>D${l.day} ${l.kind === 'mid' ? '📣' : l.kind === 'liq' ? '💥' : l.kind === 'fill' ? '✅' : l.kind === 'cancel' ? '🚫' : '🔔'} ${l.text}</div>`).join('');
    if (logEl.dataset.k !== html) { logEl.dataset.k = html; logEl.innerHTML = html || '<div>기록 없음</div>'; }
  }

  function setFundFilter(filter) {
    fundFilter = filter;
    document.querySelectorAll('#fundFilterTabs .ff-btn').forEach(b => b.classList.toggle('active', b.dataset.filter === filter));
    playSound('select');
    renderFundCards();
  }

  function renderFundCards() {
    const box = document.getElementById('fundCards');
    if (!box.dataset.built) {
      box.dataset.built = '1';
      box.innerHTML = FUNDS.map(f => `
        <div class="fund-card" data-fid="${f.id}" data-clstype="${f.clsType}">
          <div class="fund-head">
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              <b>${f.name}</b>
              <span class="cls-badge ${f.clsType === 'AE' ? 'ae' : 'ce'}">${f.clsType === 'AE' ? '선취 ' + (f.frontFee * 100).toFixed(1) + '%' : '선취 0%'}</span>
            </div>
            <span class="risk ${f.riskCls}">위험 ${f.risk}</span>
          </div>
          <div class="fund-desc">${f.desc}</div>
          <div class="mgr-box">
            <div class="mgr-head"><span data-f="mgrName"></span><span class="mgr-acc" data-f="mgrAcc"></span></div>
            <div class="mgr-brief" data-f="mgrBrief"></div>
            <div class="mgr-pos" data-f="mgrPos"></div>
            <div class="mgr-next" data-f="mgrNext"></div>
            <details class="mgr-log"><summary>📒 매매 일지</summary><div data-f="mgrLog"></div></details>
          </div>
          <div class="fund-nums">
            <div>기준가<b data-f="nav"></b></div><div>직전 턴<b data-f="chg"></b></div>
            <div>보유 좌수<b data-f="units"></b></div><div>평가금액<b data-f="value"></b></div>
            <div>내 수익률<b data-f="return"></b></div>
          </div>
          <svg class="spark" viewBox="0 0 200 40" preserveAspectRatio="none"><polyline data-f="spark" fill="none" stroke-width="2"/></svg>
          <div class="fund-pending" data-f="pending"></div>
          <div class="fund-order">
            <input type="number" min="1000" step="1000" value="10000" name="fund-amount" inputmode="numeric" aria-label="펀드 매수 금액" data-f="amt">
            <button class="prod-btn" onclick="fundBuy('${f.id}')">매수</button>
            <button class="prod-btn sub" onclick="fundSell('${f.id}', 0.25)">환매 25%</button>
            <button class="prod-btn sub" onclick="fundSell('${f.id}', 0.5)">50%</button>
            <button class="prod-btn sub" onclick="fundSell('${f.id}', 1)">전량</button>
          </div>
        </div>`).join('');
    }
    FUNDS.forEach(f => {
      const card = box.querySelector(`[data-fid="${f.id}"]`);
      if (!card) return;
      card.style.display = (fundFilter === 'ALL' || fundFilter === f.clsType) ? 'flex' : 'none';
      const q = (k) => card.querySelector(`[data-f="${k}"]`);
      const nav = fundNav(f);
      q('nav').textContent = nav.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const c = f.lastRet * 100;
      q('chg').textContent = `${c >= 0 ? '+' : ''}${c.toFixed(2)}%`;
      q('chg').className = c >= 0 ? 'up' : 'down';
      q('units').textContent = f.units.toFixed(2) + ' 좌';
      q('value').textContent = Math.round(f.units * nav).toLocaleString() + ' 원';
      const personalReturn = f.units && f.cost > 0 ? (f.units * nav / f.cost - 1) * 100 : null;
      q('return').textContent = personalReturn === null ? '—' : `${personalReturn >= 0 ? '+' : ''}${personalReturn.toFixed(2)}%`;
      q('return').className = personalReturn === null ? '' : personalReturn >= 0 ? 'up' : 'down';
      renderMgrBox(card, f);
      const parts = [];
      if (f.pendingBuy > 0) parts.push(`매수 접수 ${f.pendingBuy.toLocaleString()}원(수수료 차감 후 실투자금)`);
      if (f.pendingSell > 0) parts.push(`환매 접수 ${f.pendingSell.toFixed(2)}좌`);
      q('pending').textContent = parts.length ? `⏳ ${parts.join(' · ')} → 이번 턴 장 마감 기준가로 체결` : '';
      const pts = f.navHist.slice(-20);
      const mn = Math.min(...pts), mx = Math.max(...pts), rng = (mx - mn) || 1;
      const poly = q('spark');
      poly.setAttribute('points', pts.map((v, i) => `${(i / Math.max(1, pts.length - 1)) * 200},${36 - ((v - mn) / rng) * 32}`).join(' '));
      poly.style.stroke = pts[pts.length - 1] >= pts[0] ? '#ef4444' : '#3b82f6';
    });
  }

  function fundBuy(fid) {
    const f = FUNDS.find(x => x.id === fid);
    const card = document.querySelector(`[data-fid="${fid}"]`);
    const amt = Math.floor(Number(card.querySelector('[data-f="amt"]').value));
    if (!(amt >= 1000)) { notify('펀드는 1,000원부터 가입할 수 있어요.'); return; }
    if (balance < amt) { notify('예수금이 부족합니다.'); return; }
    balance -= amt;
    const fee = Math.round(amt * f.frontFee);
    const netAmt = amt - fee;
    f.pendingBuy += netAmt;
    playSound('trade');
    if (fee > 0) {
      notify(`📊 ${f.name} 매수 접수 · 선취수수료 ${fee.toLocaleString()}원 차감 후 ${netAmt.toLocaleString()}원이 장 마감 기준가로 체결됩니다.`);
    } else {
      notify(`📊 ${f.name} 매수 접수 ${amt.toLocaleString()}원 — 장 마감 기준가로 체결됩니다.`);
    }
    updateTopBarAssets(); renderFundCards();
  }

  function fundSell(fid, pct) {
    const f = FUNDS.find(x => x.id === fid);
    const avail = f.units - f.pendingSell;
    if (avail < 0.0001) { notify('환매할 좌수가 없습니다.'); return; }
    f.pendingSell = pct >= 1 ? f.units : Math.min(f.units, f.pendingSell + avail * pct);
    playSound('trade');
    notify(`📊 ${f.name} 환매 접수 — 장 마감 기준가로 정산됩니다.`);
    renderFundCards();
  }

  function renderRateBanner() {
    const el = document.getElementById('rateBanner');
    if (el) el.innerHTML = `📈 현재 시장금리(신규 가입 기준, 세전 연) — 예금 <b>${(rates.dep * 100).toFixed(2)}%</b> · 적금 <b>${(rates.sav * 100).toFixed(2)}%</b> · 다음 금리 변경까지 <b>${turnsToRateChange()}턴</b>`;
  }
  function renderProductPickers() {
    const keep = {};
    document.querySelectorAll('[id^="dep_"], [id^="sav_"]').forEach(el => { keep[el.id] = el.value; });
    document.getElementById('depositProducts').innerHTML = depositProducts().map(p => `
      <div class="prod-row">
        <div class="prod-info">
          <b>${p.name}</b>
          <span>세전 연 ${(p.preYearRate * 100).toFixed(2)}% · 세금 ${fmtTax(p.turns)} · <b style="color:var(--accent-green);">세후 연 ${(p.afterYearRate * 100).toFixed(2)}%</b> (만기 세후 +${(p.rate * p.turns * 100).toFixed(1)}%)</span>
        </div>
        <input type="number" min="1000" step="1000" value="${keep['dep_' + p.id] || 10000}" id="dep_${p.id}" name="deposit-amount" inputmode="numeric" aria-label="${p.name} 가입 금액">
        <button class="prod-btn" onclick="depositJoin('${p.id}')">가입</button>
      </div>`).join('');
    document.getElementById('savingProducts').innerHTML = savingProducts().map(p => `
      <div class="prod-row">
        <div class="prod-info">
          <b>${p.name}</b>
          <span>세전 연 ${(p.preYearRate * 100).toFixed(2)}% · 세금 ${fmtTax(p.turns)} · <b style="color:var(--accent-green);">세후 연 ${(p.afterYearRate * 100).toFixed(2)}%</b> (완납 시 원금 대비 세후 +${(p.totalReturnRate * 100).toFixed(1)}%)</span>
        </div>
        <input type="number" min="1000" step="1000" value="${keep['sav_' + p.id] || 5000}" id="sav_${p.id}" name="saving-amount" inputmode="numeric" aria-label="${p.name} 턴당 납입액">
        <button class="prod-btn" onclick="savingJoin('${p.id}')">가입</button>
      </div>`).join('');
    renderRateBanner();
  }

  function depositJoin(pid) {
    const p = depositProducts().find(x => x.id === pid);
    const amt = Math.floor(Number(document.getElementById('dep_' + pid).value));
    if (!(amt >= 1000)) { notify('예금은 1,000원부터 가입할 수 있어요.'); return; }
    if (balance < amt) { notify('예수금이 부족합니다.'); return; }
    balance -= amt;
    depositsList.push({ uid: prodUid++, name: p.name, principal: amt, turns: p.turns, left: p.turns, rate: p.rate, accrued: 0 });
    playSound('trade');
    notify(`🏦 ${p.name} 가입 · ${amt.toLocaleString()}원 (세후 연 ${(p.afterYearRate * 100).toFixed(1)}%)`);
    updateTopBarAssets(); renderDepositList();
  }
  function depositCancel(uid) {
    const i = depositsList.findIndex(d => d.uid === uid);
    if (i < 0) return;
    const d = depositsList.splice(i, 1)[0];
    balance += d.principal;
    notify(`🏦 ${d.name} 중도해지 · 원금 ${d.principal.toLocaleString()}원만 환급 (이자 소멸)`);
    updateTopBarAssets(); renderDepositList();
  }
  function renderDepositList() {
    const el = document.getElementById('depositList');
    el.innerHTML = depositsList.length ? depositsList.map(d => `
      <div class="prod-item">
        <div><b>${d.name}</b> · 원금 ${d.principal.toLocaleString()}원</div>
        <div class="prod-sub">남은 ${d.left}턴 · 세후 적립이자 +${Math.round(d.accrued).toLocaleString()}원 · 만기 수령 ${Math.round(d.principal * (1 + d.rate * d.turns)).toLocaleString()}원</div>
        <button class="pos-close" onclick="depositCancel(${d.uid})">중도해지(해지 이자 포함)</button>
      </div>`).join('') : `<div class="pos-empty">가입한 예금이 없습니다.</div>`;
  }

  function savingJoin(pid) {
    const p = savingProducts().find(x => x.id === pid);
    const amt = Math.floor(Number(document.getElementById('sav_' + pid).value));
    if (!(amt >= 1000)) { notify('적금은 턴당 1,000원부터 가입할 수 있어요.'); return; }
    if (balance < amt) { notify('첫 납입금이 부족합니다.'); return; }
    savingsList.push({
      uid: prodUid++, name: p.name, amt, turns: p.turns, left: p.turns,
      rate: p.rate, afterYearRate: p.afterYearRate, isSpecial: p.isSpecial,
      principal: 0, interest: 0, missed: 0
    });
    playSound('trade');
    notify(`🐷 ${p.name} 가입 · 매 턴 마감 시 ${amt.toLocaleString()}원 자동 납입 (세후 연 ${(p.afterYearRate * 100).toFixed(1)}%)`);
    renderSavingList();
  }
  function savingCancel(uid) {
    const i = savingsList.findIndex(s => s.uid === uid);
    if (i < 0) return;
    const s = savingsList.splice(i, 1)[0];
    const cancelInterest = Math.round(s.interest * 0.2);
    const refund = s.principal + cancelInterest;
    balance += refund;
    notify(`🐷 ${s.name} 중도해지 · 원금 ${s.principal.toLocaleString()}원 + 중도해지이자 ${cancelInterest.toLocaleString()}원 (총 ${refund.toLocaleString()}원 환급)`);
    updateTopBarAssets(); renderSavingList();
  }
  function renderSavingList() {
    const el = document.getElementById('savingList');
    el.innerHTML = savingsList.length ? savingsList.map(s => `
      <div class="prod-item">
        <div><b>${s.name}</b> · 턴당 ${s.amt.toLocaleString()}원</div>
        <div class="prod-sub">남은 ${s.left}턴 · 납입 ${s.principal.toLocaleString()}원 · 세후 이자 +${Math.round(s.interest).toLocaleString()}원${s.missed ? ` · 미납 ${s.missed}회` : ''}</div>
        <button class="pos-close" onclick="savingCancel(${s.uid})">중도해지(원금만)</button>
      </div>`).join('') : `<div class="pos-empty">가입한 적금이 없습니다.</div>`;
  }

  function settleTurnProducts() {
    const msgs = [];
    if (currentDay % TURNS_PER_YEAR === 0) rerollRates();

    FUNDS.forEach(f => {
      const prevNav = f.nav;
      f.nav = fundNav(f);
      f.navHist.push(f.nav); if (f.navHist.length > 40) f.navHist.shift();
      f.lastRet = f.nav / prevNav - 1;
      if (f.pendingBuy > 0) { f.cost = (f.cost || 0) + f.pendingBuy; f.units += f.pendingBuy / f.nav; f.pendingBuy = 0; msgs.push(`📊 ${f.name} 매수 체결`); }
      if (f.pendingSell > 0) {
        let sellU = Math.min(f.pendingSell, f.units);
        if (f.units - sellU < 0.0001) sellU = f.units;
        const cash = Math.round(sellU * f.nav);
        const costPart = f.units > 0 ? (f.cost || 0) * (sellU / f.units) : 0;
        const tax = settleStockFee(-1, cash - costPart, f.name + ' 환매');
        balance += cash - tax; f.units = Math.max(0, f.units - sellU); f.pendingSell = 0;
        f.cost = f.units > 0 ? Math.max(0, (f.cost || 0) - costPart) : 0;
        msgs.push(`📊 ${f.name} 환매 +${(cash - tax).toLocaleString()}원 입금` + (tax > 0 ? ` (세금 -${tax.toLocaleString()})` : ''));
      }

      // 안정형 펀드 주기적 기준가 리셋 및 보유 좌수 증가
      if (f.riskType === 'STABLE') {
        f.rebaseCnt = (f.rebaseCnt || 0) + 1;
        if (f.rebaseCnt >= REBASE_EVERY && f.nav > 1000) {
          const mult = Manager.rebaseFund(f.id);
          f.units *= mult;
          f.navHist = f.navHist.map(v => v / mult);
          f.nav = 1000;
          f.rebaseCnt = 0;
          msgs.push(`📊 ${f.name} 평가액 리셋 · 좌수 ×${mult.toFixed(3)} 증가 (기준가 1,000 재설정)`);
        }
      }

      if (f.units < 0.0001) f.units = 0;
    });

    depositsList = depositsList.filter(d => {
      d.accrued += d.principal * d.rate; d.left--;
      if (d.left <= 0) {
        const pay = Math.round(d.principal + d.accrued); balance += pay;
        msgs.push(`🏦 ${d.name} 만기! 세후 수령 +${pay.toLocaleString()}원`);
        return false;
      }
      return true;
    });

    savingsList = savingsList.filter(s => {
      if (balance >= s.amt) { balance -= s.amt; s.principal += s.amt; }
      else { s.missed++; msgs.push(`🐷 ${s.name} 납입 실패 (예수금 부족)`); }
      s.interest += s.principal * s.rate; s.left--;
      if (s.left <= 0) {
        const pay = Math.round(s.principal + s.interest); balance += pay;
        const badge = s.isSpecial ? ' (20턴 만기우대 세후 3.8% 적용)' : '';
        msgs.push(`🐷 ${s.name} 만기!${badge} +${pay.toLocaleString()}원`);
        return false;
      }
      return true;
    });

    marginPositions.forEach(p => { p.fees += p.borrow * BORROW_FEE; });

    RealEstate.settleTurn();
    Housing.settleTurn();
    Bonds.settleBonds(currentDay);

    msgs.forEach(notify);
    renderFundCards(); renderDepositList(); renderSavingList(); renderRateBanner();
  }

  function productsValue() {
    let v = 0;
    marginPositions.forEach(p => { v += posEquity(p, getCurrentPrice(p.assetId)); });
    FUNDS.forEach(f => { v += f.units * fundNav(f) + f.pendingBuy; });
    depositsList.forEach(d => { v += d.principal + d.accrued; });
    savingsList.forEach(s => { v += s.principal + s.interest; });
    return Math.round(v);
  }

  function renderFinanceAll() {
    renderFundCards(); renderDepositList(); renderSavingList(); renderFinPositions();
  }

  function initProducts() {
    etfs = ETF_DEFS.map(d => ({ ...d, ticks: [], futureCandles: [{ open: ETF_BASE, close: ETF_BASE }] }));
    syncEtfs();
    Manager.init(DATA.FUND_DEFS, { 
      getPrice: getCurrentPrice, 
      getName: assetName,
      isMarketOpen: () => phase === 'market'
    });
    renderProductPickers();
    renderFundCards(); renderDepositList(); renderSavingList();
    setOrderMode('SPOT');
  }

  document.querySelector('.stock-panes').addEventListener('click', event => {
    const button = event.target.closest('button[data-pane]');
    if (!button) return;
    document.querySelector('.stock-layout').dataset.pane = button.dataset.pane;
    document.querySelectorAll('.stock-panes button').forEach(node => node.setAttribute('aria-pressed', String(node === button)));
    if (button.dataset.pane === 'chart') drawCandleChart();
  });

  const switchTab = initSpaces({ save: saveGame, refresh(tab) {
    if (tab === 'stock') updateStockDetailView();
    if (tab === 'fin' || tab === 'bank') renderFinanceAll();
    if (tab === 'bonds') Bonds.renderBonds();
    if (tab === 'realestate') RealEstate.render();
  } });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.getElementById('dossierOverlay').classList.contains('open')) {
      closeDossier();
      return;
    }
  });

  window.addEventListener('resize', () => {
    if (document.getElementById('viewStock').classList.contains('active')) {
      drawCandleChart();
    }
  });

  // 초기화 실행
  let loadedData = null;
  const SAVE_KEY = 'stock_mart_save_v1';
  let isResetting = false;

  function saveGame() {
    if (isResetting) return;
    try {
      const data = {
        currentDay, balance, holdings,
        macroGrowthByYear,
        depositsList, savingsList, prodUid, rates,
        marginPositions, nextPosId,
        pendingOrders: pendingOrders.map(o => ({ ...o, remainMs: Math.max(0, o.fillAt - Date.now()) })),
        nextOrderId,
        funds: FUNDS.map(f => ({ id: f.id, nav: f.nav, navHist: f.navHist, units: f.units, cost: f.cost || 0, pendingBuy: f.pendingBuy, pendingSell: f.pendingSell, lastRet: f.lastRet, rebaseCnt: f.rebaseCnt || 0 })),
        companies: companies.map(c => ({
          id: c.id, archetype: c.archetype, regimeTurnsLeft: c.regimeTurnsLeft,
          regimeStep: c.regimeStep, lastWasMadness: c.lastWasMadness, lastMadRet: c.lastMadRet || 0,
          pastCandles: c.pastCandles, futureCandles: c.futureCandles,
          ticks: c.ticks.slice(-600),
          financials: c.financials
        })),
        etfs: etfs.map(e => ({ id: e.id, ticks: e.ticks.slice(-600), futureCandles: e.futureCandles })),
        managers: Manager.getSaveData(),
        upgrades: getUpgradeLevels(),
        mart: martApi ? martApi.getSaveData() : null,
        cashier: cashierApi ? cashierApi.getSaveData() : null,
        housing: Housing.getSaveData(),
        realestate: RealEstate.getSaveData(),
        lottery: Lottery.getSaveData(),
        bonds: Bonds.saveBonds()
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch (e) { console.warn('저장 실패:', e); }
  }

  function loadGame() {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    try {
      const d = JSON.parse(raw);
      if (d.macroGrowthByYear) Object.assign(macroGrowthByYear, d.macroGrowthByYear);
      initRollingMarket();
      currentDay = d.currentDay ?? currentDay;
      balance = d.balance ?? balance;
      holdings = d.holdings ?? {};
      depositsList = d.depositsList ?? [];
      savingsList = d.savingsList ?? [];
      prodUid = d.prodUid ?? 1;
      if (d.rates) rates = { ...rates, ...d.rates };
      marginPositions = d.marginPositions ?? [];
      nextPosId = d.nextPosId ?? 1;
      pendingOrders = (d.pendingOrders ?? []).map(o => ({ ...o, fillAt: Date.now() + o.remainMs }));
      nextOrderId = d.nextOrderId ?? 1;
      renderPendingOrders();

      if (d.companies) {
        d.companies.forEach(sc => {
          const c = companies[sc.id];
          if (!c) return;
          Object.assign(c, {
            archetype: sc.archetype, regimeTurnsLeft: sc.regimeTurnsLeft,
            regimeStep: sc.regimeStep, lastWasMadness: sc.lastWasMadness, lastMadRet: sc.lastMadRet || 0,
            pastCandles: sc.pastCandles, futureCandles: sc.futureCandles,
            ticks: sc.ticks, financials: sc.financials
          });
        });
      }
      // 구버전 세이브(12종목) 호환: 신규 기업의 틱 길이를 기존 종목에 맞춤
      {
        const savedIds = new Set((d.companies || []).map(c => c.id));
        const ref = companies.find(c => savedIds.has(c.id));
        if (ref) {
          const nT = ref.ticks.length;
          companies.forEach(c => {
            if (savedIds.has(c.id)) return;
            if (c.ticks.length < nT) c.ticks = Array(nT - c.ticks.length).fill(c.ticks[0]).concat(c.ticks);
            else if (c.ticks.length > nT) c.ticks = c.ticks.slice(-nT);
          });
        }
      }
      initProducts();
      if (d.etfs) {
        const nTicks = companies[0].ticks.length;
        d.etfs.forEach(se => {
          const e = etfs.find(x => x.id === se.id);
          if (!e || !se.ticks || !se.ticks.length) return;
          e.ticks = se.ticks.length > nTicks ? se.ticks.slice(-nTicks) : se.ticks.slice();
          if (se.futureCandles && se.futureCandles.length) e.futureCandles = se.futureCandles;
        });
        syncEtfs();
      }
      if (d.funds) {
        d.funds.forEach(sf => {
          const f = FUNDS.find(x => x.id === sf.id);
          if (f) { Object.assign(f, sf); if (sf.cost === undefined) f.cost = (sf.units || 0) * (sf.nav || 0); }
        });
      }
      if (d.managers) Manager.loadSaveData(d.managers);
      else FUNDS.forEach(f => Manager.alignFund(f.id, f.nav));
      setUpgradeLevels(d.upgrades);
      loadedData = d;
      return d.cashier || {};
    } catch (e) {
      console.warn('불러오기 실패:', e);
      return false;
    }
  }

  let cashierApi = null;
  let martApi = null;
  const savedCashier = loadGame();
  if (!savedCashier) {
    initRollingMarket();
    initProducts();
  } else {
    renderFinanceAll();
  }

  if (!Manager.isStarted()) Manager.onTurnStart(marketState('open'));
  updateTimerUI();
  updateTopBarAssets();
  updateStockDetailView();
  startRealtimeMarketLoop();

  Object.assign(window, {
    switchTab, forceNextTurn, openDossier, closeDossier, closeDossierOnBg,
    selectDossierTab, jumpToTradeFromDossier, setChartTimeframe,
    selectCompany, setOrderPct, setSellAllQty, executeTrade,
    setOrderMode, setLev, setPriceMode, closeMarginPos, setFundFilter, fundBuy, fundSell, depositJoin, depositCancel, savingJoin, savingCancel,
    resetAllSave: () => { 
      if (confirm('모든 저장 데이터를 초기화하고 처음부터 시작할까요?')) { 
        isResetting = true;
        localStorage.removeItem(SAVE_KEY); 
        location.reload(); 
      }}
  });

  initUpgrades({ spendMoney, playSound, saveGame, onChange: () => martApi?.refresh() });
  martApi = initMart({ PRODUCTS, playSound, addMoney, spendMoney, martMult, notify, comboTimeout: martComboTimeout, comboMax: martComboMax, quickPlace: quickPlaceUnlocked });
  if (loadedData?.mart) martApi.loadSaveData(loadedData.mart);

  cashierApi = initCashier({ PRODUCTS, playSound, addMoney, loseMoney });
  if (savedCashier) cashierApi.loadSaveData(savedCashier);

  Housing.initHousing({
    getBalance: () => balance, spendMoney, gainMoney, chargeMoney, notify, playSound,
    getOwnedHomes: () => RealEstate.getOwnedResidential(),
    onChange: () => { updateTopBarAssets(); RealEstate.render(); }
  });
  RealEstate.initRealEstate({
    spendMoney, gainMoney, chargeMoney, notify, playSound, saveGame,
    getDay: () => currentDay,
    isResidence: Housing.isResidence,
    onResidenceSold: Housing.forceMoveOut,
    moveIn: (id) => Housing.moveTo('OWNED', id),
    mountHousing: Housing.mount,
    onChange: () => { updateTopBarAssets(); Housing.render(); }
  });
  Lottery.initLottery({ spendMoney, gainMoney, notify, playSound, saveGame });

  Housing.loadSaveData(loadedData?.housing);
  RealEstate.loadSaveData(loadedData?.realestate);
  Lottery.loadSaveData(loadedData?.lottery);
  Bonds.initBonds({ day: () => currentDay, rate: () => rates.dep, spend: spendMoney, gain: gainMoney, notify,
    fee: profit => Housing.calcProfitFee(profit).fee, changed: () => { updateTopBarAssets(); saveGame(); } });
  Bonds.loadBonds(loadedData?.bonds);
  updateTopBarAssets();

  setInterval(Manager.processQueue, 100);
  setInterval(saveGame, 5000);
  window.addEventListener('beforeunload', saveGame);
