// Game-only zero-coupon bonds. Each turn is one month, matching deposits.
const products = [
  { id: 'treasury', name: '한결 국채', kind: '국채', term: 6, spread: 0.005 },
  { id: 'corporate', name: '한결 인프라 회사채', kind: '회사채', term: 12, spread: 0.028 }
];
const FACE = 5000;
const won = n => `${Math.round(n).toLocaleString('ko-KR')}원`;
const pct = n => `${(n * 100).toFixed(2)}%`;
let lots = [], api, mount;
const yieldFor = product => Math.max(0.001, api.rate() + product.spread);
const quote = (product, turns) => Math.round(FACE / (1 + yieldFor(product)) ** (turns / 12));
const priceFor = lot => quote(products.find(p => p.id === lot.id), Math.max(0, lot.due - api.day()));
export const bondValue = () => api ? lots.reduce((sum, lot) => sum + priceFor(lot), 0) : 0;
export const saveBonds = () => lots;
export function loadBonds(data) {
  lots = Array.isArray(data) ? data.filter(lot => lot && products.some(p => p.id === lot.id) && Number.isSafeInteger(lot.due) && Number.isSafeInteger(lot.cost) && lot.cost > 0) : [];
}

export function settleBonds(closingDay) {
  const matured = lots.filter(lot => lot.due <= closingDay + 1);
  lots = lots.filter(lot => lot.due > closingDay + 1);
  for (const lot of matured) redeem(lot, FACE, '만기 상환');
}

export function refreshBondDay() {
  if (mount?.closest('.view-section').classList.contains('active')) renderBonds();
}

function redeem(lot, value, action) {
  const tax = api.fee(value - lot.cost);
  api.gain(value - tax, `채권 ${action}`);
  api.notify(`채권 ${action} · ${won(value - tax)} 입금${tax ? ` (수익세 ${won(tax)})` : ''}`);
}

export function renderBonds() {
  if (!mount) return;
  mount.innerHTML = `<p class="product-note">액면 5,000원인 할인채예요. 만기에 액면가를 받고 중도 매도가는 시장금리에 따라 변해요. 발행사 부도는 모형에 포함하지 않으며, 수익에는 금융세가 적용돼요.</p>
    <div class="bond-products">${products.map(p => `<article class="product-card"><span class="info-chip">${p.kind}</span><h2>${p.name}</h2><dl><div><dt>1매 가격</dt><dd>${won(quote(p, p.term))}</dd></div><div><dt>세전 연 만기수익률</dt><dd>${pct(yieldFor(p))}</dd></div><div><dt>만기</dt><dd>${p.term}턴</dd></div></dl><button class="space-btn primary" data-bond-buy="${p.id}">1매 매수</button></article>`).join('')}</div>
    <article class="product-card"><h2>보유 채권</h2>${lots.length ? lots.map((lot, index) => `<div class="bond-holding"><div><strong>${products.find(p => p.id === lot.id).name}</strong><p>${lot.due}일차 만기 · 매입 ${won(lot.cost)} · 현재가 ${won(priceFor(lot))}</p></div><button class="space-btn" data-bond-sell="${index}">매도</button></div>`).join('') : '<p class="product-note">아직 보유한 채권이 없어요.</p>'}</article>`;
}

export function initBonds(options) {
  api = options;
  mount = document.getElementById('bondMount');
  mount.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const product = products.find(p => p.id === button.dataset.bondBuy);
    if (product) {
      const cost = quote(product, product.term);
      if (!api.spend(cost, '채권 매수')) { api.notify(`예수금이 부족해요. 1매에 ${won(cost)}이 필요해요.`); return; }
      lots.push({ id: product.id, due: api.day() + product.term, cost });
      api.notify(`${product.name} 1매를 매수했어요.`);
    } else if ('bondSell' in button.dataset) {
      const index = Number(button.dataset.bondSell);
      const lot = lots[index];
      if (!lot) return;
      const value = priceFor(lot);
      lots.splice(index, 1);
      redeem(lot, value, '중도 매도');
    } else return;
    api.changed();
    renderBonds();
    if (product) mount.querySelector(`[data-bond-buy="${product.id}"]`)?.focus();
    else mount.querySelector('[data-bond-sell], [data-bond-buy]')?.focus();
  });
}
