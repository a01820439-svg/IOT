// Alerta de pantalla completa mientras el celular está fuera de la base (fase 'alerta').
const TITULO_NORMAL = 'Overdrive';
const TITULO_ALERTA = '⚠ Regresa el celular — Overdrive';

let inicioAlerta = null;

const reloj = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function actualizarAlerta(vista, estado, ahora = Date.now()) {
  const activa = Boolean(vista?.alerta);
  document.body.classList.toggle('alerting', activa);

  if (!activa) {
    inicioAlerta = null;
    if (document.title !== TITULO_NORMAL) document.title = TITULO_NORMAL;
    return;
  }

  if (inicioAlerta === null) inicioAlerta = ahora;
  if (document.title !== TITULO_ALERTA) document.title = TITULO_ALERTA;

  const sesion = document.getElementById('alert-sesion');
  const fuera = document.getElementById('alert-fuera');
  const lev = document.getElementById('alert-levantamientos');
  if (sesion) sesion.textContent = estado?.sesion_id != null ? `Sesión ${estado.sesion_id} en pausa` : 'Sesión en pausa';
  if (fuera) fuera.textContent = reloj(ahora - inicioAlerta);
  if (lev) lev.textContent = estado?.levantamientos != null ? `Levantamiento ${estado.levantamientos} de esta sesión` : '';
}
