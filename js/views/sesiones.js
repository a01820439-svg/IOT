// Pestaña Sesiones: resumen, enfoque por día y por hora, y la tabla de sesiones con filtro.
import { barras } from '../charts.js';
import { generarInsights } from '../insights.js';
import { escapeHtml, formatCuando, formatHora, formatDurationFromSeconds, diaLocal } from '../utils.js';

const FILTROS = [['todas', 'Todas'], ['completada', 'Completadas'], ['abandonada', 'Abandonadas']];
const cableados = new WeakSet();
let filtro = 'todas';
let ctxActual = null;
let ultimo = null; // { root, store } para repintar al cambiar el filtro

function cablear(root) {
  if (cableados.has(root) || typeof root.addEventListener !== 'function') return;
  cableados.add(root);
  root.addEventListener('click', (e) => {
    const chip = e.target.closest?.('[data-filtro]');
    if (chip) { filtro = chip.dataset.filtro; if (ultimo) render(ultimo.root, ultimo.store, ctxActual); return; }
    const fila = e.target.closest?.('[data-sesion]');
    if (fila && ctxActual) ctxActual.ir('actividad', { sessionId: Number(fila.dataset.sesion) });
  });
  root.addEventListener('keydown', (e) => {
    const fila = e.target.closest?.('[data-sesion]');
    if (fila && (e.key === 'Enter' || e.key === ' ') && ctxActual) {
      e.preventDefault();
      ctxActual.ir('actividad', { sessionId: Number(fila.dataset.sesion) });
    }
  });
}

const num = (v, d = 0) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(d));

function statRow(resumen) {
  return `
    <div class="statrow">
      <div class="stat"><b>${num(resumen?.sesiones_cerradas)}</b><span>sesiones cerradas</span></div>
      <div class="stat"><b>${num(resumen?.tasa_completadas_pct)} %</b><span>completadas</span></div>
      <div class="stat"><b>${num(resumen?.minutos_promedio)} min</b><span>enfoque promedio</span></div>
      <div class="stat"><b>${num(resumen?.levantamientos_promedio, 1)}</b><span>levantamientos por sesión</span></div>
    </div>`;
}

function graficas(store) {
  const hoy = diaLocal();
  const dias = [...store.diario].sort((a, b) => String(a.dia).localeCompare(String(b.dia)));
  const diario = dias.length
    ? barras(dias.map((d) => Number(d.minutos_enfocados) || 0), {
      etiquetas: dias.map((d) => (String(d.dia).slice(0, 10) === hoy ? 'hoy' : String(Number(String(d.dia).slice(8, 10))))),
      resaltarUltimo: String(dias.at(-1)?.dia).slice(0, 10) === hoy,
    })
    : '<p class="empty">Aún no hay días con enfoque registrado.</p>';

  const horas = [...store.porHora].sort((a, b) => a.hora - b.hora);
  const porHora = horas.length
    ? barras(horas.map((h) => Number(h.minutos_promedio) || 0), { etiquetas: horas.map((h) => String(h.hora)) })
    : '<p class="empty">Aún no hay datos por hora.</p>';
  const mejor = generarInsights({ porHora: store.porHora }).find((i) => i.id === 'mejor-hora');

  return `
    <div class="cols bb" style="grid-template-columns:1.6fr 1fr">
      <div class="pad">
        <div class="lbl">Minutos enfocados por día · ${dias.length || 14} días</div>
        ${diario}
        ${store.errores.diario ? `<p class="error">${escapeHtml(store.errores.diario)}</p>` : ''}
      </div>
      <div class="pad">
        <div class="lbl">Cuándo te enfocas mejor · minutos promedio por hora de inicio</div>
        ${porHora}
        <p class="mut" style="font-size:12.5px;margin:10px 0 0">${mejor ? escapeHtml(`${mejor.titulo} ${mejor.texto}`) : 'Se necesitan al menos dos sesiones a la misma hora.'}</p>
      </div>
    </div>`;
}

function tabla(store, sesionSel) {
  const lista = filtro === 'todas' ? store.sesiones : store.sesiones.filter((s) => s.estado === filtro);
  if (store.sesiones.length === 0) return '<p class="empty">Todavía no hay sesiones. Pon el celular en la base o inicia una desde Inicio.</p>';
  if (lista.length === 0) return '<p class="empty">No hay sesiones con este filtro.</p>';
  const filas = lista.map((s) => {
    const cls = s.estado === 'abandonada' ? 'st-ab' : s.estado === 'en_curso' ? 'st-run' : '';
    const estado = s.estado === 'en_curso' ? 'en curso' : s.estado;
    return `<tr class="clic${s.id === sesionSel ? ' sel' : ''}" data-sesion="${Number(s.id)}" tabindex="0">
      <td class="mono">${Number(s.id)}</td>
      <td>${escapeHtml(formatCuando(s.inicio))}</td>
      <td>${s.fin ? escapeHtml(formatHora(new Date(s.fin))) : '—'}</td>
      <td class="r mono">${num(s.duracion_planeada_min)} min</td>
      <td class="r mono">${escapeHtml(formatDurationFromSeconds(s.segundos_enfocados))}</td>
      <td class="r mono">${num(s.levantamientos)}</td>
      <td class="${cls}">${escapeHtml(estado)}</td>
    </tr>`;
  }).join('');
  return `<div class="tablewrap"><table>
    <thead><tr><th>Sesión</th><th>Inicio</th><th>Fin</th><th class="r">Planeada</th><th class="r">Enfocado</th><th class="r">Levantamientos</th><th>Estado</th></tr></thead>
    <tbody>${filas}</tbody></table></div>`;
}

export function render(root, store, ctx) {
  ctxActual = ctx;
  ultimo = { root, store };
  cablear(root);
  root.innerHTML = `
    <div class="pagehead"><h1 class="serif">Sesiones</h1><p>Últimas ${store.sesiones.length || 20} · ${escapeHtml(ctx.id ?? '')}</p></div>
    ${statRow(store.resumen)}
    ${graficas(store)}
    <div class="row" style="padding:18px 0 6px">
      ${FILTROS.map(([v, t]) => `<button type="button" class="chip" data-filtro="${v}" aria-pressed="${filtro === v}">${t}</button>`).join('')}
      <span class="lbl" style="margin-left:auto">Clic en una fila para ver sus lecturas y eventos</span>
    </div>
    ${store.errores.sesiones ? `<p class="error">No se pudieron cargar las sesiones: ${escapeHtml(store.errores.sesiones)}</p>` : ''}
    ${tabla(store, ctx.filtro?.sessionId)}`;
}
