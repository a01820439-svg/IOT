// Pantalla de acceso: una sola cuenta del equipo, sin registro.
const MENSAJES = { 'Invalid login credentials': 'Correo o contraseña incorrectos.' };

export function renderLogin(root, { onSubmit }) {
  root.innerHTML = `
    <div class="art">
      <div class="serif" style="font-size:28px;font-style:italic">Overdrive</div>
      <div>
        <h1>Deja el celular.<br><span class="tom">Empieza a estudiar.</span></h1>
        <p>Panel de la base OVERDRIVE: sesiones Pomodoro, ambiente de estudio y control del dispositivo en vivo.</p>
      </div>
      <div class="lbl">Implementación del IoT · Tec de Monterrey · 2026</div>
    </div>
    <form id="login-form" novalidate>
      <h2 class="serif" style="font-size:30px">Iniciar sesión</h2>
      <label>Correo<input id="login-email" class="in" type="email" autocomplete="username" required></label>
      <label>Contraseña<input id="login-pw" class="in" type="password" autocomplete="current-password" required></label>
      <span id="login-error" class="error" role="alert"></span>
      <button class="btn" type="submit" style="justify-self:start">Entrar</button>
      <span class="lbl">Cuenta única del equipo · sin registro</span>
    </form>`;

  const form = root.querySelector('#login-form');
  const error = root.querySelector('#login-error');
  const boton = form.querySelector('button[type=submit]');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = root.querySelector('#login-email').value.trim();
    const pw = root.querySelector('#login-pw').value;
    if (!email || !pw) { error.textContent = 'Escribe tu correo y contraseña.'; return; }
    error.textContent = '';
    boton.disabled = true;
    boton.textContent = 'Entrando…';
    try {
      await onSubmit(email, pw);
    } catch (err) {
      error.textContent = MENSAJES[err.message] || err.message || 'No se pudo iniciar sesión.';
    } finally {
      boton.disabled = false;
      boton.textContent = 'Entrar';
    }
  });
}
