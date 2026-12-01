// Pestañas con el hash de la URL (#sesiones): recargar y atrás/adelante conservan la pestaña.
export const PESTANAS = ['inicio', 'sesiones', 'ambiente', 'actividad', 'insights', 'dispositivo'];

let alCambiar = () => {};

export function tabActual() {
  const h = location.hash.replace('#', '');
  return PESTANAS.includes(h) ? h : 'inicio';
}

function mostrar(tab) {
  document.querySelectorAll('nav [data-tab]').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  });
  PESTANAS.forEach((t) => {
    const s = document.getElementById(`tab-${t}`);
    if (s) s.hidden = t !== tab;
  });
  alCambiar(tab);
}

export function irA(tab) {
  const destino = PESTANAS.includes(tab) ? tab : 'inicio';
  if (location.hash !== `#${destino}`) location.hash = destino; // dispara hashchange → mostrar
  else mostrar(destino);
}

export function iniciarTabs(onCambio) {
  alCambiar = onCambio || alCambiar;
  document.querySelectorAll('nav [data-tab]').forEach((b) => b.addEventListener('click', () => irA(b.dataset.tab)));
  // Flechas izquierda/derecha entre pestañas (patrón tablist)
  document.querySelector('nav[role=tablist]')?.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = PESTANAS.indexOf(tabActual());
    const j = (i + (e.key === 'ArrowRight' ? 1 : -1) + PESTANAS.length) % PESTANAS.length;
    irA(PESTANAS[j]);
    document.querySelector(`nav [data-tab="${PESTANAS[j]}"]`)?.focus();
  });
  window.addEventListener('hashchange', () => mostrar(tabActual()));
  mostrar(tabActual());
}
