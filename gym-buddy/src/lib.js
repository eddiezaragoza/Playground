// Pure helpers shared by the Worker and the unit tests. No I/O here.

export const MAX_SETS = 20;
const RT_CHUNK = 2000; // Notion's per-segment rich_text limit

const str = (v, max = 40) => (v == null ? '' : String(v)).trim().slice(0, max);
const int = (v, lo, hi, dflt) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

// Plan JSON -> a predictable shape. Bad pieces get defaults instead of crashing the page.
// Text may carry a prefix or code fence ("PLAN {...}"): the claude.ai Notion connector rejects
// a text property whose whole value is bare JSON, so the coach writes it with a "PLAN " prefix.
export function extractPlanJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object found');
  return text.slice(start, end + 1);
}

// ---------- timed targets ----------
// "2 min", "60s", "90 sec", "1:30", "1.5 min" -> seconds. Anything else -> null.
const DURATION_RE = /^(?:(\d{1,2}):([0-5]\d)|(\d+(?:\.\d+)?)\s*(s|secs?|seconds?|m|mins?|minutes?))$/i;
function parseDuration(text) {
  const m = DURATION_RE.exec(String(text).trim());
  if (!m) return null;
  const sec = m[1] != null ? Number(m[1]) * 60 + Number(m[2]) : Math.round(Number(m[3]) * (/^s/i.test(m[4]) ? 1 : 60));
  return sec >= 1 && sec <= 3600 ? sec : null;
}
const fmtDuration = (sec) => (sec % 60 === 0 ? `${sec / 60} min` : sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);

export const SWITCH_SEC = 5;

// Reps text -> a timer the page can run, or null for ordinary reps ("10", "8-12", "AMRAP").
//   "60s"                     -> {kind: 'single', sec: 60}
//   "45s each" / "45s each side" -> {kind: 'each', sec: 45, gap: 5}  (left, switch, right)
//   "3 min hard / 2 min walk" -> {kind: 'interval', work: 180, rest: 120, workLabel: 'HARD', restLabel: 'WALK'}
// fill is what goes in the reps box when the timer finishes (kept under the 20-char save cap).
export function parseTimer(reps) {
  const text = str(reps, 40).replace(/\s+/g, ' ');
  if (!text) return null;
  const single = parseDuration(text);
  if (single) return { kind: 'single', sec: single, fill: text.slice(0, 20) };
  const each = /^(.+?)\s+(?:each|per)(?:\s+(?:side|leg|arm|way))?$/i.exec(text);
  if (each) {
    const sec = parseDuration(each[1]);
    if (sec) return { kind: 'each', sec, gap: SWITCH_SEC, fill: text.slice(0, 20) };
  }
  const parts = text.split('/').map((p) => p.trim());
  if (parts.length === 2) {
    const phase = (p) => {
      const m = /^(.*?\d(?:\s*(?:s|secs?|seconds?|m|mins?|minutes?))?)(?:\s+([a-z][a-z ]{0,15}))?$/i.exec(p);
      const sec = m && parseDuration(m[1]);
      return sec ? { sec, label: (m[2] || '').trim().toUpperCase() } : null;
    };
    const w = phase(parts[0]), r = phase(parts[1]);
    if (w && r) {
      return {
        kind: 'interval', work: w.sec, rest: r.sec, workLabel: w.label || 'WORK', restLabel: r.label || 'REST',
        fill: `${fmtDuration(w.sec)}/${fmtDuration(r.sec)}`.slice(0, 20),
      };
    }
  }
  return null;
}

export function normalizePlan(raw) {
  const plan = typeof raw === 'string' ? JSON.parse(extractPlanJson(raw)) : raw;
  if (!plan || !Array.isArray(plan.blocks)) throw new Error('Plan JSON needs a "blocks" array');
  return {
    blocks: plan.blocks.map((b, bi) => ({
      name: str(b && b.name, 80) || `Block ${bi + 1}`,
      rest_sec: int(b && b.rest_sec, 0, 3600, 0),
      exercises: (Array.isArray(b && b.exercises) ? b.exercises : []).map((e, ei) => ({
        name: str(e && e.name, 80) || `Exercise ${ei + 1}`,
        sets: int(e && e.sets, 1, MAX_SETS, 1),
        reps: str(e && e.reps, 40), // read cap only; saved reps stay capped at 20 in cleanResults
        weight: str(e && e.weight, 20),
        anchor: !!(e && e.anchor),
        cue: str(e && e.cue, 200),
        timer: parseTimer(e && e.reps),
      })),
    })),
  };
}

