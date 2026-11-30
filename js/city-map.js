export const PLOTS = [
  { id: 'plot-station', plotType: 'station', name: '역세권 공터', region: '한결시 한결역세권 환승광장로 9', base: 60000, blurb: '한결역 2번 출구의 통근길에 면한 공터예요.' },
  { id: 'plot-commercial', plotType: 'commercial', name: '상업지구 부지', region: '한결시 상업지구 달포장터길 51', base: 240000, blurb: '달포시장 식당 골목이 끝나는 곳의 개발 부지예요.' },
  { id: 'plot-landmark', plotType: 'landmark', name: '중심가 랜드마크 부지', region: '한결시 업무지구 새결대로 74', base: 1200000, blurb: '새결대로에서 한결강을 내려다보는 업무지구 핵심 부지예요.' }
];

const SIZE = 13;
const LOTS = [
  ['re01', 1, 1, 16, 'home'], ['re02', 2, 4, 30, 'home'], ['re03', 1, 6, 52, 'home'],
  ['re04', 2, 8, 67, 'home'], ['re05', 10, 2, 83, 'office'], ['re06', 4, 6, 64, 'home'],
  ['re07', 1, 11, 19, 'home'], ['re08', 4, 11, 25, 'home'], ['re09', 8, 5, 45, 'shop'],
  ['re10', 2, 10, 78, 'home'], ['re11', 7, 11, 22, 'home'], ['re12', 11, 4, 116, 'office'],
  ['plot-station', 4, 4, 0, 'land'], ['plot-commercial', 10, 6, 0, 'land'], ['plot-landmark', 8, 2, 0, 'land']
];
const BACKDROP = [[1,4,20,'home'],[2,2,20,'home'],[4,2,24,'home'],[1,8,25,'home'],[2,11,14,'home'],[7,1,38,'office'],[8,0,50,'office'],[11,1,75,'office'],[12,2,52,'office'],[10,5,32,'shop'],[11,6,34,'shop'],[8,8,32,'shop'],[10,9,36,'shop'],[7,9,19,'shop']];
const ZONES = [['주거지구', 1.7, .1], ['업무지구', 11.7, .1], ['한결역', 3.2, 4.6], ['상업지구', 11.6, 6.9], ['강변공원', 9.7, 12.2]];
const tileKey = (x, y) => `${x},${y}`;
const stable = (x, y) => ((x * 71 + y * 29 + x * y * 7) % 17) / 17;
const won = n => `${n.toLocaleString('ko-KR')}원`;

