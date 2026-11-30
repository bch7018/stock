// =============================================================================
// js/cashier.js — 계산대 알바 미니게임 (신분증 검사/반납 → 스캔/추가투척 → 카드긁기/바코드페이/현금·영수증)
// =============================================================================

import { cashCommission, cashInterval, cashComboTimeout, cashComboMax, posLevel, cardUnlocked, mobileUnlocked, rackSorted } from './upgrades.js';

// ---- 논리 좌표계 ----
const W = 1000, H = 640;
const SCANNER = { x: 50, y: 438, w: 260, h: 84 };
const BAG = { x: 390, y: 418, w: 210, h: 140 };
const ITEM_ZONE = { x1: 60, x2: 560, y1: 190, y2: 350 };
const HAND = { x: 400, y: 144, w: 200, h: 250 };
const READER = { x: 656, y: 545, w: 328, h: 72 };
const ITEM_SIZE = 88;
const SCROLL_STEP = 12;
const ANGLE_TOL = 11 + SCROLL_STEP;
const DWELL_MS = 160;
const COMBO_STEP = 0.1;
const SWIPE_DIST = 190, SWIPE_MIN_MS = 120, SWIPE_MAX_MS = 2500, SUSPEND_MS = 60000;
const SWIPE_BAND = { y1: READER.y - 12, y2: READER.y + READER.h + 12 };

const EXTRA_PRODUCTS = [
  { id: 'water',    icon: '💧', name: '생수',     price: 1000, bg: 'linear-gradient(135deg, #0ea5e9, #0369a1)' },
  { id: 'chips',    icon: '🥔', name: '감자칩',   price: 1600, bg: 'linear-gradient(135deg, #eab308, #a16207)' },
  { id: 'choco',    icon: '🍫', name: '초코바',   price: 1200, bg: 'linear-gradient(135deg, #92400e, #451a03)' },
  { id: 'sandwich', icon: '🥪', name: '샌드위치', price: 3500, bg: 'linear-gradient(135deg, #65a30d, #3f6212)' },
  { id: 'icecream', icon: '🍦', name: '아이스크림', price: 1400, bg: 'linear-gradient(135deg, #ec4899, #9d174d)' },
  { id: 'jelly',    icon: '🍬', name: '젤리',     price: 1300, bg: 'linear-gradient(135deg, #a855f7, #6b21a8)' }
];

const CIGS = [
  { id: 'cig1', icon: '🚬', name: '레드문',   price: 4500, bg: 'linear-gradient(135deg, #dc2626, #7f1d1d)' },
  { id: 'cig2', icon: '🚬', name: '블루오션', price: 4500, bg: 'linear-gradient(135deg, #2563eb, #1e3a8a)' },
  { id: 'cig3', icon: '🚬', name: '골드리프', price: 4800, bg: 'linear-gradient(135deg, #ca8a04, #713f12)' },
  { id: 'cig4', icon: '🚬', name: '실버슬림', price: 5000, bg: 'linear-gradient(135deg, #94a3b8, #475569)' },
  { id: 'cig5', icon: '🚬', name: '블랙캣',   price: 4300, bg: 'linear-gradient(135deg, #3f3f46, #09090b)' },
  { id: 'cig6', icon: '🚬', name: '그린밸리', price: 5500, bg: 'linear-gradient(135deg, #16a34a, #14532d)' }
];
const BAG_PRODUCT = { id: 'bag', icon: '🛍️', name: '봉투', price: 200, bg: 'linear-gradient(135deg, #f1f5f9, #94a3b8)' };

const DENOM_CLASS = { 10000: 'b10000', 5000: 'b5000', 1000: 'b1000', 500: 'c500', 100: 'c100' };
const DRAWER = [10000, 5000, 1000, 500, 100];
const CUSTOMERS = ['🧑', '👩', '👨', '👵', '👴', '🧑‍🎓', '👩‍🦰', '🧔', '👱‍♀️'];
const GREETINGS = [
  '계산 부탁드려요~', '바쁜데 빨리요!', '봉투는 괜찮아요.', '이것도 같이 찍어주세요.',
  '오늘 야식은 이걸로!', '포인트 적립은 안 해요.'
];

