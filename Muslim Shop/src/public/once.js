// Второ натискане, докато чакаме отговора, не праща формуляра пак. Сървърът и без това пази от двойни записи.
const forms = document.querySelectorAll('form[data-once]');
for (const f of forms) {
  f.addEventListener('submit', (e) => {
    if (f.dataset.sent) return e.preventDefault();
    f.dataset.sent = '1';
    e.submitter?.setAttribute('aria-disabled', 'true');
  });
}
// „Назад“ може да върне същата страница от паметта на браузъра.
addEventListener('pageshow', () => {
  for (const f of forms) { delete f.dataset.sent; f.querySelectorAll('[aria-disabled]').forEach((b) => b.removeAttribute('aria-disabled')); }
});