export function mountCityMap({ canvas, tooltip, getListing, onSelect }) {
  const ctx = canvas.getContext('2d');
  const buildings = new Map([...BACKDROP.map(([x,y,h,k]) => [tileKey(x,y), {h,k}]), ...LOTS.map(([id,x,y,h,k]) => [tileKey(x,y), {id,h,k}])]);
  let width, height, scale = 1, zoom = 1, panX = 0, panY = 0, selected, hovered, drag;
  let hit = [], frame = 0;
  const project = (x, y, z = 0) => [width / 2 + panX + (x - y) * 33 * scale, height * .15 + panY + ((x + y) * 15 - z) * scale];
  const quad = (x, y, size = 1, z = 0) => [project(x,y,z), project(x+size,y,z), project(x+size,y+size,z), project(x,y+size,z)];
  function path(points) {
    ctx.beginPath(); points.forEach(([x,y], i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y)); ctx.closePath();
  }
  function poly(points, fill, stroke, lineWidth = 1) {
    path(points); if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
  }
  function line(a, b, stroke, lineWidth = 1) {
    ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke();
  }
  function ground(x,y) {
    const river = x === 5 || x === 6;
    const bridge = y === 3 || y === 7;
    const water = river && !bridge;
    const road = bridge || x === 3 || x === 9;
    const park = y >= 10 && x >= 8 || x === 7 && !bridge;
    const noise = stable(x,y);
    const fill = water ? (noise > .5 ? '#397a98' : '#3e809d') : road ? '#647c83' : park ? (noise > .5 ? '#6d9a78' : '#729e81') : x < 5 ? '#bac9a4' : '#aabcb0';
    poly(quad(x,y), fill, water ? '#4788a4' : '#14384745', .7);
    if (water) line(project(x+.17,y+.6), project(x+.73,y+.6), '#8ec7d08f');
    if (road) {
      const horizontal = bridge;
      if (!(bridge && (x === 3 || x === 9))) line(project(x+(horizontal?.26:.5), y+(horizontal?.5:.26)), project(x+(horizontal?.68:.5), y+(horizontal?.5:.68)), '#e0e2bf', 1.2);
      if (river) for (const offset of [.08,.92]) line(project(x,y+offset,5), project(x+1,y+offset,5), '#a6c3bc', 1.4);
    }
    return park && !road && !water;
  }
  function tree(x,y,k) {
    const [px,py] = project(x,y,9);
    const r = (6 + k * 4) * scale;
    line(project(x,y), [px,py], '#446955', 2 * scale);
    ctx.beginPath(); ctx.ellipse(px, py - r / 2, r, r * .8, 0, 0, 2*Math.PI);
    ctx.fillStyle = k > .4 ? '#346c55' : '#4f805a'; ctx.fill();
  }
  function building(x,y,{id,h,k}) {
    const listing = id && getListing(id);
    const emphasis = id && (hovered === id || selected === id);
    const stroke = emphasis ? '#fff7d1' : listing?.isOwned ? '#93f5ba' : null;
    const baseX = x+.13, baseY = y+.13, size = .74;
    if (k === 'land') {
      const pad = quad(x+.09,y+.09,.82,1);
      poly(pad, listing.isOwned ? '#44856c' : '#c69553', stroke || '#ffe1a3', emphasis ? 2.6 : 1.4);
      for (let i = .22; i <= .7; i += .16) line(project(x+.17,y+i,2), project(x+.82,y+i,2), '#fff4d187');
      hit.push({ id, faces: [pad] });
      return;
    }
    const base = quad(baseX,baseY,size), roof = quad(baseX,baseY,size,h);
    const right = [roof[1],roof[2],base[2],base[1]], left = [roof[2],roof[3],base[3],base[2]];
    const colors = k === 'office' ? ['#94c5ce','#427486','#5b8c9c'] : k === 'shop' ? ['#ddb37e','#9a6949','#b78861'] : ['#e9dcc2','#a18e7c','#c2b19b'];
    poly(quad(x+.29,y+.2,.72), '#15353f30');
    poly(left, colors[1]); poly(right, colors[2]); poly(roof, colors[0]);
    for (let z = 9; z <= h-4; z += 10) {
      for (let d = .1; d < .7; d += .21) {
        line(project(baseX+size,baseY+d,z), project(baseX+size,baseY+d+.12,z), '#e2eddbbb', Math.max(1,2.3*scale));
        line(project(baseX+d,baseY+size,z), project(baseX+d+.12,baseY+size,z), '#27364385', Math.max(1,2.3*scale));
      }
    }
    if (k === 'office') poly(quad(x+.34,y+.29,.29,h+1), '#477e8e');
    if (stroke) poly([roof[0],roof[1],base[1],base[2],base[3],roof[3]], null, stroke, emphasis ? 2.4 : 1.4);
    hit.push({ id, faces: [right,left,roof] });
  }
  function draw() {
    frame = 0;
    width = canvas.clientWidth; height = canvas.clientHeight;
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width*dpr)) canvas.width = Math.round(width*dpr);
    if (canvas.height !== Math.round(height*dpr)) canvas.height = Math.round(height*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,width,height);
    scale = Math.min(width / 960, height / 465) * zoom;
    hit = [];
    const parks = new Set();
    const base = quad(0,0,SIZE), under = quad(0,0,SIZE,-17);
    poly([base[1],base[2],under[2],under[1]], '#31515b');
    poly([base[2],base[3],under[3],under[2]], '#234753');
    for (let y=0; y<SIZE; y++) for (let x=0; x<SIZE; x++) if (ground(x,y)) parks.add(tileKey(x,y));
    for (let d=0; d<SIZE*2-1; d++) for (let x=0; x<SIZE; x++) {
      const y = d-x, key = tileKey(x,y), item = buildings.get(key);
      if (item) building(x,y,item);
      else if (parks.has(key) || stable(x,y) > .72 && x !== 3 && x !== 9 && y !== 3 && y !== 7 && x !== 5 && x !== 6 && y >= 0 && y < SIZE) tree(x+.49,y+.53,stable(x,y));
    }
    if (width >= 460 || zoom >= 1.3) for (const [label,x,y] of ZONES) {
      const [px,py] = project(x,y,21);
      ctx.font = '700 11px system-ui'; ctx.textAlign = 'center';
      const w = ctx.measureText(label).width + 14;
      ctx.fillStyle = '#102c3be8'; ctx.fillRect(px-w/2,py-10,w,17);
      ctx.fillStyle = '#e7f2ee'; ctx.fillText(label,px,py+2);
    }
  }
  function redraw() { if (!frame) frame = requestAnimationFrame(draw); }
  function hitAt(x,y) {
    ctx.save(); ctx.setTransform(1,0,0,1,0,0);
    const item = hit.findLast(shape => shape.faces.some(face => { path(face); return ctx.isPointInPath(x,y); }));
    ctx.restore(); return item?.id;
  }
  function hoverAt(x,y) {
    const id = hitAt(x,y);
    if (hovered !== id) { hovered = id; redraw(); }
    tooltip.hidden = !id;
    if (id) {
      const listing = getListing(id);
      tooltip.textContent = `${listing.name} · ${won(listing.price)}`;
      tooltip.style.left = `${Math.max(4,Math.min(x+10,width-tooltip.offsetWidth-4))}px`;
      tooltip.style.top = `${Math.max(4,y-tooltip.offsetHeight-9)}px`;
    }
    canvas.style.cursor = id ? 'pointer' : 'grab';
  }
  function point(e) { const r = canvas.getBoundingClientRect(); return [e.clientX-r.left,e.clientY-r.top]; }
  function clearHover() { hovered = undefined; tooltip.hidden = true; canvas.style.cursor = 'grab'; redraw(); }
  function clampPan() {
    panX = Math.max(-width * zoom, Math.min(width * zoom, panX));
    panY = Math.max(-height * zoom, Math.min(height * zoom, panY));
  }
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 || drag) return;
    drag = { id: e.pointerId, x:e.clientX, y:e.clientY, panX, panY, moved:false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) { if (e.pointerType === 'mouse') hoverAt(...point(e)); return; }
    if (e.pointerId !== drag.id) return;
    const dx=e.clientX-drag.x, dy=e.clientY-drag.y;
    if (drag.moved || Math.hypot(dx,dy)>5) {
      drag.moved=true; panX=drag.panX+dx; panY=drag.panY+dy;
      clampPan(); clearHover(); canvas.style.cursor='grabbing';
    }
  });
  canvas.addEventListener('pointerup', e => {
    if (e.pointerId !== drag?.id) return;
    if (!drag.moved) { const id=hitAt(...point(e)); if (id) onSelect(id); }
    drag=undefined; canvas.style.cursor='grab';
  });
  const cancel = e => { if (e.pointerId === drag?.id) { drag=undefined; clearHover(); } };
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('lostpointercapture', cancel);
  canvas.addEventListener('pointerleave', () => { if (!drag) clearHover(); });
  new ResizeObserver(redraw).observe(canvas);
  return {
    redraw, select(id) { selected=id; redraw(); },
    zoom(by) { zoom=Math.max(.8,Math.min(2.6,zoom+by)); clearHover(); },
    reset() { zoom=1; panX=panY=0; clearHover(); }
  };
}
