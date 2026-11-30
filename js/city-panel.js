import { mountCityMap } from './city-map.js';

const won = n => `${Math.round(n).toLocaleString('ko-KR')}원`;
const structureOptions = ['내 편의점 건설', '내 회사 설립', '그룹 사옥 타워 건설'];
function trend(hist) {
  const pts = hist.slice(-24), min = Math.min(...pts), range = Math.max(...pts) - min || 1;
  const path = pts.map((v, i) => `${i / (pts.length - 1 || 1) * 220},${47 - (v - min) / range * 42}`).join(' ');
  return `<svg viewBox="0 0 220 50" preserveAspectRatio="none" class="city-trend" role="img" aria-label="최근 시세 추이"><polyline points="${path}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}

export function mountCityPanel(root, api) {
  root.innerHTML = `<div class="city-grid">
    <div class="city-board">
      <div class="map-head"><div><h2>한결시 지도</h2><p>끌어서 이동 · 건물이나 부지를 눌러 상세 보기</p></div><div class="map-tools"><button data-map="out" aria-label="지도 축소">−</button><button data-map="in" aria-label="지도 확대">+</button><button data-map="reset">초기 위치</button></div></div>
      <div class="map-stage"><canvas id="cityCanvas" aria-label="한결시 쿼터뷰 도시 지도. 옆의 매물 목록으로도 선택할 수 있어요."></canvas><div id="mapTooltip" class="map-tooltip" hidden></div></div>
      <div class="map-legend" aria-label="지도 범례"><span><i class="home"></i>주택</span><span><i class="biz"></i>상가·업무</span><span><i class="land"></i>개발 부지</span><span><i class="owned"></i>내 자산</span></div>
    </div>
    <aside class="city-inspector"><div class="city-card"><label for="cityPick">매물 목록</label><select id="cityPick"><option value="">매물을 선택하세요</option>${api.groups.map(group => `<optgroup label="${group.label}">${group.items.map(({id,name}) => `<option value="${id}">${name}</option>`).join('')}</optgroup>`).join('')}</select><div id="cityDetails"></div></div>
      <div class="city-card"><h2>내 부동산</h2><div id="cityOwned"></div></div>
      <div class="city-card city-market"><h2>부동산 시장</h2><div id="cityMarket"></div></div>
      <div class="city-card city-housing" id="reHousingMount"></div>
    </aside>
  </div>
  <dialog id="buildDialog" class="city-dialog" aria-labelledby="buildTitle"><form method="dialog"><button class="space-btn">닫기</button></form><h2 id="buildTitle">건설 준비</h2><p id="buildSite"></p><p>준비 중인 기능이에요. 공사 비용이나 건물 수익은 아직 발생하지 않아요.</p><ul>${structureOptions.map(name => `<li><span>${name}</span><span class="info-chip">준비 중</span></li>`).join('')}</ul></dialog>`;
  const picker = root.querySelector('#cityPick');
  const details = root.querySelector('#cityDetails');
  const buildDialog = root.querySelector('#buildDialog');
  let selected = '';
  const map = mountCityMap({ canvas: root.querySelector('canvas'), tooltip: root.querySelector('#mapTooltip'), getListing: api.getListing, onSelect(id) {
    select(id);
    if (window.matchMedia('(max-width: 760px)').matches) picker.scrollIntoView({ block: 'nearest' });
  } });
  function select(id) {
    selected = id; picker.value = id;
    map.select(id); renderDetails();
  }
  function renderDetails() {
    const listing = api.getListing(selected);
    if (!listing) {
      details.innerHTML = '<div class="city-empty"><h2>어디에 투자할까요?</h2><p>지도에서 매물을 누르거나 목록에서 고르면 시세와 매입 조건을 볼 수 있어요.</p></div>';
      return;
    }
    const { id, type, name, region, blurb, price, isOwned, isPlot, rent, maintenance, change, hist, resident, residential, cost, saleProfit } = listing;
    const sign = change >= 0 ? '+' : '';
    const primary = isOwned ? (isPlot ? `<button class="space-btn primary" data-property="build">건설 준비</button>` : `<button class="space-btn" data-property="sell">매도</button>${residential && !resident ? '<button class="space-btn primary" data-property="movein">입주하기</button>' : ''}`) : `<button class="space-btn primary" data-property="buy">${won(cost)}에 매입</button>`;
    const row = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
    details.innerHTML = `<article class="property-detail" data-listing="${id}"><div class="property-tags"><span class="info-chip">${type}</span>${isOwned ? '<span class="info-chip owned">보유 중</span>' : ''}</div><h2>${name}</h2><small>${region}</small><p>${blurb}</p><div class="property-price">${won(price)}</div>
      ${hist ? `<div class="property-change ${change >= 0 ? 'up' : 'down'}">전 턴 대비 ${sign}${change.toFixed(2)}%</div>${trend(hist)}` : '<small>고정 시세 · 건설 전 임대 불가</small>'}
      <dl>${row('월 임대 수익', resident ? '거주 중 · 없음' : rent ? `${won(rent)} (공실 시 0)` : '없음')}${row('월 유지비', maintenance ? won(maintenance) : '없음')}${!isOwned && !isPlot ? row('취득비 포함 매입가', won(cost)) : ''}${isOwned && !isPlot ? row('예상 매도 손익', won(saleProfit)) : ''}${!isPlot ? row('실거주', residential ? '가능' : '불가') : ''}</dl>
      <div class="property-actions">${primary}</div></article>`;
  }
  picker.addEventListener('change', () => select(picker.value));
  root.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button) return;
    const { map: control, select: id, property: action } = button.dataset;
    if (control === 'reset') map.reset();
    if (control === 'in') map.zoom(.2);
    if (control === 'out') map.zoom(-.2);
    if (id) select(id);
    if (action === 'build') {
      const listing = api.getListing(selected);
      if (listing?.isPlot && listing.isOwned) {
        root.querySelector('#buildSite').textContent = listing.name;
        buildDialog.showModal();
      }
    } else if (action) {
      api.action(action, selected);
      if (!button.isConnected) (details.querySelector('button') ?? picker).focus({ preventScroll: true });
    }
  });
  api.mountHousing(root.querySelector('#reHousingMount'));
  return {
    render() {
      if (!root.classList.contains('active')) return;
      renderDetails(); map.redraw();
      const owned = api.getOwned();
      root.querySelector('#cityOwned').innerHTML = owned.length ? owned.map(({ id, name, price, unpaid }) => `<button class="city-owned-row" data-select="${id}"><strong>${name}</strong><span>${won(price)}${unpaid ? ` · 체납 ${won(unpaid)}` : ''}</span></button>`).join('') : '<p>아직 보유한 건물이나 부지가 없어요.</p>';
      const { cycle, rent, maint, realized, value } = api.getMarket();
      root.querySelector('#cityMarket').innerHTML = `<dl><div><dt>거시 경기</dt><dd>${cycle > .008 ? '호황' : cycle < -.008 ? '침체' : '보합'} (${(cycle*100).toFixed(2)}%)</dd></div><div><dt>부동산 평가액</dt><dd>${won(value)}</dd></div><div><dt>누적 임대 / 유지비</dt><dd>${won(rent)} / ${won(maint)}</dd></div><div><dt>실현손익</dt><dd>${won(realized)}</dd></div></dl>`;
    }
  };
}
