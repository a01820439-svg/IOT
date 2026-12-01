// Interruptor Claro / Oscuro. El tema inicial lo pone el script en <head> (sin parpadeo).
const CLAVE = 'overdrive_tema';

function guardar(tema) {
  try { localStorage.setItem(CLAVE, tema); } catch { /* almacenamiento bloqueado: solo esta visita */ }
}

function marcar(tema) {
  document.querySelectorAll('.theme button[data-th]').forEach((b) => {
    const on = b.dataset.th === tema;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

export function iniciarTema() {
  marcar(document.documentElement.dataset.theme || 'light');
  document.querySelectorAll('.theme button[data-th]').forEach((b) => {
    b.addEventListener('click', () => {
      const tema = b.dataset.th;
      document.documentElement.dataset.theme = tema;
      guardar(tema);
      marcar(tema);
    });
  });
}