// results[blockIndex][exerciseIndex] = [{reps, weight, done}] from the browser.
export function cleanResults(plan, results) {
  return plan.blocks.map((b, bi) =>
    b.exercises.map((_, ei) => {
      const sets = results && results[bi] && results[bi][ei];
      return (Array.isArray(sets) ? sets.slice(0, MAX_SETS) : []).map((s) => ({
        reps: str(s && s.reps, 20),
        weight: str(s && s.weight, 20),
        done: !!(s && s.done),
      }));
    }),
  );
}

const repsWeight = (s, sep) => (s.weight ? `${s.reps}${sep}${s.weight}` : s.reps);

// Per-exercise extras from the browser: extras[blockIndex][exerciseIndex] = {rpe, note}.
export function cleanExtras(plan, extras) {
  return plan.blocks.map((b, bi) =>
    b.exercises.map((_, ei) => {
      const x = (extras && extras[bi] && extras[bi][ei]) || {};
      const n = Number(x.rpe);
      const rpe = x.rpe !== '' && x.rpe != null && Number.isFinite(n) && n >= 1 && n <= 10 ? Math.round(n * 2) / 2 : null;
      return { rpe, note: str(x.note, 300).replace(/\s+/g, ' ') };
    }),
  );
}

const withExtras = (text, x) => `${text}${x && x.rpe != null ? ` (RPE ${x.rpe})` : ''}${x && x.note ? ` - ${x.note}` : ''}`;

// "DB RDL 3x10 @ 30s", or per-set detail when sets differ, or "(skipped)"; then " (RPE 7) - note".
export function formatExercise(name, sets, extra) {
  const done = sets.filter((s) => s.done);
  let text;
  if (!done.length) text = `${name} (skipped)`;
  else if (done.every((s) => s.reps === done[0].reps && s.weight === done[0].weight)) text = `${name} ${done.length}x${repsWeight(done[0], ' @ ')}`;
  else text = `${name} ${done.map((s) => repsWeight(s, '@')).join(', ')}`;
  return withExtras(text, extra);
}

const leadingNumber = (v) => {
  const m = String(v).match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
};

// Heaviest completed set; ties (or no numeric weights) go to most reps, then the later set.
export function topSet(sets) {
  let best = null;
  for (const s of sets.filter((x) => x.done)) {
    if (!best) { best = s; continue; }
    const w = leadingNumber(s.weight), bw = leadingNumber(best.weight);
    const r = leadingNumber(s.reps) ?? 0, br = leadingNumber(best.reps) ?? 0;
    if ((w ?? -Infinity) > (bw ?? -Infinity) || ((w ?? -Infinity) === (bw ?? -Infinity) && r >= br)) best = s;
  }
  return best;
}

// Anchor format matches the coach's existing log style: "Floor press 30s x10 (RPE 7)".
export function buildSummary(plan, results, extras) {
  const workout = [];
  const anchors = [];
  plan.blocks.forEach((b, bi) =>
    b.exercises.forEach((e, ei) => {
      const sets = results[bi][ei];
      const x = extras ? extras[bi][ei] : null;
      workout.push(formatExercise(e.name, sets, x));
      if (e.anchor) {
        const t = topSet(sets);
        if (t) anchors.push(withExtras(`${e.name} ${t.weight ? `${t.weight} ` : ''}x${t.reps}`, x && { rpe: x.rpe }));
      }
    }),
  );
  return { workout: workout.join('\n'), anchorLifts: anchors.join('\n') };
}

