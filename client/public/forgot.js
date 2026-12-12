(() => {
  $('f').addEventListener('submit', async (e) => {
    e.preventDefault();
    showError($('err'), '');
    $('go').disabled = true;
    try {
      const out = await api('POST', '/api/forgot', { email: $('email').value });
      $('done-text').textContent = out.emailed
        ? 'If that email has a login, we\'ve sent it a link to choose a new password. It works for 24 hours.'
        : 'If that email has a login, we\'ve let O Double G know. They\'ll send you a link to choose a new password, usually within one business day.';
      $('f').hidden = true;
      $('done').hidden = false;
      document.querySelector('#done h1').focus();
    } catch (err) {
      showError($('err'), err.message);
      $('go').disabled = false;
    }
  });
})();
