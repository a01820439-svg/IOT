// Pestaña Actividad: comandos del panel, eventos de actuadores y lecturas (filtrables por sesión).
import { escapeHtml, formatHora } from '../utils.js';

const cableados = new WeakSet();
let ctxActual = null;

function cablear(root) {
  if (cableados.has(root) || typeof root.addEventListener !== 'function') return;
  cableados.add(root);
  root.addEventListener('click', (e) => {
    if (e.target.closest?.('[data-limpiar]') && ctxActual) ctxActual.ir('actividad', { sessionId: null });
  });
}

const hora = (iso) => (iso && !Number.isNaN(Date.parse(iso)) ? formatHora(new Date(iso)) : '—');
const n = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v).toFixed(d));

function detalleComando(c) {
  const p = c.parametros || {};
  if (c.tipo === 'mensaje_lcd' && p.texto) return ` «${p.texto}»`;
  if (c.tipo === 'led') return ` ${p.modo ?? ''}${p.color ? ` ${p.color}` : ''}`;
  if (c.tipo === 'sonar_buzzer' && p.patron) return ` ${p.patron}`;
  return '';
}

function estadoComando(c) {
  if (c.estado === 'pendiente') return '<span class="st-wait">pendiente…</span>';
  if (c.estado === 'rechazado') return `<span class="st-no">rechazado · ${escapeHtml(c.resultado ?? 'sin motivo')}</span>`;
  const lat = c.ejecutado_en && c.creado_en ? (Date.parse(c.ejecutado_en) - Date.parse(c.creado_en)) / 1000 : null;
  return `<span>ejecutado${lat !== null && lat >= 0 ? ` · ${lat.toFixed(1)} s` : ''}${escapeHtml(detalleComando(c))}</span>`;
}

function comandos(store, ctx) {
  const lista = ctx.filtro?.sessionId != null ? [] : store.comandos;
  if (ctx.filtro?.sessionId != null) return '<p class="empty">Los comandos no se agrupan por sesión. Quita el filtro para verlos.</p>';
  if (!lista.length) {
    const hayHistorial = typeof ctx.api?.data?.listCommands === 'function';
    return `<p class="empty">${hayHistorial ? 'Sin comandos.' : 'Aún no hay comandos en esta visita.'}</p>`;
  }
  return `<ul class="tl">${lista.slice(0, 30).map((c) => `
    <li><span class="when">${hora(c.creado_en)}</span><span class="who">${escapeHtml(c.tipo)}</span>${estadoComando(c)}</li>`).join('')}</ul>`;
}

function actuadores(eventos) {
  if (!eventos.length) return '<p class="empty">Sin eventos de actuadores.</p>';
  return `<ul class="tl">${eventos.slice(0, 40).map((e) => `
    <li><span class="when">${hora(e.registrado_en)}</span><span class="who">${escapeHtml(e.actuador)}</span>
      <span>${escapeHtml(e.accion)}${e.valor ? ` · ${escapeHtml(e.valor)}` : ''}${e.sesion_id != null ? ` <span class="mut">· sesión ${Number(e.sesion_id)}</span>` : ''}</span></li>`).join('')}</ul>`;
}

function lecturas(filas, config) {
  if (!filas.length) return '<p class="empty">Sin lecturas.</p>';
  const umbral = Number(config?.umbral_distancia_cm ?? 8);
  const tempMax = Number(config?.temp_maxima_c ?? 28);
  const luzMin = Number(config?.luz_minima_pct ?? 40);
  const td = (v, fuera, d = 1) => {
    const x = n(v, d);
    return `<td class="r mono${x !== null && fuera(Number(x)) ? ' tom' : ''}">${x ?? '—'}</td>`;
  };
  return `<div class="tablewrap"><table>
    <thead><tr><th>Hora</th><th class="r">Dist. cm</th><th class="r">Temp. °C</th><th class="r">Hum. %</th><th class="r">Luz %</th></tr></thead>
    <tbody>${filas.slice(0, 60).map((l) => `<tr>
      <td class="mono">${hora(l.registrado_en)}</td>
      ${td(l.distancia_cm, (x) => x > umbral)}
      ${td(l.temperatura_c, (x) => x > tempMax)}
      ${td(l.humedad_pct, (x) => x < 35 || x > 65, 0)}
      ${td(l.luz_pct, (x) => x < luzMin, 0)}
    </tr>`).join('')}</tbody></table></div>`;
}

export function render(root, store, ctx) {
  ctxActual = ctx;
  cablear(root);
  const sid = ctx.filtro?.sessionId ?? null;
  const f = sid != null && store.filtradas?.sessionId === sid ? store.filtradas : null;
  const eventos = f ? f.eventos : store.eventos;
  const filas = f ? f.lecturas : store.lecturas;
  const errorFiltro = sid != null && !f ? store.errores.filtradas : null;
  const cargando = sid != null && !f && !errorFiltro;

  root.innerHTML = `
    <div class="pagehead"><h1 class="serif">Actividad</h1>
      <p class="row">${sid != null
        ? `Filtrando: <button type="button" class="chip on" data-limpiar aria-label="Quitar filtro de la sesión ${Number(sid)}">Sesión ${Number(sid)} ✕</button>`
        : 'Todo el dispositivo · elige una sesión en Sesiones para filtrar'}</p>
    </div>
    ${errorFiltro ? `<p class="error" style="padding:18px 0">No se pudo cargar la sesión ${Number(sid)}: ${escapeHtml(errorFiltro)}</p>` : cargando ? '<p class="empty">Cargando la sesión…</p>' : `
    <div class="cols" style="grid-template-columns:1fr 1fr 1.2fr">
      <div class="pad">
        <h2 class="serif">Comandos</h2>
        <p class="lbl" style="margin:0 0 8px">Lo que el panel le pidió al dispositivo</p>
        ${comandos(store, ctx)}
      </div>
      <div class="pad">
        <h2 class="serif">Actuadores</h2>
        <p class="lbl" style="margin:0 0 8px">LCD, buzzer y tira LED</p>
        ${store.errores.eventos ? `<p class="error">${escapeHtml(store.errores.eventos)}</p>` : ''}
        ${actuadores(eventos)}
      </div>
      <div class="pad">
        <h2 class="serif">Lecturas</h2>
        <p class="lbl" style="margin:0 0 8px">${sid != null ? `Sensores durante la sesión ${Number(sid)}` : 'Últimas lecturas de los sensores'}</p>
        ${store.errores.lecturas ? `<p class="error">${escapeHtml(store.errores.lecturas)}</p>` : ''}
        ${lecturas(filas, store.config)}
      </div>
    </div>`}`;
}