// Display only: split the saved Workout text back into the plan's blocks. buildSummary writes one
// line per plan exercise, in plan order, so line i belongs to the i-th exercise. If the counts do
// not match (an older row, a hand edit in Notion, an edited plan), return null and the page shows
// the flat Workout text instead of guessing.
export function groupWorkout(plan, workout) {
  if (!plan || !Array.isArray(plan.blocks) || !workout) return null;
  const lines = String(workout).split('\n');
  const total = plan.blocks.reduce((n, b) => n + b.exercises.length, 0);
  if (!total || lines.length !== total) return null;
  let i = 0;
  return plan.blocks
    .map((b) => ({ name: b.name, lines: b.exercises.map(() => lines[i++]) }))
    .filter((g) => g.lines.length);
}

export function richText(text) {
  const out = [];
  for (let i = 0; i < text.length; i += RT_CHUNK) out.push({ type: 'text', text: { content: text.slice(i, i + RT_CHUNK) } });
  return out;
}

export const plainText = (rt) => (Array.isArray(rt) ? rt.map((t) => t.plain_text ?? t.text?.content ?? '').join('') : '');

// Session fields from the browser -> validated values; null means "leave it alone".
export function cleanFields(f = {}) {
  const num = (v, lo, hi, step) => {
    if (v === '' || v == null) return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`value ${v} out of range ${lo}-${hi}`);
    return Math.round(n / step) * step;
  };
  return {
    energy: num(f.energy, 1, 5, 1),
    rpe: num(f.rpe, 1, 10, 0.5),
    duration: num(f.duration, 0, 600, 1),
    stretching: !!f.stretching,
    pain: str(f.pain, 2000),
  };
}

export const normalizeId = (id) => String(id || '').replace(/-/g, '').toLowerCase();
export const isNotionId = (id) => /^[0-9a-f]{32}$/.test(normalizeId(id));

// ---------- exercise library ----------
const PHOTO_PREFIX = 'https://eddiezaragoza.com/images/exercises/';
const VIDEO_PREFIXES = ['https://www.youtube.com/', 'https://youtube.com/', 'https://youtu.be/', 'https://m.youtube.com/'];
const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Notion library row -> what the page needs. Photos must be our own hosted files (served same-origin, so the CSP
// stays 'self'); videos must be YouTube. Anything else is dropped, since coaches can add rows.
export function libraryEntry(props) {
  const text = (k) => plainText(props[k]?.rich_text);
  const photo = (k) => {
    const u = props[k]?.url || '';
    return u.startsWith(PHOTO_PREFIX) && !u.includes('..') ? `/images/exercises/${u.slice(PHOTO_PREFIX.length)}` : null;
  };
  const video = props.Video?.url || '';
  return {
    name: plainText(props.Name?.title),
    match: props['Photo Match']?.select?.name || 'None',
    note: text('Photo Note'),
    cue: text('Cue'),
    steps: text('Steps').split('\n').map((s) => s.replace(/^\s*\d+[.)]\s*/, '').trim()).filter(Boolean),
    photos: [photo('Image Start'), photo('Image End')].filter(Boolean),
    video: VIDEO_PREFIXES.some((p) => video.startsWith(p)) ? video : null,
    also: text('Also Called').split(',').map((s) => s.trim()).filter(Boolean),
  };
}

// Index by name and every alias; lookups ignore case, spaces and punctuation, and a trailing "s".
export function buildLibraryIndex(entries) {
  const index = new Map();
  for (const e of entries) {
    for (const n of [e.name, ...e.also]) {
      const k = normName(n);
      if (k && !index.has(k)) index.set(k, e);
    }
  }
  return index;
}

function lookup(index, name) {
  const k = normName(name);
  return (k && (index.get(k) || index.get(k.replace(/s$/, '')) || index.get(`${k}s`))) || null;
}

// Exact name or alias first; then the name without details like "(strict, max)", ", nose-breathing pace" or
// "+ leg swings", which coaches tend to tack on.
export function findExercise(index, name) {
  const s = String(name || '');
  return lookup(index, s) || lookup(index, s.replace(/\(.*?\)/g, '')) || lookup(index, s.split(/[(,+/]/)[0]) || null;
}

export const youtubeSearch = (name) =>
  `https://www.youtube.com/results?search_query=${encodeURIComponent(`${name} exercise proper form`)}`;
