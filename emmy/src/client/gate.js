// Party code screen: posts the code, and on success reloads into the planning page.
(() => {
  const base = location.pathname.replace(/\/+$/, '');
  const form = document.getElementById('join');
  const msg = document.getElementById('msg');
  const btn = form.querySelector('button');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    btn.disabled = true;
    msg.textContent = 'Checking…';
    msg.className = 'msg';
    try {
      const res = await fetch(`${base}/api/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: form.code.value }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) { msg.textContent = 'Yay! 🎉'; location.reload(); return; }
      msg.textContent = body.error || 'Something went wrong. Please try again.';
    } catch {
      msg.textContent = 'No connection. Please try again.';
    }
    msg.className = 'msg bad';
    btn.disabled = false;
  });
})();
