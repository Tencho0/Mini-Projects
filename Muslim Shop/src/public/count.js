// Събитията за едно отваряне. Номерът е само в страницата: няма бисквитка, localStorage или отпечатък.
const { view, course, source, event } = document.getElementById('main').dataset;
let counting = Boolean(view) && source !== 'test';
const sent = new Set(), pending = new Set();

const post = (path, body) => fetch(path, {
  method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}).catch(() => {});

export function send(name, extra = {}) {
  const key = name + (extra.pct ?? extra.code ?? '');
  if (!counting || sent.has(key)) return;
  sent.add(key);
  const p = post('/api/events', { name, view_id: view, course_id: course ? Number(course) : null, source: source ?? null, ...extra });
  pending.add(p);
  p.finally(() => pending.delete(p));
}

const note = document.getElementById('cnt');
if (counting && note) {
  note.hidden = false;
  const button = note.querySelector('button'), said = note.querySelector('[role=status]');
  const forget = async () => (await post('/api/events/optout', { view_id: view }))?.ok === true;
  button.addEventListener('click', async () => {
    counting = false;
    button.setAttribute('aria-disabled', 'true');
    const late = [...pending];
    // Веднага, за да мине и ако човекът си тръгне. После пак, ако някое събитие още е пътувало.
    let ok = await forget();
    if (late.length) { await Promise.all(late); ok = await forget(); }
    said.textContent = ok ? 'Няма да броим това посещение.' : 'Спряхме броенето, но не успяхме да изтрием вече записаното.';
    button.removeAttribute('aria-disabled');
    if (ok) { said.tabIndex = -1; said.focus(); button.remove(); } else button.textContent = 'Опитай пак';
  });
}

// Източникът върви с човека към следващата страница, иначе се губи при първото натискане.
if (view && source) {
  for (const a of document.querySelectorAll('a[href^="/"]')) {
    const u = new URL(a.href);
    if (u.pathname !== '/' && !u.pathname.startsWith('/kursove/')) continue;
    u.searchParams.set('s', source);
    a.href = u.pathname + u.search + u.hash;
  }
}

// Уроците не са „посещение“: броят се само началната и страницата на курс.
if (event) send(event);
else if (document.querySelector('.order, .hero, .plan')) send('page_viewed');

for (const a of document.querySelectorAll('.order')) a.addEventListener('click', () => send('order_clicked'));

// Цената е видяна, когато половината от нея е на екрана за една секунда.
if (course && !event) {
  const timers = new Map();
  const seen = new IntersectionObserver((list) => {
    for (const { target, isIntersecting } of list) {
      clearTimeout(timers.get(target));
      if (isIntersecting) timers.set(target, setTimeout(() => { send('price_seen'); seen.disconnect(); }, 1000));
    }
  }, { threshold: 0.5 });
  document.querySelectorAll('.price').forEach((p) => seen.observe(p));
}

// Раздел е видян, когато началото му е в горните 60% от екрана за една секунда. Бързо превъртане не се брои.
const sections = document.querySelectorAll('[data-sec]');
if (sections.length) {
  const timers = new Map();
  const reached = new IntersectionObserver((list) => {
    for (const { target, isIntersecting } of list) {
      clearTimeout(timers.get(target));
      if (isIntersecting) timers.set(target, setTimeout(() => { send('section_seen', { code: target.dataset.sec }); reached.unobserve(target); }, 1000));
    }
  }, { rootMargin: '0px 0px -40% 0px' });
  sections.forEach((s) => reached.observe(s));
}
for (const d of document.querySelectorAll('details[data-q]')) {
  d.querySelector('summary').addEventListener('click', () => { if (!d.open) send('faq_opened', { code: d.dataset.q }); });
}
