// Gatlinburg trip page: countdown, calendar file, packing checklist.
(() => {
  const $ = (id) => document.getElementById(id);
  // Gatlinburg is on Eastern time; late December is EST (UTC-5).
  const START = Date.parse('2026-12-26T16:00:00-05:00');
  const END = Date.parse('2026-12-30T10:00:00-05:00');
  const pad = (n) => String(n).padStart(2, '0');
  function tick() {
    const now = Date.now();
    if (now >= END) {
      $('cd-title').textContent = 'What a trip! 🏔️';
      $('clock').hidden = true;
      $('cd-note').textContent = 'Thanks for the memories, Zaragozas.';
      return false;
    }
    if (now >= START) {
      $('cd-title').textContent = "We're in the mountains! 🎉";
      $('clock').hidden = true;
      $('cd-note').textContent = 'Checkout is Wednesday, Dec 30 at 10:00 AM.';
      return true;
    }
    let s = Math.floor((START - now) / 1000);
    const d = Math.floor(s / 86400); s -= d * 86400;
    const h = Math.floor(s / 3600); s -= h * 3600;
    const m = Math.floor(s / 60); s -= m * 60;
    $('cd-d').textContent = d; $('cd-h').textContent = pad(h); $('cd-m').textContent = pad(m); $('cd-s').textContent = pad(s);
    return true;
  }
  if (tick()) { const t = setInterval(() => { if (!tick()) clearInterval(t); }, 1000); }

  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//eddiezaragoza.com//gatlinburg//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT', 'UID:gatlinburg-trip-2026@eddiezaragoza.com', 'DTSTAMP:20261222T000000Z',
    'DTSTART:20261226T210000Z', 'DTEND:20261230T150000Z',
    'SUMMARY:Gatlinburg family trip (cabin)', 'LOCATION:Gatlinburg\\, TN',
    'DESCRIPTION:Check-in Sat 4:00 PM. Checkout Wed 10:00 AM.',
    'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', 'DESCRIPTION:Gatlinburg trip tomorrow. Leave early!', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
  $('ics').href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));

  const KEY = 'gat:pack';
  let packed = {};
  try { packed = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch {}
  const boxes = [...document.querySelectorAll('#checklist input')];
  const count = () => { $('pack-count').textContent = `${boxes.filter((b) => b.checked).length} of ${boxes.length} packed`; };
  for (const box of boxes) {
    box.checked = !!packed[box.dataset.k];
    box.addEventListener('change', () => {
      packed[box.dataset.k] = box.checked;
      try { localStorage.setItem(KEY, JSON.stringify(packed)); } catch {}
      count();
    });
  }
  count();
})();
