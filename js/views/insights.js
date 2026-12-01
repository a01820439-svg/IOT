// Pestaña Insights: lista editorial numerada.
import { generarInsights } from '../insights.js';
import { escapeHtml } from '../utils.js';

export function render(root, store) {
  const items = generarInsights({ sesiones: store.sesiones, lecturas: store.lecturas, config: store.config, porHora: store.porHora });
  root.innerHTML = `
    <div class="pagehead"><h1 class="serif">Insights</h1><p>Cruce de sesiones, lecturas y tus umbrales</p></div>
    ${items.map((it, i) => `
      <article class="ins">
        <div class="n">${String(i + 1).padStart(2, '0')}</div>
        <div><h3>${escapeHtml(it.titulo)}</h3><p>${escapeHtml(it.texto)}</p></div>
        <div class="ev"><b>${escapeHtml(it.evidencia.valor)}</b>${escapeHtml(it.evidencia.etiqueta)}</div>
      </article>`).join('')}`;
}
