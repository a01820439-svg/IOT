import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barras, linea } from '../../js/charts.js';

const alturas = (html) => [...html.matchAll(/height:([\d.]+)%/g)].map((m) => m[1]);

test('barras_alturas', () => {
  const html = barras([0, 50, 100], { etiquetas: ['a', 'b', 'hoy'], resaltarUltimo: true });
  assert.deepEqual(alturas(html), ['2', '50', '100']);
  assert.equal((html.match(/class="today"/g) || []).length, 1);
  assert.ok(html.lastIndexOf('class="today"') > html.indexOf('height:50%'));
  assert.match(html, /<div class="axis">.*hoy/s);
});

test('barras_todo_cero', () => {
  assert.deepEqual(alturas(barras([0, 0, 0])), ['2', '2', '2']);
});

test('linea_huecos', () => {                           // Review Focus 1
  const pts = [1, 2, null, 3, 4].map((v, i) => ({ t: i * 1000, v }));
  const svg = linea(pts);
  assert.equal((svg.match(/<polyline/g) || []).length, 2);
  assert.ok(!/NaN/.test(svg));
});

test('linea_umbral_y_sombreado', () => {
  const pts = [20, 25, 30].map((v, i) => ({ t: i * 1000, v }));
  const svg = linea(pts, { umbral: 28, sombreados: [{ desde: 500, hasta: 1500 }] });
  assert.match(svg, /stroke-dasharray/);
  assert.match(svg, /var\(--tom\)/);
  assert.match(svg, /<rect[^>]*var\(--soft\)/);
});

test('linea_vacia', () => {
  assert.match(linea([]), /Sin lecturas/);
  assert.match(linea([{ t: 0, v: null }]), /Sin lecturas/);
});
