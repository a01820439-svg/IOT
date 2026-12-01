// Gráficas como cadenas HTML/SVG puras. Los colores salen de los tokens CSS,
// así que siguen el tema claro/oscuro sin código extra.
import { escapeHtml } from './utils.js';

export function barras(valores, { etiquetas = [], resaltarUltimo = false } = {}) {
  const nums = valores.map((v) => Math.max(0, Number(v) || 0));
  const max = Math.max(0, ...nums);
  const cols = nums.map((v, i) => {
    const pct = max === 0 ? 2 : Math.max(2, Math.round((v / max) * 100));
    const cls = resaltarUltimo && i === nums.length - 1 ? ' class="today"' : '';
    return `<div${cls} style="height:${pct}%" title="${escapeHtml(etiquetas[i] ?? '')}: ${v}"></div>`;
  });
  const ejes = etiquetas.map((e) => `<span>${escapeHtml(e)}</span>`).join('');
  return `<div class="chart">${cols.join('')}</div><div class="axis">${ejes}</div>`;
}

export function linea(puntos, { umbral = null, sombreados = [], ancho = 1000, alto = 180, min, max } = {}) {
  const validos = puntos.filter((p) => p.v !== null && p.v !== undefined && Number.isFinite(Number(p.v)));
  if (validos.length === 0) return '<p class="mut">Sin lecturas en este periodo.</p>';

  const t0 = puntos[0].t;
  const t1 = puntos[puntos.length - 1].t;
  const valores = validos.map((p) => Number(p.v));
  if (umbral !== null) valores.push(Number(umbral));
  let lo = min ?? Math.min(...valores);
  let hi = max ?? Math.max(...valores);
  if (min === undefined || max === undefined) {
    const pad = (hi - lo) * 0.1 || 1;
    if (min === undefined) lo -= pad;
    if (max === undefined) hi += pad;
  }

  const x = (t) => (t1 === t0 ? ancho / 2 : ((t - t0) / (t1 - t0)) * ancho);
  const y = (v) => alto - ((v - lo) / (hi - lo)) * alto;
  const r = (n) => Math.round(n * 10) / 10;

  const partes = [];
  for (const s of sombreados) {
    const xa = Math.max(0, x(s.desde));
    const xb = Math.min(ancho, x(s.hasta));
    if (xb > xa) partes.push(`<rect x="${r(xa)}" y="0" width="${r(xb - xa)}" height="${alto}" fill="var(--soft)"/>`);
  }
  if (umbral !== null) {
    const yu = r(y(Number(umbral)));
    partes.push(`<line x1="0" y1="${yu}" x2="${ancho}" y2="${yu}" stroke="var(--tom)" stroke-dasharray="4 5" stroke-width="1.2" vector-effect="non-scaling-stroke"/>`);
  }

  // Un polyline por tramo continuo: las lecturas fallidas (null) dejan un hueco.
  let tramo = [];
  const cerrar = () => {
    if (tramo.length) partes.push(`<polyline fill="none" stroke="var(--ink)" stroke-width="1.6" vector-effect="non-scaling-stroke" points="${tramo.join(' ')}"/>`);
    tramo = [];
  };
  for (const p of puntos) {
    const ok = p.v !== null && p.v !== undefined && Number.isFinite(Number(p.v));
    if (!ok) { cerrar(); continue; }
    tramo.push(`${r(x(p.t))},${r(y(Number(p.v)))}`);
  }
  cerrar();

  return `<svg class="linechart" viewBox="0 0 ${ancho} ${alto}" preserveAspectRatio="none" role="img">${partes.join('')}</svg>`;
}
