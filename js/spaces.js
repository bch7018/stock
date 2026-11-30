const spaces = {
  finance: document.getElementById('spaceFinance'),
  work: document.getElementById('spaceWork'),
  city: document.getElementById('spaceCity')
};
const views = {
  stock: 'viewStock', fin: 'viewFin', bank: 'viewBank', bonds: 'viewBonds',
  more: 'viewMore', mart: 'viewMart', cashier: 'viewCashier', realestate: 'viewRealEstate'
};
const scroll = document.getElementById('spaceScroll');
const marketHeader = document.getElementById('marketHeader');
let activeSpace = 'finance', financeTab = 'stock', shift = 0;
const won = n => `${n.toLocaleString('ko-KR')}원`;

export function recordShift(amount) {
  if (activeSpace !== 'work') return;
  shift += amount;
  document.getElementById('shiftPay').textContent = won(shift);
}

export function initSpaces({ refresh, save }) {
  function show(target) {
    const tab = target === 'home' ? financeTab : target;
    if (!Object.hasOwn(views, tab)) return;
    const space = ['mart', 'cashier'].includes(tab) ? 'work' : (tab === 'realestate' ? 'city' : 'finance');
    const changedSpace = space !== activeSpace;
    if (changedSpace) document.getElementById('toastBox')?.replaceChildren();
    if (activeSpace === 'work' && changedSpace) save();
    activeSpace = space;
    if (changedSpace && space === 'work') { shift = 0; recordShift(0); }
    if (space === 'finance') financeTab = tab;
    marketHeader.hidden = space !== 'finance';
    Object.entries(spaces).forEach(([key, node]) => { node.hidden = key !== space; });
    Object.entries(views).forEach(([key, id]) => document.getElementById(id)?.classList.toggle('active', key === tab));
    document.querySelectorAll('nav [data-view]').forEach(button => {
      if (button.hasAttribute('aria-controls') && button.dataset.view === tab) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    scroll.scrollTop = 0;
    refresh(tab);
    if (changedSpace) {
      const heading = spaces[space].querySelector(space === 'finance' ? '.view-section.active h1' : 'h1');
      if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
    }
  }
  document.addEventListener('click', event => {
    const button = event.target.closest('button[data-view]');
    if (button) show(button.dataset.view);
  });
  document.getElementById('clockOut').addEventListener('click', () => show('home'));
  const toggle = document.getElementById('workUpgradeToggle');
  const setUpgrades = open => {
    spaces.work.classList.toggle('show-upgrades', open);
    toggle.setAttribute('aria-expanded', String(open));
  };
  toggle.addEventListener('click', () => setUpgrades(toggle.getAttribute('aria-expanded') !== 'true'));
  spaces.work.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => setUpgrades(false)));
  document.getElementById('clockOut').addEventListener('click', () => setUpgrades(false));
  return show;
}
