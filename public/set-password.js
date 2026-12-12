(async () => {
  const token = location.hash.slice(1);
  // Keep the token out of the address bar and history once read.
  if (token) history.replaceState(null, '', location.pathname);
  try {
    if (!token) throw new Error('This link is missing its code. Open it again from your email, or get a new one.');
    const who = await api('POST', '/api/link/check', { token });
    $('who').textContent = `${who.name} · ${who.email}`;
    $('username').value = who.email;
    if (who.purpose === 'reset') $('title').textContent = 'Choose a new password';
    $('checking').hidden = true;
    $('f').hidden = false;
    $('password').focus();
  } catch (err) {
    $('checking').hidden = true;
    if (err.status !== 404) $('bad-text').textContent = err.message;
    $('bad').hidden = false;
    return;
  }
  $('f').addEventListener('submit', async (e) => {
    e.preventDefault();
    showError($('err'), '');
    if ($('password').value !== $('password2').value) return showError($('err'), 'The two passwords don\'t match.');
    $('go').disabled = true;
    try {
      await api('POST', '/api/link/set-password', { token, password: $('password').value });
      location.href = '/';
    } catch (err) {
      showError($('err'), err.message);
      $('go').disabled = false;
    }
  });
})();