// ---- 유틸 ----
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const ri = (a, b) => Math.floor(rand(a, b + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const won = (n) => `${n.toLocaleString()}원`;
const sumMoney = (arr) => arr.reduce((s, v) => (typeof v === 'number' ? s + v : s), 0);
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function rollPayKind() {
  const w = [['cash', 44], ['exact', 12]];
  if (cardUnlocked()) w.push(['card', 22]);
  if (mobileUnlocked()) w.push(['mobile', 22]);
  let r = Math.random() * w.reduce((s, [, v]) => s + v, 0);
  for (const [k, v] of w) { if ((r -= v) <= 0) return k; }
  return 'cash';
}
const readerIdleText = () => cardUnlocked() ? '💳 카드 리더기 (대기)' : '🔒 카드 단말기 미해금';

// ---- 효과음 ----
let actx = null;
function beep(freq, dur = 0.1, type = 'square', vol = 0.06, delay = 0) {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const t = actx.currentTime + delay;
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(actx.destination);
    o.start(t); o.stop(t + dur);
  } catch (e) {}
}

// ---- 결제 금액 / 지폐 구성 생성 ----
function decompose(P) {
  const d = [10000, 5000, 1000, 500, 100];
  for (let t = 0; t < 40; t++) {
    let rem = P; const out = [];
    for (const v of d) {
      const max = Math.floor(rem / v);
      if (max === 0) continue;
      let n = max;
      if (v >= 1000 && Math.random() < 0.5) n = ri(0, max);
      for (let i = 0; i < n; i++) out.push(v);
      rem -= n * v;
    }
    if (rem === 0 && out.length <= 8) return shuffle(out);
  }
  const out = []; let rem = P;
  for (const v of d) { while (rem >= v) { out.push(v); rem -= v; } }
  return shuffle(out);
}

function makePayment(total) {
  const up = (v, u) => Math.ceil(v / u) * u;
  const bases = [...new Set([up(total, 1000), up(total, 5000), up(total, 10000)].map(b => (b === total ? b + 1000 : b)))];
  let P = pick(bases);
  const rem = total % 1000;
  if (rem > 0 && Math.random() < 0.4) P += rem;
  return { paid: P, pieces: decompose(P) };
}

// =============================================================================
// 스타일
// =============================================================================

// =============================================================================
// 본체
// =============================================================================
export function initCashier({ PRODUCTS = [], playSound = () => {}, addMoney = () => {}, loseMoney = () => {} } = {}) {
  const pool = [
    ...PRODUCTS.map(p => ({ ...p, price: parseInt(String(p.price).replace(/,/g, ''), 10) })),
    ...EXTRA_PRODUCTS
  ].filter(p => Number.isFinite(p.price) && p.price % 100 === 0);

  const viewEl = document.createElement('div');
  viewEl.className = 'view-section';
  viewEl.id = 'viewCashier';
  viewEl.innerHTML = `
    <div class="cs-fit" id="csFit">
      <div class="cs-stage" id="csStage" style="--counter-width:${W}px; --counter-height:${H}px; --counter-item-size:${ITEM_SIZE}px">
        <div class="cs-counter">
          <div class="cs-header">
            <span class="cs-avatar" id="csAvatar">🧑</span>
            <span class="cs-cust-no" id="csCustNo">손님 #1</span>
            <span class="cs-speech" id="csSpeech">계산 부탁드려요~</span>
            <div class="cs-id-actions" id="csIdActions">
              <button class="cs-id-btn" id="csAskIdBtn">🪪 신분증</button>
              <button class="cs-id-btn reject" id="csRejectCigBtn">🚫 담배 거절</button>
            </div>
            <span class="cs-combo" id="csCombo">COMBO 0</span>
            <div class="cs-combo-bar"><i id="csComboFill"></i></div>
          </div>
          <div class="cs-rack">
            <div class="cs-rack-label" id="csOrder">📝 주문 메모: 대기 중</div>
            <div class="cs-rack-row">
              ${CIGS.map(c => `<div class="cs-cig" data-src="${c.id}" style="background:${c.bg}" title="${c.name} ${c.price.toLocaleString()}원"><span class="ic">🚬</span><span class="nm">${c.name}</span></div>`).join('')}
              <div class="cs-rack-sep"></div>
              <div class="cs-cig" data-src="bag" style="background:${BAG_PRODUCT.bg}; width:92px;" title="봉투 ${BAG_PRODUCT.price}원"><span class="ic">🛍️</span><span class="nm">봉투</span></div>
            </div>
          </div>
          <div class="cs-scanner" style="left:${SCANNER.x - 20}px; top:${SCANNER.y - 22}px; width:${SCANNER.w + 40}px; height:${SCANNER.h + 52}px;">
            <div class="cs-glass" id="csGlass" style="left:18px; top:18px; width:${SCANNER.w + 4}px; height:${SCANNER.h + 4}px;"><div class="cs-laser"></div></div>
            <div class="cs-scan-label">바코드 스캐너 · 빨간 선과 나란히</div>
          </div>
          <div class="cs-bag" style="left:${BAG.x}px; top:${BAG.y}px; width:${BAG.w}px; height:${BAG.h}px;">🛍️ 스캔 완료</div>
          <div class="cs-hand" id="csHand" style="left:${HAND.x}px; top:${HAND.y}px; width:${HAND.w}px; height:${HAND.h}px;">
            <div class="big">🖐️</div><div id="csHandTxt">손님 손에<br>거스름돈을 놓으세요</div>
          </div>
          <div class="cs-footer">
            <div class="cs-hint" id="csHint"></div>
            <div class="cs-stats" id="csStats"></div>
          </div>
        </div>

        <div class="cs-layer" id="csLayer"></div>

        <div class="cs-pos">
          <div class="cs-pos-top">🧾 POS 단말기 <span id="csPosCust">손님 #1</span></div>
          <div class="cs-lcd">
            <div class="cs-lcd-list" id="csLcdList"></div>
            <div class="cs-lcd-row total"><span>합계</span><b id="csTotal">0원</b></div>
            <div class="cs-lcd-row"><span>받은 돈</span><b id="csPaid">-</b></div>
            <div class="cs-lcd-row"><span>거스름돈</span><b id="csChangeHint">?</b></div>
          </div>
          <div class="cs-sec-title">💵 현금 서랍 · 클릭하면 한 장씩 꺼내져요</div>
          <div class="cs-drawer" id="csDrawer"></div>
          <div class="cs-tray">
            <div class="cs-tray-head"><span>꺼낸 거스름돈·영수증 (클릭 시 제거)</span><b id="csTraySum">0원</b></div>
            <div class="cs-tray-body" id="csTrayBody"></div>
            <div class="cs-tray-actions">
              <button class="cs-clear" id="csTrayClear">비우기</button>
              <button class="cs-rcpt-btn" id="csAddRcpt">🧾 영수증</button>
              <div class="cs-handover" id="csHandover">🖐️ 잡고 손님 손으로 드래그</div>
            </div>
          </div>
          <div class="cs-reader" id="csReader">
            <div class="cs-reader-slot"></div>
            <span id="csReaderTxt">💳 카드 리더기 (대기)</span>
          </div>
        </div>

        <div class="cs-result" id="csResult"></div>
      </div>
    </div>`;
  document.getElementById('viewMart').after(viewEl);

  const $ = (id) => document.getElementById(id);
  const fitEl = $('csFit'), stage = $('csStage'), layer = $('csLayer');
  const glass = $('csGlass'), handEl = $('csHand'), readerEl = $('csReader');
  const lcdList = $('csLcdList'), trayBody = $('csTrayBody'), handover = $('csHandover');
  const resultEl = $('csResult');
  const rackEl = viewEl.querySelector('.cs-rack');

  // ---- 매대(담배·봉투) 꺼내기 ----
  rackEl.addEventListener('pointerdown', (e) => {
    const src = e.target.closest('[data-src]');
    if (!src || !S || S.phase !== 'scan') return;
    const id = src.dataset.src;
    const product = id === 'bag' ? BAG_PRODUCT : CIGS.find(c => c.id === id);
    if (!product) return;
    if (S.items.filter(i => i.fromRack && !i.scanned).length >= 3) {
      note('꺼낸 물건이 너무 많아요! 매대에 도로 넣으세요', 300, 170);
      return;
    }
    e.preventDefault();
    const p = toLogical(e);
    const it = makeItem(product, clamp(p.x, 44, 584), clamp(p.y, 70, 548));
    if (rackSorted()) { it.rot = -it.phi; renderItem(it); }
    it.fromRack = true;
    S.items.push(it);
    it.el.setPointerCapture(e.pointerId);
    it.el.style.zIndex = ++zTop;
    it.el.classList.add('dragging');
    drag = { it, mode: 'move', dx: it.x - p.x, dy: it.y - p.y };
    hovered = it;
    beep(520, 0.04, 'sine', 0.04);
  });

  // ---- 신분증 생성 (드래그 가능 · 손님 손으로 드래그하여 반납) ----
  function spawnIdCard() {
    const idCard = document.createElement('div');
    idCard.className = 'cs-idcard';
    idCard.style.left = '96px';
    idCard.style.top = '380px';
    idCard.innerHTML = `
      <div class="cs-idcard-head"><span>주민등록증</span><span>반납 필요 ↗</span></div>
      <div class="cs-idcard-body">
        <div class="cs-idcard-photo">${S.idEmoji}</div>
        <div class="cs-idcard-info"><b>성인 인증</b>990101-1******<br>확인 후 손님 손에 반납</div>
      </div>`;
    layer.appendChild(idCard);

    const wasHandOn = handEl.classList.contains('on');
    $('csHandTxt').innerHTML = '신분증 확인 후<br>손님 손에 돌려주세요';
    handEl.classList.add('on');

    let idDrag = null;
    const overHandArea = (p) => (
      p.x > HAND.x - 12 && p.x < HAND.x + HAND.w + 12 &&
      p.y > HAND.y - 12 && p.y < HAND.y + HAND.h + 12
    );

    idCard.addEventListener('pointerdown', (e) => {
      if (!S || !['scan', 'between', 'pay'].includes(S.phase) || S.idReturned) return;
      e.preventDefault();
      idCard.setPointerCapture(e.pointerId);
      idCard.classList.add('dragging');
      idCard.style.zIndex = ++zTop;
      const p = toLogical(e);
      idDrag = { dx: parseFloat(idCard.style.left) - p.x, dy: parseFloat(idCard.style.top) - p.y };
      beep(520, 0.04, 'sine', 0.04);
    });

    idCard.addEventListener('pointermove', (e) => {
      if (!idDrag) return;
      const p = toLogical(e);
      const nx = clamp(p.x + idDrag.dx, 85, 535);
      const ny = clamp(p.y + idDrag.dy, 155, 580);
      idCard.style.left = `${nx}px`;
      idCard.style.top = `${ny}px`;
      handEl.classList.toggle('hot', overHandArea({ x: nx, y: ny }));
    });

    const endIdDrag = () => {
      if (!idDrag) return;
      idDrag = null;
      idCard.classList.remove('dragging');
      const curP = { x: parseFloat(idCard.style.left), y: parseFloat(idCard.style.top) };
      handEl.classList.remove('hot');

      if (overHandArea(curP)) {
        S.idReturned = true;
        idCard.remove();
        const needCashHand = S.phase === 'pay' && (S.kind === 'cash' || S.kind === 'exact') && (S.change > 0 || S.needReceipt);
        $('csHandTxt').innerHTML = (S.change === 0 && S.needReceipt)
          ? '손님 손에<br>영수증을 건네주세요'
          : '손님 손에<br>거스름돈을 놓으세요';
        if (!wasHandOn && !needCashHand) {
          handEl.classList.remove('on');
        }
        note('🪪 신분증 반납 완료!', 480, 220);
        beep(780, 0.07, 'sine', 0.06);
        if (S.phase === 'scan') {
          checkAllScanned();
        } else if (S.phase === 'pay') {
          setHint(needCashHand
            ? '신분증 반납 완료! 트레이에서 [잡고 손님 손으로 드래그]하여 건네세요.'
            : '신분증 반납 완료! 마저 결제를 진행하세요.');
        }
      }
    };
    idCard.addEventListener('pointerup', endIdDrag);
    idCard.addEventListener('pointercancel', endIdDrag);
  }

  // ---- 봉투 구역 내 스캔 완료 아이템 재정렬 ----
  function repackBagItems() {
    let idx = 0;
    for (const it of S.items) {
      if (!it.scanned) continue;
      it.x = BAG.x + 34 + (idx % 4) * 48;
      it.y = BAG.y + 44 + Math.floor(idx / 4) * 58;
      renderItem(it);
      idx++;
    }
  }

  // ---- 자동 거스름돈 + 자동 영수증 채우기 (POS Lv.3 이상) ----
  function fillAutoTray() {
    tray = [];
    let rem = S.change;
    for (const v of DRAWER) {
      while (rem >= v) { tray.push(v); rem -= v; }
    }
    if (S.needReceipt) tray.push('receipt');
    renderTray();
  }

  // ---- 결제 단계에서 담배 취소 후 결제 상태 재계산 ----
  function recalcAfterCigCancel() {
    if (S.total <= 0) {
      S.items.filter(i => !i.scanned).forEach(removeItem);
      if (S.payPhone) { S.payPhone.el.remove(); S.payPhone = null; }
      layer.querySelectorAll('.cs-pile, .cs-creditcard').forEach(el => el.remove());
      tray = [];
      renderTray();
      setControlsEnabled(false);
      readerEl.classList.remove('on', 'hot');
      $('csReaderTxt').textContent = readerIdleText();

      if (S.idAsked && !S.idReturned) {
        S.phase = 'scan';
        setHint('🪪 먼저 신분증을 드래그해서 손님 손(🖐️)에 돌려주세요!');
        return;
      }
      $('csIdActions').classList.remove('show');
      handEl.classList.remove('on', 'hot');
      startPayPhase();
      return;
    }

    if (S.kind === 'cash' || S.kind === 'exact') {
      S.change = Math.max(0, S.paid - S.total);
      S.kind = S.change > 0 ? 'cash' : 'exact';
      if (posLevel() >= 3) {
        fillAutoTray();
        note('✨ 거스름돈·영수증 자동 재계산', 780, 410);
      } else {
        renderTray();
      }
      if (S.idReturned) {
        $('csHandTxt').innerHTML = (S.change === 0 && S.needReceipt)
          ? '손님 손에<br>영수증을 건네주세요'
          : '손님 손에<br>거스름돈을 놓으세요';
      }
      handEl.classList.add('on');
      setControlsEnabled(true);
    }
    renderPosInfo();
  }

  // ---- 신분증 요청 & 담배 판매 거절 버튼 ----
  $('csAskIdBtn').addEventListener('click', () => {
    if (!S || !['scan', 'between', 'pay'].includes(S.phase) || !S.needCig || S.idAsked) return;
    S.idAsked = true;
    $('csAskIdBtn').disabled = true;
    beep(660, 0.06, 'sine', 0.06);

    const baseAsk = buildAskSpeech(S.needCig, S.needBag);

    if (S.idRefused) {
      S.idReturned = true;
      $('csSpeech').textContent = `${baseAsk} · 신분증을 안 가져왔는데 그냥 주시면 안 돼요?`;
      note('⚠️ 신분증 미소지! [🚫 담배 거절]을 누르세요', 310, 160);
      setHint('신분증이 없다는데… 어떻게 하시겠어요?');
      return;
    }

    $('csSpeech').textContent = `${baseAsk} · 신분증 여기 있어요~`;
    spawnIdCard();
    setHint('얼굴을 대조해 판단하세요. 팔면 스캔, 안 팔면 [🚫 담배 거절] · 신분증은 손님 손에 반납!');
  });

  $('csRejectCigBtn').addEventListener('click', () => {
    if (!S || !['scan', 'between', 'pay'].includes(S.phase) || !S.needCig || S.cigRejected) return;
    if (!S.idAsked) {
      note('먼저 [🪪 신분증] 버튼으로 확인부터 하세요!', 310, 160);
      beep(200, 0.15, 'sawtooth', 0.05);
      return;
    }

    const wasScanned = S.cigDone;
    S.cigDone = true;
    S.cigRejected = true;
    S.illegalSale = false;
    S.need--;
    S.total -= S.needCig.price;

    S.items.filter(i => i.fromRack && i.product.id !== 'bag').forEach(removeItem);

    if (wasScanned) {
      S.scanned = Math.max(0, S.scanned - 1);
      S.runTotal = Math.max(0, S.runTotal - S.needCig.price);
      $('csTotal').textContent = won(S.runTotal);
      lcdList.insertAdjacentHTML('beforeend',
        `<div class="cs-lcd-line" style="color:#fca5a5;"><span>↩️ ${S.needCig.name} 취소</span><span>-${S.needCig.price.toLocaleString()}</span></div>`);
      lcdList.scrollTop = lcdList.scrollHeight;
      repackBagItems();
    }

    $('csRejectCigBtn').disabled = true;
    updateOrderMemo();

    if (S.idValid) {
      $('csSpeech').textContent = '아니 제 신분증 맞는데 왜 안 팔아요?!';
      note('😤 정상 신분증을 거절했습니다!', 310, 160);
      beep(180, 0.25, 'sawtooth', 0.06);
    } else {
      $('csSpeech').textContent = S.idReturned
        ? '칫, 들켰네… 그냥 다른 것만 계산해 주세요.'
        : '칫, 들켰네… 신분증 돌려주시고 다른 것만 계산해 주세요.';
      note('🛡️ 미성년자/도용 차단 성공!', 310, 160);
      beep(880, 0.08, 'triangle', 0.07);
      beep(1175, 0.12, 'triangle', 0.07, 0.08);
    }

    if (S.phase === 'pay') {
      recalcAfterCigCancel();
    } else {
      checkAllScanned();
    }
  });

  // 서랍 버튼
  $('csDrawer').innerHTML = DRAWER.map(v => `
    <button class="cs-slot ${v < 1000 ? 'coinslot' : ''}" data-v="${v}">${moneyHTML(v, '')}</button>
  `).join('');

  function moneyHTML(v, extra = '') {
    const label = v >= 1000 ? v.toLocaleString() : String(v);
    return `<div class="cs-money ${v >= 1000 ? 'bill' : 'coin'} ${DENOM_CLASS[v]} ${extra}">${label}<small>원</small></div>`;
  }

  // ---- 스케일 맞춤 ----
  function fit() {
    const aw = viewEl.clientWidth - 16, ah = viewEl.clientHeight - 16;
    if (aw <= 0 || ah <= 0) return;
    const s = Math.min(aw / W, ah / H, 1.25);
    fitEl.style.width = `${W * s}px`;
    fitEl.style.height = `${H * s}px`;
    stage.style.transform = `scale(${s})`;
  }
  new ResizeObserver(fit).observe(viewEl);
  window.addEventListener('resize', fit);

  function toLogical(e) {
    const r = stage.getBoundingClientRect();
    const s = r.width / W || 1;
    return { x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s };
  }

  // ---- 게임 상태 ----
  let S = null;
  let tray = [];
  let drag = null;
  let hovered = null;
  let zTop = 10;
  let ghost = null;
  let customerNo = 0;
  let combo = 0;
  const stats = { served: 0, perfect: 0, earned: 0, lost: 0, fined: 0 };

  function setHint(text) { $('csHint').textContent = text; }
  function renderStats() {
    $('csStats').innerHTML =
      `응대 <b>${stats.served}</b>명 · 정확 <b>${stats.perfect}</b>회 · 누적 수익 <b>+${stats.earned.toLocaleString()}원</b> · 오차 손실 <b>-${stats.lost.toLocaleString()}원</b> · 단속 <b>${stats.fined || 0}</b>회`;
  }

  function buildAskSpeech(needCig, needBag) {
    if (needCig && needBag) return `${needCig.name} 한 갑이랑 봉투 주세요.`;
    if (needCig) return `${needCig.name} 한 갑 주세요.`;
    if (needBag) return '봉투도 하나 주세요.';
    return pick(GREETINGS);
  }

  // ---- 상품 및 스마트폰 바코드 지오메트리 ----
  function barcodeDiff(it) {
    const a = (((it.rot + it.phi) % 180) + 180) % 180;
    return Math.min(a, 180 - a);
  }
  function stickerCenter(it) {
    const r = (it.rot * Math.PI) / 180;
    return { x: it.x - 18 * Math.sin(r), y: it.y + 18 * Math.cos(r) };
  }
  function insideScanner(p) {
    return p.x > SCANNER.x + 8 && p.x < SCANNER.x + SCANNER.w - 8 && p.y > SCANNER.y + 4 && p.y < SCANNER.y + SCANNER.h - 4;
  }
  function renderItem(it) {
    it.el.style.transform = `translate(${it.x - ITEM_SIZE / 2}px, ${it.y - ITEM_SIZE / 2}px) rotate(${it.rot}deg) scale(${it.scale})`;
  }

  function makeItem(product, x, y, extraClass = '') {
    const it = {
      product, x, y, rot: 0, phi: rand(25, 155), scale: 1,
      scanned: false, dwell: 0, el: null, fromRack: false, warned: false, isPayBarcode: false
    };
    do { it.rot = rand(0, 360); } while (barcodeDiff(it) < 30);
    const el = document.createElement('div');
    el.className = `cs-item ${extraClass}`.trim();
    el.style.background = product.bg;
    el.innerHTML = `
      <div class="cs-item-icon">${product.icon}</div>
      <div class="cs-item-name">${product.name}</div>
      <div class="cs-barcode" style="transform: rotate(${it.phi}deg)"></div>
      <div class="cs-rot-handle" title="드래그해서 회전">⟳</div>`;
    it.el = el;
    layer.appendChild(el);
    renderItem(it);

    el.addEventListener('pointerdown', (e) => {
      const activePhase = it.isPayBarcode ? 'pay' : 'scan';
      if (!S || S.phase !== activePhase || it.scanned) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const p = toLogical(e);
      it.el.style.zIndex = ++zTop;
      if (e.target.classList.contains('cs-rot-handle')) {
        drag = { it, mode: 'rotate', startAngle: Math.atan2(p.y - it.y, p.x - it.x), startRot: it.rot };
      } else {
        drag = { it, mode: 'move', dx: it.x - p.x, dy: it.y - p.y };
      }
      el.classList.add('dragging');
      hovered = it;
      beep(520, 0.04, 'sine', 0.04);
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag || drag.it !== it) return;
      const p = toLogical(e);
      if (drag.mode === 'move') {
        it.x = clamp(p.x + drag.dx, 44, 584);
        it.y = clamp(p.y + drag.dy, 70, 548);
      } else {
        const ang = Math.atan2(p.y - it.y, p.x - it.x);
        it.rot = drag.startRot + ((ang - drag.startAngle) * 180) / Math.PI;
      }
      renderItem(it);
    });
    const end = () => {
      if (drag && drag.it === it) drag = null;
      el.classList.remove('dragging');
      if (it.fromRack && !it.scanned && S && S.phase === 'scan' && it.y < 140) {
        removeItem(it);
        beep(380, 0.05, 'sine', 0.05);
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('pointerenter', () => { hovered = it; });
    el.addEventListener('pointerleave', () => { if (hovered === it && !drag) hovered = null; });
    el.addEventListener('wheel', (e) => {
      const activePhase = it.isPayBarcode ? 'pay' : 'scan';
      if (!S || S.phase !== activePhase || it.scanned) return;
      e.preventDefault();
      it.rot += e.deltaY < 0 ? -SCROLL_STEP : SCROLL_STEP;
      renderItem(it);
    }, { passive: false });
    return it;
  }

  function removeItem(it) {
    S.items = S.items.filter(i => i !== it);
    it.el.remove();
    if (hovered === it) hovered = null;
    if (drag && drag.it === it) drag = null;
  }

  function getScanBlockReason(it) {
    if (!it.fromRack) return null;
    if (it.product.id === 'bag') {
      return (S.needBag && !S.bagDone) ? null : '봉투는 주문하지 않았어요!';
    }
    if (!S.needCig || S.cigDone || it.product.id !== S.needCig.id) {
      return '주문한 담배가 아니에요!';
    }
    return null;
  }

  function renderPosInfo() {
    if (!S) return;
    const lv = posLevel();
    const paying = S.phase === 'pay' || S.phase === 'result';
    const paidEl = $('csPaid'), chEl = $('csChangeHint');
    if ((S.kind === 'card' || S.kind === 'mobile') && paying) {
      const icon = S.kind === 'mobile' ? '📱' : '💳';
      const waitTxt = S.kind === 'mobile' ? '📱 바코드 대기' : '💳 카드 대기';
      paidEl.textContent = S.phase === 'result' ? `${icon} ${won(S.total)}` : waitTxt;
      chEl.textContent = '없음';
      return;
    }
    paidEl.textContent = !paying ? '-' : (lv >= 1 || S.phase === 'result') ? won(S.paid) : '🔒 직접 세기';
    chEl.textContent = S.phase === 'result' ? won(S.change) : lv >= 2 ? (S.phase === 'pay' ? won(S.change) : '?') : '🔒 직접 계산';
  }

  function crackdown(extraRows = '') {
    $('csIdActions').classList.remove('show');
    const fine = Math.max(100, Math.round((S.total * cashCommission()) / 10) * 10);
    loseMoney(fine, '🚨 미성년자 담배 판매 벌금');
    stats.lost += fine; stats.fined = (stats.fined || 0) + 1;
    const hadCombo = combo > 0; combo = 0;
    S.suspended = true;
    S.nextAt = Date.now() + SUSPEND_MS;
    const why = S.idRefused ? '신분증 미소지 손님에게 판매' : S.idAsked ? '신분증 불일치(도용) 확인 후 판매' : '신분증 확인 없이 판매';
    $('csSpeech').textContent = '고마워요~ (싱긋)';
    setHint('🚫 영업정지 60초! 다음부터는 신분증을 꼼꼼히 보세요.');
    beep(180, 0.4, 'sawtooth', 0.08);
    renderPosInfo(); renderCombo(); renderStats();
    resultEl.classList.add('bad');
    resultEl.innerHTML = `
      <h3>🚨 단속 적발! 미성년자 담배 판매</h3>
      <table>
        <tr><td>합계</td><td>${won(S.total)}</td></tr>
        <tr><td>적발 사유</td><td>${why}</td></tr>
        ${extraRows}
      </table>
      <div class="delta lose">벌금 -${fine.toLocaleString()}원${hadCombo ? ' · 💔 콤보 제거' : ''} · 🚫 영업정지 60초</div>
      <div class="cs-wait" id="csWaitTxt"></div>`;
    resultEl.classList.add('on');
    updateWaitText();
  }

  function finishAuto() {
    S.phase = 'result';
    $('csIdActions').classList.remove('show');
    setControlsEnabled(false);
    readerEl.classList.remove('on', 'hot');
    $('csReaderTxt').textContent = readerIdleText();
    stats.served++;
    if (S.illegalSale) { crackdown(); return; }
    combo++;
    const mult = comboMult(combo), rate = cashCommission();
    const reward = Math.max(100, Math.round((S.total * rate * mult) / 10) * 10);
    addMoney(reward, '🧾 계산 수익', false);
    stats.earned += reward;

    const isCard = S.kind === 'card';
    const isMobile = S.kind === 'mobile';
    $('csSpeech').textContent = isMobile
      ? '간편결제 완료됐네요~ 수고하세요!'
      : isCard
        ? '결제됐네요~ 영수증은 버려주세요!'
        : '딱 맞게 드렸어요, 영수증은 괜찮아요!';

    S.nextAt = Date.now() + cashInterval() * 1000;
    setHint('정산 완료! 다음 손님을 기다리세요.');
    playSound('triple');
    renderPosInfo(); renderCombo(); renderStats();
    resultEl.classList.remove('bad');

    const title = isMobile ? '📱 바코드 간편결제 완료!' : isCard ? '💳 IC 카드 승인 완료!' : '💵 정확히 맞춰 낸 손님!';
    const methodLabel = isMobile ? '스마트폰 바코드 페이 (전자영수증)' : isCard ? '신용카드 일시불 (전자영수증)' : '현금 (거스름돈·영수증 없음)';

    resultEl.innerHTML = `
      <h3>${title}</h3>
      <table>
        <tr><td>합계</td><td>${won(S.total)}</td></tr>
        <tr><td>결제</td><td>${methodLabel}</td></tr>
      </table>
      <div class="delta good">수수료 +${reward.toLocaleString()}원 (${Math.round(rate * 100)}% × 콤보 ${combo} → ${mult.toFixed(1)}배)</div>
      <div class="cs-wait" id="csWaitTxt"></div>`;
    resultEl.classList.add('on');
    updateWaitText();
  }

  function updateOrderMemo() {
    if (!S) return;
    const cigTxt = S.needCig ? (S.cigDone ? `<s>🚬 ${S.needCig.name}</s> ` : `<b>🚬 ${S.needCig.name} 1갑</b> `) : '';
    const bagTxt = S.needBag ? (S.bagDone ? `<s>🛍️ 봉투</s> ` : `<b>🛍️ 봉투 1장</b> `) : '';
    $('csOrder').innerHTML = `📝 주문 메모: ${cigTxt}${bagTxt}${!S.needCig && !S.needBag ? '담배·봉투 없음 ' : ''}· 매대에서 꺼내 스캔`;
  }

  // ---- 새 손님 ----
  function newCustomer() {
    customerNo++;
    layer.innerHTML = '';
    tray = [];
    drag = null; hovered = null;
    resultEl.classList.remove('on', 'bad');
    handEl.classList.remove('on', 'hot', 'thanks');
    $('csHandTxt').innerHTML = '손님 손에<br>거스름돈을 놓으세요';
    readerEl.classList.remove('on', 'hot');
    $('csReaderTxt').textContent = readerIdleText();
    lcdList.innerHTML = `<div class="cs-lcd-empty">상품을 스캔하세요…</div>`;

    const avatar = pick(CUSTOMERS);
    const needCig = Math.random() < 0.34 ? pick(CIGS) : null;
    const needBag = Math.random() < 0.35;
    const kind = rollPayKind();
    // 현금(cash/exact) 손님만 종이 영수증 대상 (담배 구매 시 필수, 그 외 50%)
    const isCashKind = kind === 'cash' || kind === 'exact';
    const needReceipt = isCashKind ? (!!needCig || Math.random() < 0.5) : false;

    let idValid = true, idRefused = false, idEmoji = avatar;
    if (needCig) {
      const r = Math.random();
      if (r < 0.60) {
        idValid = true;
      } else if (r < 0.85) {
        idValid = false;
        idEmoji = pick(CUSTOMERS.filter(c => c !== avatar));
      } else {
        idValid = false;
        idRefused = true;
      }
    }

    let count = needCig ? ri(1, 3) : ri(3, 5);
    if (needBag && count < 1) count = ri(1, 2);
    const picks = Array.from({ length: count }, () => pick(pool));
    const pts = [];
    const items = picks.map((prod) => {
      let x = 0, y = 0;
      for (let t = 0; t < 80; t++) {
        x = rand(ITEM_ZONE.x1, ITEM_ZONE.x2);
        y = rand(ITEM_ZONE.y1, ITEM_ZONE.y2);
        if (pts.every(q => Math.hypot(q.x - x, q.y - y) > 94)) break;
      }
      pts.push({ x, y });
      return makeItem(prod, x, y);
    });

    S = {
      phase: 'scan',
      arriveAt: Date.now(), comboTimedOut: false, nextAt: 0,
      items,
      payPhone: null,
      avatar,
      needCig, needBag, needReceipt, cigDone: false, cigRejected: false, bagDone: false,
      idAsked: false, idValid, idRefused, idEmoji,
      idReturned: !needCig,
      illegalSale: false,
      suspended: false,
      extraThrown: false,
      kind,
      need: picks.length + (needCig ? 1 : 0) + (needBag ? 1 : 0),
      limit: cashComboTimeout() + (needCig ? 12000 : 0) + (needBag ? 4000 : 0),
      total: sumMoney(picks.map(p => p.price)) + (needCig ? needCig.price : 0) + (needBag ? BAG_PRODUCT.price : 0),
      runTotal: 0,
      scanned: 0,
      paid: 0, pieces: [], change: 0
    };

    $('csAvatar').textContent = avatar;
    $('csCustNo').textContent = `손님 #${customerNo}`;
    $('csPosCust').textContent = `손님 #${customerNo}`;

    const idActions = $('csIdActions');
    idActions.classList.toggle('show', !!needCig);
    $('csAskIdBtn').disabled = false;
    $('csRejectCigBtn').disabled = false;

    $('csSpeech').textContent = buildAskSpeech(needCig, needBag);
    updateOrderMemo();
    $('csTotal').textContent = '0원';
    renderPosInfo();

    setHint(needCig
      ? '🚬 담배 구매 손님입니다! 상단 [🪪 신분증] 버튼으로 얼굴 대조 후 신분증을 손님 손에 돌려주세요.'
      : '상품을 드래그해 스캐너에 올리고, ⟳ 손잡이(또는 휠·Q/E)로 돌려 바코드를 빨간 선과 맞추세요.');
    renderTray();
    renderStats();
    renderCombo();
    setControlsEnabled(false);
  }

  // ---- 스캔 완료 후 2% 확률 추가 투척 ----
  function maybeThrowExtraItems() {
    if (S.extraThrown || Math.random() >= 0.02) return false;
    S.extraThrown = true;
    const addCount = ri(1, 2);
    const extras = Array.from({ length: addCount }, () => pick(pool));

    extras.forEach((prod, idx) => {
      const x = clamp(220 + idx * 110 + rand(-25, 25), ITEM_ZONE.x1, ITEM_ZONE.x2);
      const y = clamp(240 + rand(-30, 30), ITEM_ZONE.y1, ITEM_ZONE.y2);
      const it = makeItem(prod, x, y);
      S.items.push(it);
      S.need++;
      S.total += prod.price;
    });

    S.limit += 8000;
    $('csSpeech').textContent = '앗, 잠깐만요! 이것도 같이 찍어주세요!';
    note('💦 추가 상품 투척!', 300, 190);
    beep(660, 0.08, 'triangle', 0.07);
    beep(880, 0.1, 'triangle', 0.07, 0.07);
    setHint('손님이 물건을 추가로 올려놓았습니다! 마저 스캔하세요.');
    return true;
  }

  function checkAllScanned() {
    if (S.scanned < S.need) return;
    if (maybeThrowExtraItems()) return;

    if (S.idAsked && !S.idReturned) {
      setHint('🪪 신분증을 드래그해서 손님 손(🖐️)에 돌려주세요!');
      return;
    }

    S.phase = 'between';
    S.items.filter(i => !i.scanned).forEach(removeItem);
    if (!S.needCig || S.cigRejected) {
      $('csIdActions').classList.remove('show');
    }
    setHint('전부 스캔 완료!');
    setTimeout(startPayPhase, 650);
  }

  // ---- 스캔 ----
  function scanItem(it) {
    if (it.product.id === 'bag') S.bagDone = true;
    else if (it.fromRack) { S.cigDone = true; if (!S.idValid) S.illegalSale = true; }
    it.scanned = true;
    S.scanned++;
    if (drag && drag.it === it) drag = null;
    it.el.classList.remove('dragging', 'aligned');
    it.el.classList.add('scanned');
    updateOrderMemo();

    beep(1760, 0.12, 'square', 0.06);
    glass.classList.remove('flash'); void glass.offsetWidth; glass.classList.add('flash');
    note('삑!', it.x, it.y - 40);

    const slot = S.scanned - 1;
    it.scale = 0.62;
    it.rot = rand(-12, 12);
    it.x = BAG.x + 34 + (slot % 4) * 48;
    it.y = BAG.y + 44 + Math.floor(slot / 4) * 58;
    renderItem(it);

    if (S.scanned === 1) lcdList.innerHTML = '';
    S.runTotal += it.product.price;
    lcdList.insertAdjacentHTML('beforeend',
      `<div class="cs-lcd-line"><span>${it.product.icon} ${it.product.name}</span><span>${it.product.price.toLocaleString()}</span></div>`);
    lcdList.scrollTop = lcdList.scrollHeight;
    $('csTotal').textContent = won(S.runTotal);

    checkAllScanned();
  }

  // ---- 스마트폰 간편결제 바코드 스캔 완료 ----
  function scanMobileBarcode(phoneIt) {
    if (S.idAsked && !S.idReturned) {
      if (!phoneIt.warned) {
        phoneIt.warned = true;
        note('🪪 먼저 신분증을 손님 손에 돌려주세요!', phoneIt.x, phoneIt.y - 45);
        beep(180, 0.2, 'sawtooth', 0.05);
      }
      phoneIt.dwell = 0;
      return;
    }
    phoneIt.scanned = true;
    if (drag && drag.it === phoneIt) drag = null;
    phoneIt.el.classList.remove('dragging', 'aligned');
    beep(1760, 0.12, 'square', 0.06);
    glass.classList.remove('flash'); void glass.offsetWidth; glass.classList.add('flash');
    note('📱 바코드 승인!', phoneIt.x, phoneIt.y - 45);
    setTimeout(() => {
      if (S && S.phase === 'pay') {
        phoneIt.el.remove();
        S.payPhone = null;
        finishAuto();
      }
    }, 280);
  }

  function note(text, x, y) {
    const n = document.createElement('div');
    n.className = 'cs-note';
    n.textContent = text;
    n.style.left = `${x}px`; n.style.top = `${y}px`;
    stage.appendChild(n);
    setTimeout(() => n.remove(), 900);
  }

  // ---- 실물 신용카드 생성 및 리더기 긁기 ----
  function spawnCreditCard() {
    const cc = document.createElement('div');
    cc.className = 'cs-creditcard';
    cc.style.left = '260px';
    cc.style.top = '260px';
    cc.innerHTML = `
      <div class="cs-cc-top"><span>CONVENIENCE CARD</span><div class="cs-cc-chip"></div></div>
      <div class="cs-cc-num">4921 •••• •••• 8042</div>`;
    layer.appendChild(cc);

    let ccDrag = null, sw = null;
    const idleTxt = '💳 카드를 리더기 위에서 쭉 긁으세요 ↔';
    const inBand = (p) => p.y > SWIPE_BAND.y1 && p.y < SWIPE_BAND.y2 && p.x > READER.x && p.x < READER.x + READER.w;
    const resetSwipe = () => { sw = null; readerEl.classList.remove('hot'); $('csReaderTxt').textContent = idleTxt; };

    cc.addEventListener('pointerdown', (e) => {
      if (!S || S.phase !== 'pay' || S.cardSwiped) return;
      if (S.idAsked && !S.idReturned) {
        note('🪪 먼저 신분증을 손님 손에 돌려주세요!', 310, 160);
        beep(180, 0.2, 'sawtooth', 0.05);
        return;
      }
      e.preventDefault();
      cc.setPointerCapture(e.pointerId);
      cc.classList.add('dragging');
      const p = toLogical(e);
      ccDrag = { dx: parseFloat(cc.style.left) - p.x, dy: parseFloat(cc.style.top) - p.y };
      beep(520, 0.04, 'sine', 0.04);
    });

    cc.addEventListener('pointermove', (e) => {
      if (!ccDrag || S.cardSwiped) return;
      const p = toLogical(e);
      const nx = clamp(p.x + ccDrag.dx, 70, W - 70);
      const ny = clamp(p.y + ccDrag.dy, 70, H - 40);
      cc.style.left = `${nx}px`;
      cc.style.top = `${ny}px`;

      if (inBand({ x: nx, y: ny })) {
        const now = performance.now();
        if (!sw || now - sw.t0 > SWIPE_MAX_MS) sw = { t0: now, min: nx, max: nx };
        sw.min = Math.min(sw.min, nx); sw.max = Math.max(sw.max, nx);
        const span = sw.max - sw.min;
        readerEl.classList.add('hot');
        $('csReaderTxt').textContent = `💳 긁는 중… ${Math.min(100, Math.round((span / SWIPE_DIST) * 100))}%`;
        if (span >= SWIPE_DIST) {
          if (now - sw.t0 < SWIPE_MIN_MS) {
            note('너무 빨라요! 다시 긁으세요', 820, 510);
            beep(180, 0.15, 'sawtooth', 0.05);
            sw = null;
            return;
          }
          S.cardSwiped = true;
          ccDrag = null;
          cc.classList.remove('dragging');
          readerEl.classList.remove('hot');
          $('csReaderTxt').textContent = '⏳ 승인 중…';
          beep(980, 0.07, 'sine', 0.07);
          beep(1320, 0.08, 'triangle', 0.07, 0.08);
          setTimeout(() => { if (S && S.phase === 'pay') { cc.remove(); finishAuto(); } }, 380);
        }
      } else if (sw) {
        resetSwipe();
      }
    });

    const endCard = () => {
      if (!ccDrag) return;
      ccDrag = null;
      cc.classList.remove('dragging');
      if (!S.cardSwiped) resetSwipe();
    };
    cc.addEventListener('pointerup', endCard);
    cc.addEventListener('pointercancel', endCard);
  }

  // ---- 결제 단계 ----
  function startPayPhase() {
    if (S.total <= 0) {
      S.phase = 'result';
      $('csIdActions').classList.remove('show');
      $('csSpeech').textContent = '살 게 없네요. 수고하세요~';
      S.nextAt = Date.now() + cashInterval() * 1000;
      setHint('구매 상품이 없어 손님이 돌아갔습니다.');
      resultEl.classList.remove('bad');
      resultEl.innerHTML = `
        <h3>👋 거래 종료 (구매 품목 없음)</h3>
        <div class="delta good">판매 거절 처리 완료 · 다음 손님을 기다리세요.</div>
        <div class="cs-wait" id="csWaitTxt"></div>`;
      resultEl.classList.add('on');
      updateWaitText();
      return;
    }

    const pay = S.kind === 'cash'
      ? makePayment(S.total)
      : S.kind === 'exact'
        ? { paid: S.total, pieces: decompose(S.total) }
        : { paid: S.total, pieces: [] };

    S.paid = pay.paid; S.pieces = pay.pieces; S.change = pay.paid - S.total;
    S.phase = 'pay';
    renderPosInfo();

    // 1. 스마트폰 바코드 간편결제 손님 (전자영수증)
    if (S.kind === 'mobile') {
      const appName = pick(['한빛페이', '크레용페이', '서해페이', '토스페이']);
      $('csSpeech').textContent = `${appName} 바코드로 결제할게요~`;
      const phone = makeItem({ icon: '📱', name: appName, price: S.total, bg: '#0f172a' }, 260, 250, 'phone-pay');
      phone.isPayBarcode = true;
      S.payPhone = phone;
      beep(780, 0.07, 'sine', 0.06);
      setHint(`손님이 내민 스마트폰 [${appName}] 바코드를 스캐너 빨간 선에 맞춰 찍으세요!`);
      return;
    }

    // 2. 카드 결제 손님 (전자영수증)
    if (S.kind === 'card') {
      $('csSpeech').textContent = '카드로 계산할게요~ (카드를 건넨다)';
      readerEl.classList.add('on');
      $('csReaderTxt').textContent = '💳 카드를 리더기 위에서 쭉 긁으세요 ↔';
      spawnCreditCard();
      beep(780, 0.07, 'sine', 0.06);
      setHint('신용카드를 드래그해 POS 리더기 위를 가로로 쭉 긁으세요! (너무 빠르거나 느리면 실패)');
      return;
    }

    // 3. 현금 결제 손님
    pay.pieces.forEach((v, k) => {
      const el = document.createElement('div');
      const cols = 3;
      const x = 110 + (k % cols) * 120 + rand(-12, 12);
      const y = 200 + Math.floor(k / cols) * 76 + rand(-8, 8);
      el.className = `cs-money cs-pile ${v >= 1000 ? 'bill' : 'coin'} ${DENOM_CLASS[v]}`;
      el.style.cssText = `left:${x}px; top:${y}px; --r:${rand(-16, 16)}deg; animation-delay:${k * 70}ms;`;
      el.innerHTML = `${v >= 1000 ? v.toLocaleString() : v}<small>원</small>`;
      layer.appendChild(el);
    });

    // 딱 맞게 냈고 영수증도 필요 없는 손님만 즉시 자동 정산
    if ((S.kind === 'exact' || S.change <= 0) && !S.needReceipt) {
      finishAuto();
      return;
    }

    const autoChange = posLevel() >= 3;
    if (autoChange) {
      fillAutoTray();
    } else {
      renderTray();
    }

    const rcptTail = S.needReceipt ? ' 영수증도 주세요~' : ' 영수증은 괜찮아요.';
    if (S.change <= 0) {
      $('csSpeech').textContent = `딱 맞게 드릴게요.${rcptTail}`;
      $('csHandTxt').innerHTML = '손님 손에<br>영수증을 건네주세요';
    } else {
      $('csSpeech').textContent = (posLevel() >= 1 ? `${won(S.paid)} 드릴게요. 거스름돈 주세요!` : '여기요~ 거스름돈 주세요!') + rcptTail;
      $('csHandTxt').innerHTML = S.needReceipt ? '손님 손에<br>거스름돈·영수증 전달' : '손님 손에<br>거스름돈을 놓으세요';
    }
    handEl.classList.add('on');
    setControlsEnabled(true);

    if (autoChange) {
      [1318.5, 1760, 2093, 2637].forEach((f, idx) => beep(f, 0.09, 'triangle', 0.07, idx * 0.045));
      note(S.needReceipt ? '✨ 거스름돈·영수증 자동 생성' : '✨ 거스름돈 자동 생성', 780, 410);
      setHint('자동으로 준비되었습니다! 트레이에서 [잡고 손님 손으로 드래그]하세요.');
    } else {
      beep(880, 0.08, 'triangle', 0.08);
      beep(1175, 0.12, 'triangle', 0.08, 0.08);
      const rcptHint = S.needReceipt ? ' + [🧾 영수증] 버튼 클릭 후' : '';
      setHint((S.change <= 0 ? '딱 맞게 낸 손님입니다! [🧾 영수증] 버튼을 눌러' : '거스름돈을 꺼낸 뒤' + rcptHint) + ' [잡고 손님 손으로 드래그]!');
    }
  }

  function setControlsEnabled(on) {
    document.querySelectorAll('#csDrawer .cs-slot').forEach(b => { b.disabled = !on; });
    $('csTrayClear').disabled = !on;
    $('csAddRcpt').disabled = !on;
  }

  // ---- 서랍 / 영수증 / 트레이 ----
  $('csDrawer').addEventListener('click', (e) => {
    const btn = e.target.closest('.cs-slot');
    if (!btn || !S || S.phase !== 'pay') return;
    if (tray.length >= 24) return;
    const v = Number(btn.dataset.v);
    tray.push(v);
    beep(v >= 1000 ? 600 : 1400, 0.05, 'triangle', 0.06);
    renderTray();
  });
  $('csAddRcpt').addEventListener('click', () => {
    if (!S || S.phase !== 'pay') return;
    if (tray.includes('receipt')) {
      note('이미 영수증이 트레이에 있어요!', 820, 460);
      return;
    }
    tray.push('receipt');
    beep(1200, 0.04, 'sine', 0.05);
    beep(1500, 0.05, 'sine', 0.05, 0.04);
    renderTray();
  });
  trayBody.addEventListener('click', (e) => {
    const chip = e.target.closest('.cs-chip');
    if (!chip || !S || S.phase !== 'pay') return;
    tray.splice(Number(chip.dataset.i), 1);
    beep(380, 0.05, 'sine', 0.05);
    renderTray();
  });
  $('csTrayClear').addEventListener('click', () => {
    if (!S || S.phase !== 'pay') return;
    tray = [];
    renderTray();
  });

  function renderTray() {
    trayBody.innerHTML = tray.length
      ? tray.map((v, i) => v === 'receipt'
        ? `<div class="cs-money cs-chip rcpt" data-i="${i}">🧾 영수증</div>`
        : `<div class="cs-money cs-chip ${v >= 1000 ? 'bill' : 'coin'} ${DENOM_CLASS[v]}" data-i="${i}">${v >= 1000 ? v.toLocaleString() : v}</div>`
      ).join('')
      : `<span class="cs-empty">거스름돈이나 영수증을 담아 건네세요.</span>`;
    $('csTraySum').textContent = won(sumMoney(tray));
    const ready = S && S.phase === 'pay' && tray.length > 0;
    handover.classList.toggle('ready', !!ready);
    handover.textContent = ready ? '🖐️ 잡고 손님 손으로 드래그' : '🖐️ 담으면 건넬 수 있어요';
  }

  // ---- 드래그로 건네주기 ----
  function overHand(e) {
    const p = toLogical(e);
    return p.x > HAND.x - 12 && p.x < HAND.x + HAND.w + 12 && p.y > HAND.y - 12 && p.y < HAND.y + HAND.h + 12;
  }
  function moveGhost(e) {
    const p = toLogical(e);
    ghost.style.left = `${p.x}px`; ghost.style.top = `${p.y}px`;
  }
  handover.addEventListener('pointerdown', (e) => {
    if (!S || S.phase !== 'pay' || tray.length === 0) return;
    if (S.idAsked && !S.idReturned) {
      note('🪪 먼저 신분증을 손님 손에 돌려주세요!', 310, 160);
      beep(180, 0.2, 'sawtooth', 0.05);
      return;
    }
    e.preventDefault();
    handover.setPointerCapture(e.pointerId);
    ghost = document.createElement('div');
    ghost.className = 'cs-ghost';
    const mSum = sumMoney(tray);
    const hasRcpt = tray.includes('receipt');
    ghost.textContent = mSum > 0
      ? `💵 ${won(mSum)}${hasRcpt ? ' + 🧾' : ''}`
      : '🧾 영수증';
    stage.appendChild(ghost);
    moveGhost(e);
    beep(700, 0.05, 'sine', 0.05);
  });
  handover.addEventListener('pointermove', (e) => {
    if (!ghost) return;
    moveGhost(e);
    handEl.classList.toggle('hot', overHand(e));
  });
  const endHandover = (e) => {
    if (!ghost) return;
    const hit = e.type === 'pointerup' && overHand(e);
    ghost.remove(); ghost = null;
    handEl.classList.remove('hot');
    if (hit) giveChange();
  };
  handover.addEventListener('pointerup', endHandover);
  handover.addEventListener('pointercancel', endHandover);

  // ---- 정산 ----
  function giveChange() {
    const given = sumMoney(tray);
    const gaveReceipt = tray.includes('receipt');
    const diff = Math.abs(given - S.change);
    const rcptOk = gaveReceipt === !!S.needReceipt;
    S.phase = 'result';
    $('csIdActions').classList.remove('show');
    setControlsEnabled(false);
    stats.served++;

    handEl.classList.remove('thanks'); void handEl.offsetWidth; handEl.classList.add('thanks');

    if (S.illegalSale) {
      let extra = '';
      if (diff !== 0) { loseMoney(diff, '💸 잔돈 오차'); stats.lost += diff; extra += `<tr><td>잔돈 오차</td><td>${won(diff)}</td></tr>`; }
      if (!rcptOk) { extra += `<tr><td>영수증</td><td>${S.needReceipt ? '미지급' : '불필요 발급'}</td></tr>`; }
      crackdown(extra);
      return;
    }

    let title, deltaHTML, bad = false, speech;
    if (diff === 0 && rcptOk) {
      combo++;
      const mult = comboMult(combo);
      const rate = cashCommission();
      const reward = Math.max(100, Math.round((S.total * rate * mult) / 10) * 10);
      addMoney(reward, '🧾 계산 수익', false);
      stats.perfect++; stats.earned += reward;
      title = S.change === 0 ? '✅ 영수증 전달 완료!' : '✅ 거스름돈·응대 정확!';
      deltaHTML = `<div class="delta good">수수료 +${reward.toLocaleString()}원 (${Math.round(rate * 100)}% × 콤보 ${combo} → ${mult.toFixed(1)}배)</div>`;
      speech = pick(['감사합니다~ 수고하세요!', '오, 정확하네요!', '안녕히 계세요~']);
      playSound('triple');
      beep(1047, 0.1, 'triangle', 0.08, 0.12);
    } else {
      const hadCombo = combo > 0; combo = 0;
      bad = true;
      if (diff !== 0) {
        loseMoney(diff, '💸 잔돈 오차');
        stats.lost += diff;
      }
      if (diff !== 0 && !rcptOk) {
        title = '❌ 잔돈도 틀리고 영수증도 잘못됐어요';
        speech = '잔돈도 안 맞고 영수증도 말씀드린 거랑 다르네요…';
      } else if (diff !== 0) {
        title = given > S.change ? '❌ 거스름돈을 너무 많이 줬어요' : '❌ 거스름돈이 모자라요';
        speech = given > S.change ? '어… 더 주셨는데 감사합니다?' : '저기, 잔돈이 모자란데요?';
      } else {
        title = S.needReceipt ? '❌ 영수증을 안 주셨어요' : '❌ 영수증은 버려달라고 했는데…';
        speech = S.needReceipt ? '어, 영수증 같이 달라고 했는데요?' : '영수증은 괜찮다고 했는데 주셨네요…';
      }
      const loseTxt = diff !== 0 ? `차액 ${diff.toLocaleString()}원 차감` : '영수증 응대 실수';
      deltaHTML = `<div class="delta lose">${loseTxt}${hadCombo ? ' · 💔 콤보 초기화' : ''}</div>`;
      beep(180, 0.35, 'sawtooth', 0.07);
    }

    $('csSpeech').textContent = speech;
    renderPosInfo();
    S.nextAt = Date.now() + cashInterval() * 1000;
    setHint('다음 손님이 올 때까지 잠깐 숨 돌리세요!');
    renderCombo();
    renderStats();

    resultEl.classList.toggle('bad', bad);
    resultEl.innerHTML = `
      <h3>${title}</h3>
      <table>
        <tr><td>합계</td><td>${won(S.total)}</td></tr>
        <tr><td>손님이 낸 돈</td><td>${won(S.paid)}</td></tr>
        <tr><td>정답 거스름돈</td><td>${won(S.change)}</td></tr>
        <tr><td>내가 건넨 돈</td><td>${won(given)}</td></tr>
        <tr><td>영수증</td><td>${S.needReceipt ? '필요' : '불필요'} → ${gaveReceipt ? '지급함' : '안 줌'}</td></tr>
      </table>
      ${deltaHTML}
      <div class="cs-wait" id="csWaitTxt"></div>`;
    resultEl.classList.add('on');
    updateWaitText();
  }

  // ---- 키보드: Q/E 로 잡은 상품 / 스마트폰 회전 ----
  window.addEventListener('keydown', (e) => {
    if (!viewEl.classList.contains('active') || !S) return;
    if (S.phase !== 'scan' && !(S.phase === 'pay' && S.payPhone)) return;
    const target = drag ? drag.it : hovered;
    if (!target || target.scanned) return;
    const k = e.key.toLowerCase();
    if (k === 'q') { target.rot -= 8; renderItem(target); }
    else if (k === 'e') { target.rot += 8; renderItem(target); }
  });

  // ---- 메인 루프: 바코드 정렬 감지 (상품 스캔 + 모바일 간편결제 바코드) ----
  let last = 0;
  function loop(ts) {
    requestAnimationFrame(loop);
    const dt = Math.min(64, ts - last || 16);
    last = ts;
    if (!S || !viewEl.classList.contains('active')) return;

    if (S.phase === 'pay' && S.payPhone && !S.payPhone.scanned) {
      const ph = S.payPhone;
      const aligned = barcodeDiff(ph) <= ANGLE_TOL;
      ph.el.classList.toggle('aligned', aligned);
      const ready = aligned && insideScanner(stickerCenter(ph));
      if (ready) {
        ph.dwell += dt;
        if (ph.dwell >= DWELL_MS) scanMobileBarcode(ph);
      } else {
        ph.dwell = 0;
        ph.warned = false;
      }
      glass.classList.toggle('ok', ready);
      return;
    }

    if (S.phase !== 'scan') {
      glass.classList.remove('ok');
      return;
    }

    let anyReady = false;
    for (const it of [...S.items]) {
      if (it.scanned) continue;
      const aligned = barcodeDiff(it) <= ANGLE_TOL;
      it.el.classList.toggle('aligned', aligned);
      const inGlass = aligned && insideScanner(stickerCenter(it));
      const blockReason = inGlass ? getScanBlockReason(it) : null;
      const ready = inGlass && !blockReason;

      if (inGlass && blockReason && !it.warned) {
        it.warned = true;
        note(blockReason, it.x, it.y - 40);
        beep(180, 0.2, 'sawtooth', 0.05);
      }
      if (!inGlass) it.warned = false;

      if (ready) {
        anyReady = true;
        it.dwell += dt;
        if (it.dwell >= DWELL_MS) scanItem(it);
      } else {
        it.dwell = 0;
      }
    }
    glass.classList.toggle('ok', anyReady);
  }
  requestAnimationFrame(loop);

  // ---- 콤보 / 손님 대기 ----
  function comboMult(c) { return Math.min(cashComboMax(), 1 + c * COMBO_STEP); }
  function renderCombo() {
    const chip = $('csCombo');
    chip.textContent = combo > 0 ? `🔥 ${combo}콤보 ×${comboMult(combo).toFixed(1)}` : 'COMBO 0';
    chip.classList.toggle('on', combo > 0);
    let pct = 0;
    if (combo > 0) {
      const active = S && ['scan', 'between', 'pay'].includes(S.phase) && !S.comboTimedOut;
      pct = active ? Math.max(0, 1 - (Date.now() - S.arriveAt) / S.limit) * 100 : 100;
    }
    $('csComboFill').style.width = `${pct}%`;
  }
  function updateWaitText() {
    const el = $('csWaitTxt');
    if (!el || !S) return;
    const sec = Math.max(0, Math.ceil((S.nextAt - Date.now()) / 1000));
    el.textContent = S.suspended ? `🚫 영업정지 중 · 영업 재개까지 ${sec}초` : `⏳ 다음 손님 도착까지 ${sec}초`;
  }
  setInterval(() => {
    if (!S) return;
    const now = Date.now();
    if (S.phase === 'result') {
      if (S.nextAt && now >= S.nextAt) { newCustomer(); return; }
      updateWaitText();
    } else if (combo > 0 && !S.comboTimedOut && now - S.arriveAt >= S.limit) {
      combo = 0; S.comboTimedOut = true;
      note('⏱️ 콤보 초기화!', 310, 80);
    }
    renderCombo();
    renderPosInfo();
  }, 100);

  // ---- 시작 ----
  newCustomer();
  fit();
  return {
    getSaveData: () => ({ customerNo, stats: { ...stats } }),
    loadSaveData: (d) => {
      if (!d) return;
      customerNo = d.customerNo || 0;
      if (d.stats) Object.assign(stats, d.stats);
      renderStats();
    }
  };
}
