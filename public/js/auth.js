document.addEventListener('DOMContentLoaded', () => {
  const alertBox = document.getElementById('auth-alert');

  function showError(msg) {
    if (!alertBox) return;
    alertBox.textContent = msg;
    alertBox.className = 'alert alert-error show';
  }

  function clearError() {
    if (!alertBox) return;
    alertBox.className = 'alert alert-error';
    alertBox.textContent = '';
  }

  const loginForm = document.getElementById('login-form');
  if (loginForm) {
    document.querySelectorAll('.demo-fill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById('login-identifier').value = btn.dataset.email;
        document.getElementById('login-password').value = 'DevPass123!';
        clearError();
      });
    });

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();
      const identifier = document.getElementById('login-identifier').value.trim();
      const password = document.getElementById('login-password').value;

      if (!identifier || !password) {
        showError('Please enter both your email/Employee ID and password.');
        return;
      }

      const btn = document.getElementById('login-submit-btn');
      btn.disabled = true;
      btn.textContent = 'Signing in...';

      try {
        await window.DevConnect.api('/api/auth/login', {
          method: 'POST',
          body: { identifier, password }
        });
        window.location.href = '/dashboard.html';
      } catch (err) {
        showError(err.message);
        btn.disabled = false;
        btn.textContent = 'Sign In to Workspace';
      }
    });
  }

  const registerForm = document.getElementById('register-form');
  if (registerForm) {
    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();

      const full_name = document.getElementById('reg-name').value.trim();
      const employee_id = document.getElementById('reg-empid').value.trim();
      const email = document.getElementById('reg-email').value.trim();
      const job_role = document.getElementById('reg-role').value.trim();
      const department = document.getElementById('reg-dept').value.trim();
      const password = document.getElementById('reg-password').value;

      if (!full_name || !employee_id || !email || !job_role || !department || !password) {
        showError('Please fill in all required registration fields.');
        return;
      }
      if (password.length < 6) {
        showError('Password must be at least 6 characters.');
        return;
      }

      const btn = document.getElementById('reg-submit-btn');
      btn.disabled = true;
      btn.textContent = 'Creating account...';

      try {
        await window.DevConnect.api('/api/auth/register', {
          method: 'POST',
          body: { full_name, employee_id, email, job_role, department, password }
        });
        window.location.href = '/dashboard.html';
      } catch (err) {
        showError(err.message);
        btn.disabled = false;
        btn.textContent = 'Create Account & Enter Workspace';
      }
    });
  }
});
