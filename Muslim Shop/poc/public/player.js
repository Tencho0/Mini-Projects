const v = document.getElementById('v'), err = document.getElementById('err');
let stall, last = 0, resumeAt = null;
const fail = () => { err.hidden = false; };
v.addEventListener('error', fail);
v.addEventListener('waiting', () => { clearTimeout(stall); stall = setTimeout(fail, 15000); });
v.addEventListener('playing', () => { clearTimeout(stall); err.hidden = true; });
// load() нулира мястото, затова помним последното добро.
v.addEventListener('timeupdate', () => { if (resumeAt === null && v.currentTime > 0) last = v.currentTime; });
v.addEventListener('loadedmetadata', () => { if (resumeAt !== null) { v.currentTime = resumeAt; resumeAt = null; } });
document.getElementById('retry').addEventListener('click', () => {
  resumeAt = last;
  err.hidden = true;
  v.load();
  v.play().catch(fail);
});
document.getElementById('copy').addEventListener('click', async () => {
  const out = document.getElementById('copied');
  try { await navigator.clipboard.writeText(location.href); out.textContent = 'Копирано'; }
  catch { out.textContent = location.href; }
});
