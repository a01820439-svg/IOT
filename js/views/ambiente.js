// Pestaña Ambiente: lecturas actuales, gráfica de las últimas 3 h con umbral y ambiente por sesión.
import { linea } from '../charts.js';
import { meterVista } from '../model/config.js';
import { escapeHtml, formatHora } from '../utils.js';

const METRICAS = {
  temperatura: { nombre: 'Temperatura', campo: 'temperatura_c', umbral: (c) => Number(c?.temp_maxima_c ?? 28), unidad: '°C' },
  humedad: { nombre: 'Humedad', campo: 'humedad_pct', umbral: () => null, unidad: '%' },
  luz: { nombre: 'Luz', campo: 'luz_pct', umbral: (c) => Number(c?.luz_minima_pct ?? 40), unidad: '%' },
};
const VENTANA_MS = 3 * 60 * 60 * 1000;
const cableados = new WeakSet();
let metrica = 'temperatura';
let ultimo = null;

function cablear(root) {
  if (cableados.has(root) || typeof root.addEventListener !== 'function') return;
  cableados.add(root);
  root.addEventListener('click', (e) => {
    const chip = e.target.closest?.('[data-metrica]');
    if (!chip || !ultimo) return;
    metrica = chip.dataset.metrica;
    render(ultimo.root, ultimo.store, ultimo.ctx);
  });
}

const n = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(Number(v).toFixed(d)));

function grafica(store, ahora) {
  const m = METRICAS[metrica];
  const desde = ahora - VENTANA_MS;
  const filas = store.lecturas
    .filter((l) => Date.parse(l.registrado_en) >= desde)
    .sort((a, b) => Date.parse(a.registrado_en) - Date.parse(b.registrado_en));
  const puntos = filas.map((l) => ({ t: Date.parse(l.registrado_en), v: n(l[m.campo]) }));
  const sombreados = store.sesiones
    .filter((s) => s.estado === 'abandonada' && s.inicio)
    .map((s) => ({ desde: Date.parse(s.inicio), hasta: Date.parse(s.fin ?? s.inicio) }))
    .filter((s) => s.hasta >= desde);
  const umbral = m.umbral(store.config);
  const svg = linea(puntos, { umbral, sombreados });
  const ejes = puntos.length > 1
    ? [0, 0.25, 0.5, 0.75, 1].map((f) => `<span>${escapeHtml(formatHora(new Date(puntos[0].t + f * (puntos.at(-1).t - puntos[0].t))))}</span>`).join('')
    : '';
  return `
    <div class="row" style="justify-content:space-between">
      <span class="lbl">Últimas 3 horas${umbral !== null ? ` · la línea punteada es tu umbral (${umbral} ${m.unidad})` : ' · confort 35 – 65 %'} · las zonas sombreadas son sesiones abandonadas</span>
      <span class="row">${Object.entries(METRICAS).map(([k, v]) => `<button type="button" class="chip" data-metrica="${k}" aria-pressed="${k === metrica}">${v.nombre}</button>`).join('')}</span>
    </div>
    ${svg}
    <div class="axis">${ejes}</div>`;
}

function tablaAmbiente(store) {
  const tempMax = Number(store.config?.temp_maxima_c ?? 28);
  const luzMin = Number(store.config?.luz_minima_pct ?? 40);
  if (!store.ambiente.length) return '<p class="empty">Todavía no hay sesiones con lecturas.</p>';
  const celda = (v, unidad, fuera) => {
    const x = n(v);
    return `<td class="r mono${x !== null && fuera(x) ? ' tom' : ''}">${x === null ? '—' : `${x} ${unidad}`}</td>`;
  };
  const filas = store.ambiente.map((a) => `
    <tr>
      <td class="mono">${Number(a.sesion_id)}</td>
      <td class="${a.estado === 'abandonada' ? 'st-ab' : a.estado === 'en_curso' ? 'st-run' : ''}">${escapeHtml(a.estado === 'en_curso' ? 'en curso' : a.estado)}</td>
      ${celda(a.temp_promedio_c, '°C', (x) => x > tempMax)}
      ${celda(a.humedad_promedio_pct, '%', (x) => x < 35 || x > 65)}
      ${celda(a.luz_promedio_pct, '%', (x) => x < luzMin)}
      ${celda(a.lecturas_fuera_rango_pct, '%', (x) => x >= 25)}
    </tr>`).join('');
  return `<div class="tablewrap"><table>
    <thead><tr><th>Sesión</th><th>Estado</th><th class="r">Temp. prom.</th><th class="r">Humedad prom.</th><th class="r">Luz prom.</th><th class="r">Lecturas fuera de rango</th></tr></thead>
    <tbody>${filas}</tbody></table></div>`;
}

export function render(root, store, ctx) {
  ultimo = { root, store, ctx };
  cablear(root);
  const lectura = store.lecturas[0] ?? null;
  const t = meterVista('temperatura', lectura, store.config);
  const h = meterVista('humedad', lectura, store.config);
  const l = meterVista('luz', lectura, store.config);
  const raw = lectura?.luz_raw != null ? ` · raw ${escapeHtml(lectura.luz_raw)}` : '';
  const intervalo = store.config?.intervalo_lectura_s ? `lectura cada ${Number(store.config.intervalo_lectura_s)} s` : 'DHT11 + LDR';

  root.innerHTML = `
    <div class="pagehead"><h1 class="serif">Ambiente</h1><p>DHT11 + LDR · ${escapeHtml(intervalo)}</p></div>
    <div class="cols bb" style="grid-template-columns:repeat(3,1fr)">
      <div class="pad stat"><span>Temperatura</span><b class="${t.fuera ? 'tom' : ''}">${escapeHtml(t.valor)}</b><span>${escapeHtml(t.nota)}</span></div>
      <div class="pad stat"><span>Humedad</span><b class="${h.fuera ? 'tom' : ''}">${escapeHtml(h.valor)}</b><span>${escapeHtml(h.nota)}</span></div>
      <div class="pad stat"><span>Luz</span><b class="${l.fuera ? 'tom' : ''}">${escapeHtml(l.valor)}</b><span>${escapeHtml(l.nota)}${raw}</span></div>
    </div>
    <div class="bb" style="padding:24px 0">${grafica(store, ctx.ahora())}</div>
    <h2 class="serif" style="margin-top:28px">Ambiente por sesión</h2>
    ${store.errores.ambiente ? `<p class="error">${escapeHtml(store.errores.ambiente)}</p>` : ''}
    ${tablaAmbiente(store)}`;
}
