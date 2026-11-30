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


    function ensureLayout() {
        const viewMart = document.getElementById('viewMart');
        if (!viewMart || viewMart.querySelector('#trayItems')) return;
        viewMart.innerHTML = `
                <div class="mart-layout">
                    <div class="guide-text">
                        상품을 끌거나 <span>상품과 빈 칸을 차례로</span> 눌러 진열하세요. 한 줄을 채우면 정리되고, <span class="highlight">같은 상품 3개 이상</span>이면 보너스를 받아요.
                    </div>
                    <div class="combo-box" id="martCombo">
                        <span id="martComboCount">COMBO 0</span>
                        <span class="combo-mult" id="martComboMult">×1.0</span>
                        <div class="combo-bar"><div class="combo-fill" id="martComboFill"></div></div>
                        <span class="combo-hint">퍼펙트 1줄+ 콤보 유지 · 20초 내 다음 줄!</span>
                    </div>
                    <div class="tray-container">
                        <div class="tray-items" id="trayItems"></div>
                        <button type="button" class="mart-reroll-btn" id="martRerollHandBtn">🔄 트레이 교체 (${REROLL_COST.toLocaleString()}원)</button>
                    </div>
                    <div class="gondola-cabinet">
                        <div class="gondola-header">
                            <span>골든 진열대</span>
                            <button type="button" class="reset-shelf-btn" onclick="resetShelfWithFee()">🗑️ 매대 비우기 (2,000원)</button>
                        </div>
                        <div class="shelf-tiers" id="shelfTiers"></div>
                    </div>
                    <div class="status-badge" id="statusBadge"></div>
                </div>
            `;
        viewMart.querySelector('#martRerollHandBtn').addEventListener('click', rerollTrayWithFee);
    }

    function renderTray() {
        const container = document.getElementById('trayItems');
        if (!container) return;
        container.innerHTML = '';

        for (let idx = 0; idx < HAND_SIZE; idx++) {
            const item = tray[idx];
            if (!item) continue;

            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'tray-card';
            card.dataset.trayIndex = idx;
            card.setAttribute('aria-pressed', String(picked === idx));
            card.innerHTML = `
                <div class="product-pack" style="background: ${item.bg}; width: 68px; height: 54px;">
                    <div class="product-icon" style="font-size: 23px;">${getIcon(item)}</div>
                    <div class="product-label" style="font-size: 9.5px;">${item.name}</div>
                </div>
            `;

            card.addEventListener('pointerdown', (e) => {
                if (e.button !== 0 || isMartAnimating || drag) return;
                e.preventDefault();
                startDragFromTray(idx, card, e.clientX, e.clientY);
            });
            card.addEventListener('click', e => { if (e.detail === 0) pickTray(idx); });

            container.appendChild(card);
        }
    }

    let picked = null;
    function pickTray(idx) {
        if (isMartAnimating || !tray[idx]) return;
        picked = idx;
        document.querySelectorAll('[data-tray-index]').forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.trayIndex) === picked)));
        setStatus(`${tray[idx].name} 선택 · 진열할 빈 칸을 누르세요.`);
    }
    window.addEventListener('keydown', e => {
        if (document.getElementById('viewMart').classList.contains('active') && /^[1-3]$/.test(e.key)) pickTray(Number(e.key) - 1);
    });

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
            clientX, clientY,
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
        const safeEdge = document.getElementById('spaceScroll').getBoundingClientRect().bottom;
        drag.ghostEl.style.top = `${Math.min(drawY, safeEdge - 36)}px`;
        updateSlotHighlights();
    });

    function finishPointerAction(e) {
        if (!drag) return;
        const cur = drag;
        drag = null;

        cur.ghostEl?.remove();
        const targetIdx = e.type === 'pointercancel' ? null : hoveredShelfIdx;
        hoveredShelfIdx = null;
        updateSlotHighlights();

        if (cur.source === 'tray') {
            cur.cardEl?.classList.remove('is-dragging');

            if (targetIdx !== null && shelfGrid[targetIdx] === null && tray[cur.trayIdx]) {
                placeFromTrayToSlot(cur.trayIdx, targetIdx);
            } else if (e.type === 'pointerup' && Math.hypot(e.clientX - cur.clientX, e.clientY - cur.clientY) <= 5) {
                pickTray(cur.trayIdx);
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
        picked = null;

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
        slotEl.setAttribute('aria-label', `${idx + 1}번 칸: ${item?.name ?? '비어 있음'}`);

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
                const slotEl = document.createElement('button');
                slotEl.type = 'button';
                slotEl.className = 'slot';
                slotEl.dataset.idx = String(idx);

                slotEl.addEventListener('pointerdown', (e) => {
                    if (e.button !== 0 || isMartAnimating || drag || shelfGrid[idx] === null) return;
                    e.preventDefault();
                    startDragFromShelf(idx, e.clientX, e.clientY);
                });
                slotEl.addEventListener('click', () => { if (picked !== null) placeFromTrayToSlot(picked, idx); });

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
        const best = completed.reduce((a, b) => b.maxCount > a.maxCount ? b : a);
        const { maxCount, domName } = best;
        const hasPerfect = maxCount === 4;
        const hasBonus = maxCount >= 3;
        const totalBonus = hasPerfect ? 500 : hasBonus ? 250 : 100;
        const msgs = [hasPerfect ? `👑 [${domName}] 4연속 퍼펙트 진열!` : hasBonus ? `🔥 [${domName}] 3개 세트 보너스!` : '✨ 1줄 진열 완료!'];
        const prevCombo = martCombo;
        if (hasPerfect) martCombo++;
        martLastLineAt = performance.now();

        completed.forEach(({ indices }) => indices.forEach(i => clearingSet.add(i)));
        if (completed.length >= 2) msgs.push(`${completed.length}줄 정리 · 보상 1회`);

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
