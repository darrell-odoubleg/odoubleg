(() => {
  const staff = $('f').hasAttribute('data-staff');
  $('f').addEventListener('submit', async (e) => {
    e.preventDefault();
    showError($('err'), '');
    if (!$('email').value.trim() || !$('password').value) return showError($('err'), 'Enter your email and password.');
    $('go').disabled = true;
    try {
      await api('POST', staff ? '/api/staff/login' : '/api/login', { email: $('email').value, password: $('password').value });
      location.href = staff ? '/staff' : '/';
    } catch (err) {
      showError($('err'), err.message);
      $('go').disabled = false;
    }
  });
})();
