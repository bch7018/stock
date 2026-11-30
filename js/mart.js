// js/mart.js — 순수 드래그 진열 전용 (클릭 배치, 1/2/3 단축키, 빈 슬롯 프리뷰 제거)
export function initMart({ PRODUCTS, playSound, addMoney, spendMoney, martMult, notify }) {
    const HAND_SIZE = 3;
    const REROLL_COST = 500;
    const RESET_SHELF_COST = 2000;
    const COMBO_STEP = 0.1;
    const COMBO_MAX_MULT = 2;
    const MART_COMBO_TIMEOUT = 20000;

    let shelfGrid = Array(16).fill(null);
    let tray = [];
    let isMartAnimating = false;

    let martCombo = 0;
    let martLastLineAt = 0;

    let drag = null; // { source: 'tray'|'shelf', trayIdx?, fromIdx?, ghostEl, cardEl? }
    let hoveredShelfIdx = null;

    const comboMult = (c) => Math.min(COMBO_MAX_MULT, 1 + c * COMBO_STEP);
    const martPay = (base) => {
        const mult = typeof martMult === 'function' ? martMult() : (martMult || 1);
        return Math.max(1, Math.round(base * comboMult(martCombo) * mult));
    };

    const getIcon = (p) => p?.icon || p?.emoji || '📦';
    const randomProduct = () => PRODUCTS[Math.floor(Math.random() * PRODUCTS.length)];

    function setStatus(msg) {
        const el = document.getElementById('statusBadge');
        if (el) el.textContent = msg;
        else notify?.(msg);
    }

    function renderMartCombo() {
        const boxEl = document.getElementById('martCombo') || document.getElementById('martComboBox');
        const countEl = document.getElementById('martComboCount');
        const multEl = document.getElementById('martComboMult');
        const fillEl = document.getElementById('martComboFill');

        if (countEl) countEl.textContent = `COMBO ${martCombo}`;
        if (multEl) multEl.textContent = `×${comboMult(martCombo).toFixed(1)}`;
        if (boxEl) boxEl.classList.toggle('on', martCombo > 0);
        if (fillEl) {
            const remain = martCombo > 0 ? Math.max(0, 1 - (performance.now() - martLastLineAt) / MART_COMBO_TIMEOUT) : 0;
            fillEl.style.width = `${remain * 100}%`;
        }
    }

    setInterval(() => {
        if (martCombo > 0 && performance.now() - martLastLineAt >= MART_COMBO_TIMEOUT) {
            martCombo = 0;
            setStatus('⏱️ 20초 동안 줄을 못 맞춰 콤보가 초기화됐어요.');
        }
        renderMartCombo();
    }, 100);

    const oldOverhaul = document.getElementById('mart-overhaul-style');
    if (oldOverhaul) oldOverhaul.remove();
    const oldDrag = document.getElementById('mart-drag-style');
    if (oldDrag) oldDrag.remove();

    const st = document.createElement('style');
    st.id = 'mart-drag-style';
    st.textContent = `
        #viewMart .tray-card {
            touch-action: none;
            cursor: grab;
        }
        #viewMart .tray-card.is-dragging {
            opacity: 0.3;
        }
        #viewMart .slot {
            touch-action: none;
        }
        #viewMart .slot::after {
            display: none !important;
        }
        #viewMart .slot .product-pack {
            animation: none !important;
        }
        #viewMart .slot.just-placed .product-pack {
            animation: dropOntoShelf 0.2s cubic-bezier(0.22, 1, 0.36, 1) !important;
        }
        #viewMart .slot.filled {
            cursor: grab !important;
        }
        #viewMart .slot.filled:hover {
            border-color: #fbbf24 !important;
            background: rgba(251, 191, 36, 0.12) !important;
        }
        #viewMart .slot.snap-hover {
            border-color: #f59e0b !important;
            background: rgba(245, 158, 11, 0.2) !important;
        }
        #viewMart .slot.drag-origin .product-pack {
            opacity: 0.25;
        }
        .mart-drag-ghost {
            position: fixed;
            z-index: 9999;
            width: 78px;
            height: 60px;
            border-radius: 10px;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            pointer-events: none;
            box-shadow: inset 0 2px 4px rgba(255,255,255,0.38), 0 14px 28px rgba(0,0,0,0.75);
            transform: translate(-50%, -50%) scale(1.06);
        }
        .mart-drag-ghost .icon {
            font-size: 25px;
            line-height: 1.1;
        }
        .mart-drag-ghost .label {
            font-size: 9.5px;
            font-weight: 800;
            color: #fff;
            background: rgba(0,0,0,0.5);
            padding: 1px 5px;
            border-radius: 4px;
            margin-top: 2px;
        }
        .mart-reroll-btn {
            background: linear-gradient(135deg, #d97706, #92400e);
            color: #fffbeb;
            border: 1.5px solid #fbbf24;
            border-radius: 10px;
            padding: 10px 13px;
            font-size: 12px;
            font-weight: 900;
            cursor: pointer;
            white-space: nowrap;
            box-shadow: 0 4px 12px rgba(0,0,0,0.45);
            transition: transform 0.1s, filter 0.1s;
        }
        .mart-reroll-btn:hover { filter: brightness(1.15); transform: translateY(-2px); }
        .mart-reroll-btn:active { transform: scale(0.96); }
    `;
    document.head.appendChild(st);

    function ensureLayout() {
        const viewMart = document.getElementById('viewMart');
        if (!viewMart) return;

        if (viewMart.querySelector('.mart-overhaul-wrap') || !viewMart.querySelector('#trayItems')) {
            viewMart.innerHTML = `
                <div class="mart-layout">
                    <div class="guide-text">
                        상품을 <span>드래그</span>해 진열하세요! 가로·세로 <span>한 줄(4칸)</span> 완성 시 즉시 정리되며, <span class="highlight">같은 상품 3개 이상</span>이면 잭팟 보너스!
                    </div>
                    <div class="combo-box" id="martCombo">
                        <span id="martComboCount">COMBO 0</span>
                        <span class="combo-mult" id="martComboMult">×1.0</span>
                        <div class="combo-bar"><div class="combo-fill" id="martComboFill"></div></div>
                        <span class="combo-hint">퍼펙트 1줄+ 콤보 유지 · 20초 내 다음 줄!</span>
                    </div>
                    <div class="gondola-cabinet">
                        <div class="gondola-header">
                            <span>● 24H FRESH MART · 골든 진열대</span>
                            <button type="button" class="reset-shelf-btn" onclick="resetShelfWithFee()">🗑️ 매대 비우기 (2,000원)</button>
                        </div>
                        <div class="shelf-tiers" id="shelfTiers"></div>
                    </div>
                    <div class="tray-container">
                        <div class="tray-items" id="trayItems"></div>
                        <button type="button" class="mart-reroll-btn" id="martRerollHandBtn">🔄 트레이 교체 (${REROLL_COST.toLocaleString()}원)</button>
                    </div>
                    <div class="status-badge" id="statusBadge"></div>
                </div>
            `;
        } else {
            const resetBtn = viewMart.querySelector('.reset-shelf-btn');
            if (resetBtn) resetBtn.textContent = `🗑️ 매대 비우기 (${RESET_SHELF_COST.toLocaleString()}원)`;

            const trayContainer = viewMart.querySelector('.tray-container');
            if (trayContainer && !trayContainer.querySelector('#martRerollHandBtn')) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.id = 'martRerollHandBtn';
                btn.className = 'mart-reroll-btn';
                btn.textContent = `🔄 트레이 교체 (${REROLL_COST.toLocaleString()}원)`;
                trayContainer.appendChild(btn);
            }
        }

        const rerollBtn = document.getElementById('martRerollHandBtn');
        if (rerollBtn) rerollBtn.onclick = rerollTrayWithFee;
    }

    function renderTray() {
        const container = document.getElementById('trayItems');
        if (!container) return;
        container.innerHTML = '';

        for (let idx = 0; idx < HAND_SIZE; idx++) {
            const item = tray[idx];
            if (!item) continue;

            const card = document.createElement('div');
            card.className = 'tray-card';
            card.innerHTML = `
                <div class="product-pack" style="background: ${item.bg}; width: 68px; height: 54px;">
                    <div class="product-icon" style="font-size: 23px;">${getIcon(item)}</div>
                    <div class="product-label" style="font-size: 9.5px;">${item.name}</div>
                </div>
            `;

            card.addEventListener('pointerdown', (e) => {
                if (isMartAnimating || drag) return;
                e.preventDefault();
                startDragFromTray(idx, card, e.clientX, e.clientY);
            });

            container.appendChild(card);
        }
    }

    function createGhost(item, x, y) {
        const ghost = document.createElement('div');
        ghost.className = 'mart-drag-ghost';
        ghost.style.background = item.bg || 'linear-gradient(135deg, #334155, #1e293b)';
        ghost.style.left = `${x}px`;
        ghost.style.top = `${y}px`;
        ghost.innerHTML = `
            <div class="icon">${getIcon(item)}</div>
            <div class="label">${item.name}</div>
        `;
        document.body.appendChild(ghost);
        return ghost;
    }

    function startDragFromTray(trayIdx, cardEl, clientX, clientY) {
        const item = tray[trayIdx];
        if (!item) return;

        cardEl.classList.add('is-dragging');
        const ghost = createGhost(item, clientX, clientY);
        drag = {
            source: 'tray',
            trayIdx,
            cardEl,
            ghostEl: ghost
        };
        playSound?.('select');
    }

    function startDragFromShelf(slotIdx, clientX, clientY) {
        const item = shelfGrid[slotIdx];
        if (!item) return;

        const slotEl = document.querySelector(`#shelfTiers .slot[data-idx="${slotIdx}"]`);
        if (slotEl) slotEl.classList.add('drag-origin');

        const ghost = createGhost(item, clientX, clientY);
        drag = {
            source: 'shelf',
            fromIdx: slotIdx,
            ghostEl: ghost
        };
        playSound?.('select');
    }

    function findNearestShelfSlot(clientX, clientY, allowOccupied = false) {
        const slots = document.querySelectorAll('#shelfTiers .slot');
        let bestIdx = null;
        let bestDist = 56;

        slots.forEach((slotEl) => {
            const idx = Number(slotEl.dataset.idx);
            if (!allowOccupied && shelfGrid[idx] !== null) return;
            const r = slotEl.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            const dist = Math.hypot(clientX - cx, clientY - cy);
            if (dist < bestDist) {
                bestDist = dist;
                bestIdx = idx;
            }
        });
        return bestIdx;
    }

    function updateSlotHighlights() {
        const slots = document.querySelectorAll('#shelfTiers .slot');
        slots.forEach((el) => {
            const idx = Number(el.dataset.idx);
            const active = idx === hoveredShelfIdx && !(drag?.source === 'shelf' && drag.fromIdx === idx);
            el.classList.toggle('snap-hover', active);
        });
    }

    window.addEventListener('pointermove', (e) => {
        if (!drag) return;

        const allowOccupied = drag.source === 'shelf';
        hoveredShelfIdx = findNearestShelfSlot(e.clientX, e.clientY, allowOccupied);

        let drawX = e.clientX;
        let drawY = e.clientY;
        if (hoveredShelfIdx !== null) {
            const slotEl = document.querySelector(`#shelfTiers .slot[data-idx="${hoveredShelfIdx}"]`);
            if (slotEl) {
                const r = slotEl.getBoundingClientRect();
                drawX = r.left + r.width / 2;
                drawY = r.top + r.height / 2;
            }
        }

        drag.ghostEl.style.left = `${drawX}px`;
        drag.ghostEl.style.top = `${drawY}px`;
        updateSlotHighlights();
    });

    function finishPointerAction() {
        if (!drag) return;
        const cur = drag;
        drag = null;

        cur.ghostEl?.remove();
        const targetIdx = hoveredShelfIdx;
        hoveredShelfIdx = null;
        updateSlotHighlights();

        if (cur.source === 'tray') {
            cur.cardEl?.classList.remove('is-dragging');

            if (targetIdx !== null && shelfGrid[targetIdx] === null && tray[cur.trayIdx]) {
                placeFromTrayToSlot(cur.trayIdx, targetIdx);
            }
            return;
        }

        if (cur.source === 'shelf') {
            const originEl = document.querySelector(`#shelfTiers .slot[data-idx="${cur.fromIdx}"]`);
            if (originEl) originEl.classList.remove('drag-origin');

            if (targetIdx !== null && targetIdx !== cur.fromIdx) {
                const temp = shelfGrid[targetIdx];
                shelfGrid[targetIdx] = shelfGrid[cur.fromIdx];
                shelfGrid[cur.fromIdx] = temp;

                playSound?.('place');
                updateShelfSlot(cur.fromIdx, Boolean(shelfGrid[cur.fromIdx]));
                updateShelfSlot(targetIdx, true);
                checkShelfLines();
            }
        }
    }
    window.addEventListener('pointerup', finishPointerAction);
    window.addEventListener('pointercancel', finishPointerAction);

    function placeFromTrayToSlot(trayIdx, slotIdx) {
        if (isMartAnimating || shelfGrid[slotIdx] !== null) return;
        const item = tray[trayIdx];
        if (!item) return;

        shelfGrid[slotIdx] = item;
        tray[trayIdx] = randomProduct();

        playSound?.('place');
        addMoney(martPay(25));
        renderTray();
        updateShelfSlot(slotIdx, true);
        checkShelfLines();
    }

    function updateShelfSlot(idx, justPlaced = false) {
        const slotEl = document.querySelector(`#shelfTiers .slot[data-idx="${idx}"]`);
        const tagEl = document.querySelector(`#shelfTiers .price-tag[data-idx="${idx}"]`);
        if (!slotEl) return;

        const item = shelfGrid[idx];
        slotEl.className = 'slot' + (item ? ' filled' : '') + (justPlaced && item ? ' just-placed' : '');

        if (item) {
            slotEl.innerHTML = `
                <div class="product-pack" style="background: ${item.bg};">
                    <div class="product-icon">${getIcon(item)}</div>
                    <div class="product-label">${item.name}</div>
                </div>
            `;
        } else {
            slotEl.innerHTML = '';
        }

        if (tagEl) {
            tagEl.className = 'price-tag' + (item ? ' active' : '');
            tagEl.innerHTML = item ? `<span>${item.name}</span><span>₩${item.price}</span>` : `<span>EMPTY</span><span>-</span>`;
        }
    }

    function renderShelfAll() {
        const tiersContainer = document.getElementById('shelfTiers');
        if (!tiersContainer) return;
        tiersContainer.innerHTML = '';

        for (let r = 0; r < 4; r++) {
            const tierEl = document.createElement('div');
            tierEl.className = 'shelf-tier';
            const slotsRow = document.createElement('div');
            slotsRow.className = 'tier-slots';
            const ledgeRow = document.createElement('div');
            ledgeRow.className = 'shelf-ledge';

            for (let c = 0; c < 4; c++) {
                const idx = r * 4 + c;
                const slotEl = document.createElement('div');
                slotEl.className = 'slot';
                slotEl.dataset.idx = String(idx);

                slotEl.addEventListener('pointerdown', (e) => {
                    if (isMartAnimating || drag || shelfGrid[idx] === null) return;
                    e.preventDefault();
                    startDragFromShelf(idx, e.clientX, e.clientY);
                });

                slotsRow.appendChild(slotEl);

                const tagEl = document.createElement('div');
                tagEl.className = 'price-tag';
                tagEl.dataset.idx = String(idx);
                ledgeRow.appendChild(tagEl);
            }

            tierEl.appendChild(slotsRow);
            tierEl.appendChild(ledgeRow);
            tiersContainer.appendChild(tierEl);
        }

        for (let i = 0; i < 16; i++) {
            updateShelfSlot(i, false);
        }
    }

    function checkShelfLines() {
        const lines = [
            [0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15],
            [0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15]
        ];
        const completed = [];

        for (const line of lines) {
            if (line.every(i => shelfGrid[i] !== null)) {
                const counts = {};
                let maxCount = 0, domName = '';
                line.forEach(i => {
                    const it = shelfGrid[i];
                    counts[it.id] = (counts[it.id] || 0) + 1;
                    if (counts[it.id] > maxCount) {
                        maxCount = counts[it.id];
                        domName = it.name;
                    }
                });
                completed.push({ indices: line, maxCount, domName });
            }
        }

        if (completed.length === 0) {
            if (shelfGrid.every(cell => cell !== null)) {
                setStatus('⚠️ 매대가 꽉 찼습니다! 상단 [매대 비우기] 버튼을 눌러 정리하세요.');
            }
            return;
        }

        isMartAnimating = true;
        const clearingSet = new Set();
        let hasBonus = false, totalBonus = 0;
        const msgs = [];
        const hasPerfect = completed.some(c => c.maxCount === 4);
        const prevCombo = martCombo;
        if (hasPerfect) martCombo += completed.length;
        martLastLineAt = performance.now();

        completed.forEach(({ indices, maxCount, domName }) => {
            indices.forEach(i => clearingSet.add(i));
            if (maxCount === 4) {
                hasBonus = true;
                totalBonus += 500;
                msgs.push(`👑 [${domName}] 4연속 퍼펙트 진열!`);
            } else if (maxCount === 3) {
                hasBonus = true;
                totalBonus += 250;
                msgs.push(`🔥 [${domName}] 3개 세트 보너스!`);
            } else {
                totalBonus += 100;
                msgs.push('✨ 1줄 진열 완료!');
            }
        });

        if (completed.length >= 2) {
            totalBonus += 3000 * (completed.length - 1);
            msgs.push(`⚡ ${completed.length}줄 동시 콤보!`);
        }

        playSound?.(hasBonus ? 'triple' : 'line');
        addMoney(martPay(totalBonus), msgs[0], hasBonus);
        if (hasPerfect) {
            msgs.push(`🔥 ${martCombo}콤보 ×${comboMult(martCombo).toFixed(1)}`);
        } else {
            martCombo = 0;
            if (prevCombo > 0) msgs.push('💔 퍼펙트 실패, 콤보 초기화');
        }
        renderMartCombo();
        setStatus(msgs.join('  |  '));

        clearingSet.forEach((idx) => {
            const slotEl = document.querySelector(`#shelfTiers .slot[data-idx="${idx}"]`);
            if (slotEl) {
                slotEl.classList.add('clearing');
                if (hasBonus) slotEl.classList.add('triple');
            }
        });

        setTimeout(() => {
            clearingSet.forEach((idx) => {
                shelfGrid[idx] = null;
                updateShelfSlot(idx, false);
            });
            isMartAnimating = false;
        }, 340);
    }

    function rerollTrayWithFee() {
        if (isMartAnimating || drag) return;
        if (!spendMoney(REROLL_COST, '트레이 교체')) {
            alert(`트레이 교체 비용(${REROLL_COST.toLocaleString()}원)이 부족합니다.`);
            return;
        }
        tray = [randomProduct(), randomProduct(), randomProduct()];
        playSound?.('select');
        renderTray();
        setStatus(`🔄 교체 비용 ${REROLL_COST.toLocaleString()}원을 지불하고 트레이 상품을 새로 받았습니다.`);
    }

    function resetShelfWithFee() {
        if (isMartAnimating || drag) return;
        if (shelfGrid.every(cell => cell === null)) {
            setStatus('이미 매대가 깨끗이 비어 있습니다!');
            return;
        }
        if (!spendMoney(RESET_SHELF_COST, '매대 폐기 정리')) {
            alert(`매대 폐기 정리 비용(${RESET_SHELF_COST.toLocaleString()}원)이 부족합니다.`);
            return;
        }
        shelfGrid = Array(16).fill(null);
        playSound?.('paper');
        for (let i = 0; i < 16; i++) updateShelfSlot(i, false);
        setStatus(`🗑️ 폐기 비용 ${RESET_SHELF_COST.toLocaleString()}원을 지불하고 진열대를 비웠습니다.`);
    }

    window.resetShelfWithFee = resetShelfWithFee;

    ensureLayout();
    tray = [randomProduct(), randomProduct(), randomProduct()];
    renderTray();
    renderShelfAll();
    renderMartCombo();

    return {
        getSaveData: () => ({ shelfGrid, tray, martCombo }),
        loadSaveData: (d) => {
            ensureLayout();
            if (!d) return;

            if (Array.isArray(d.shelfGrid)) {
                shelfGrid = d.shelfGrid.map(c => {
                    if (!c) return null;
                    return c.item ? c.item : c;
                });
            } else {
                shelfGrid = Array(16).fill(null);
            }

            const savedTray = Array.isArray(d.tray) ? d.tray : (Array.isArray(d.hand) ? d.hand : []);
            if (savedTray.length >= HAND_SIZE) {
                tray = savedTray.slice(0, HAND_SIZE).map(c => (c && c.item ? c.item : c));
            } else {
                tray = [randomProduct(), randomProduct(), randomProduct()];
            }

            martCombo = d.martCombo ?? 0;
            martLastLineAt = martCombo > 0 ? performance.now() : 0;
            renderTray();
            renderShelfAll();
            renderMartCombo();
        }
    };
}