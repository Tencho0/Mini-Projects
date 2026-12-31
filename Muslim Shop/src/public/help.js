// Търсене в самата страница. Нищо не се изпраща към сървъра.
const form = document.getElementById('find'), input = document.getElementById('q'), found = document.getElementById('found');
const answers = [...document.querySelectorAll('.hlp details')], groups = [...document.querySelectorAll('.hlp section')];
const example = document.querySelector('.slip'), quick = document.querySelector('.quick');
const stem = (w) => (w.length > 4 ? w.slice(0, Math.max(4, w.length - 2)) : w);

form.hidden = false;
form.addEventListener('submit', (e) => e.preventDefault());

function search() {
  const words = input.value.toLowerCase().split(/[^a-zа-я0-9]+/).filter((w) => w.length > 2).map(stem);
  const hits = answers.filter((d) => {
    const text = `${d.textContent} ${d.dataset.w}`.toLowerCase();
    const hit = words.every((w) => text.includes(w));
    d.hidden = !hit;
    return hit;
  });
  for (const g of groups) g.hidden = !g.querySelector('details:not([hidden])');
  example.hidden = quick.hidden = words.length > 0;
  for (const d of answers) d.open = words.length > 0 && hits.length < 3 && hits.includes(d);
  found.textContent = !words.length ? '' : hits.length === 1 ? 'Намерихме 1 отговор' : `Намерихме ${hits.length} отговора`;
  if (words.length && !hits.length) {
    const link = Object.assign(document.createElement('a'), { className: 'lk', href: '#pishete-ni', textContent: 'ни пишете' });
    found.replaceChildren('Няма отговор с тези думи. Опитайте с „код“, „парола“ или „видео“, или ', link, '.');
  }
}
input.addEventListener('input', search);

/** Връзка от писмо или от страницата отваря точния отговор, дори да е скрит от търсенето. */
function openLinked() {
  const target = location.hash && document.getElementById(location.hash.slice(1));
  if (!target || !target.closest('.hlp')) return;
  if (input.value) { input.value = ''; search(); }
  if (target.tagName === 'DETAILS') target.open = true;
  target.scrollIntoView();
}
addEventListener('hashchange', openLinked);
for (const a of document.querySelectorAll('.quick a, .side2 a')) a.addEventListener('click', () => setTimeout(openLinked));
openLinked();
