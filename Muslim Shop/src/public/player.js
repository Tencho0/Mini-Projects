import { send } from './count.js';
import { watchedSeconds } from './watched.js';

const box = document.getElementById('player');
if (box) {
  const v = box.querySelector('video'), play = document.getElementById('play'), broke = document.getElementById('broke');
  const free = box.dataset.free === '1', lesson = Number(box.dataset.lesson);
  const count = (name, extra) => { if (free) send(name, { lesson_id: lesson, ...extra }); };
  let { save } = box.dataset; // само при право върху курса
  const from = Number(box.dataset.start ?? 0);
  let stall, last = from, resumeAt = from || null, saved = from, savedAt = 0;
  const before = []; // load() нулира video.played, затова пазим изгледаното преди него

  v.controls = false;
  play.hidden = false;

  const start = () => v.play().catch((e) => {
    // AbortError е от нашето load(). NotAllowedError: браузърът иска натискане, тогава стигат неговите бутони.
    if (e.name === 'NotAllowedError') { play.hidden = true; v.controls = true; } else if (e.name !== 'AbortError') fail();
  });
  function fail() {
    clearTimeout(stall);
    if (!broke.hidden) return;
    broke.hidden = false;
    play.hidden = true;
    v.controls = false;
    count('video_error', { code: v.error ? `media-${v.error.code}` : 'stalled' });
    document.getElementById('stuck').hidden = false;
  }
  function keep() {
    const at = Math.floor(last);
    if (!save || at === saved) return;
    saved = at;
    savedAt = performance.now();
    const again = () => { saved = null; }; // следващата пауза или 30 секунди опитват пак
    fetch(save, { method: 'PUT', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ position_s: at }) })
      .then((r) => { if (r.status === 401 || r.status === 403) save = undefined; else if (!r.ok) again(); }, again);
  }
  const watch = () => { clearTimeout(stall); if (!v.paused) stall = setTimeout(fail, 15000); };

  play.addEventListener('click', () => { play.hidden = true; v.controls = true; v.focus(); watch(); start(); });
  v.addEventListener('play', () => { play.hidden = true; v.controls = true; watch(); });
  v.addEventListener('pause', () => { clearTimeout(stall); keep(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) keep(); });
  v.addEventListener('waiting', watch);
  v.addEventListener('stalled', () => { if (v.readyState < 3) watch(); });
  v.addEventListener('error', fail);
  v.addEventListener('playing', () => {
    clearTimeout(stall);
    broke.hidden = true;
    v.controls = true;
    count('free_started');
  });
  v.addEventListener('loadedmetadata', () => { if (resumeAt !== null) { v.currentTime = resumeAt; resumeAt = null; } });

  // При превъртане без мрежа timeupdate не идва, а човекът вече е избрал новото място.
  v.addEventListener('seeking', () => { if (resumeAt === null) last = v.currentTime; });

  const played = () => Array.from({ length: v.played.length }, (_, i) => [v.played.start(i), v.played.end(i)]);
  v.addEventListener('timeupdate', () => {
    if (resumeAt !== null) return;
    if (v.currentTime > 0) last = v.currentTime;
    if (!v.paused && v.readyState >= 3) clearTimeout(stall);
    if (!v.paused && performance.now() - savedAt >= 30000) keep();
    if (!free || !(v.duration > 0)) return;
    const share = watchedSeconds([...before, ...played()]) / v.duration;
    for (const pct of [25, 50, 75]) if (share >= pct / 100) count('free_progress', { pct });
    if (share >= 0.9) count('free_completed');
  });

  document.getElementById('retry').addEventListener('click', () => {
    before.push(...played());
    resumeAt = last;
    broke.hidden = true;
    v.controls = true;
    v.load();
    v.focus();
    start();
    clearTimeout(stall);
    stall = setTimeout(fail, 15000);
  });
}
