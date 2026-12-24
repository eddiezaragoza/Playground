(() => {
  const $ = (id) => document.getElementById(id);
  function parse(text) {
    const items = [];
    let section = '';
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (line.startsWith('#')) section = line.replace(/^#+\s*/, '');
      else if (line) items.push({ text: line, section });
    }
    return items;
  }
  $('new').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    $('msg').textContent = 'Creating…';
    try {
      const res = await fetch('/lists/api/new', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: $('title').value, password: $('password').value, items: parse($('items').value) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      $('snippet').value = `<div data-shared-list="${data.key}"></div>\n<script src="/lists/embed.js"></script>`;
      $('msg').textContent = 'Created.';
      $('password').value = '';
      $('done').hidden = false;
      $('snippet').select();
    } catch (err) {
      $('msg').textContent = err.message || 'No connection. Please try again.';
    }
    btn.disabled = false;
  });
})();
