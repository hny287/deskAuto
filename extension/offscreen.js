// A hidden page that writes to the system clipboard (a service worker cannot): what the agent collected, as a rich
// table (text/html) and tab-separated text, the way a real copy of a table does, so a paste keeps its cells.
chrome.runtime.onMessage.addListener((m, _sender, reply) => {
  if (m?.type !== 'offscreen-copy') return;
  const onCopy = (e) => {
    e.clipboardData.setData('text/plain', String(m.text ?? ''));
    if (m.html) e.clipboardData.setData('text/html', String(m.html));
    e.preventDefault();
  };
  document.addEventListener('copy', onCopy, { once: true });
  const ok = document.execCommand('copy');
  document.removeEventListener('copy', onCopy);
  reply({ ok });
  return true;
});
