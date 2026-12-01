import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generarInsights } from '../../js/insights.js';

const cfg = { umbral_distancia_cm: 8, luz_minima_pct: 40, temp_maxima_c: 28 };
const ses = (id, estado, levantamientos = 0) => ({ id, estado, levantamientos });
const lec = (sesion_id, extra) => ({ id: Math.random(), sesion_id, luz_pct: 60, temperatura_c: 24, distancia_cm: 5, celular_presente: true, ...extra });

test('insight_abandono_ambiente', () => {
  const r = generarInsights({
    sesiones: [ses(30, 'abandonada', 2), ses(29, 'abandonada', 1), ses(31, 'completada')],
    lecturas: [lec(30, { luz_pct: 33 }), lec(29, {})],
    config: cfg,
  });
  assert.equal(r[0].id, 'abandono-ambiente');
  assert.equal(r[0].titulo, 'Abandonas cuando hay poca luz o calor.');
  assert.deepEqual(r[0].evidencia, { valor: '1 de 2', etiqueta: 'abandonos con ambiente fuera de rango' });
});

test('insight_mejor_hora', () => {
  const r = generarInsights({
    sesiones: [ses(1, 'completada', 1)],
    porHora: [
      { hora: 10, sesiones: 3, minutos_promedio: 24, levantamientos_promedio: 0.6 },
      { hora: 16, sesiones: 1, minutos_promedio: 30, levantamientos_promedio: 2 },
    ],
    config: cfg,
  });
  const i = r.find((x) => x.id === 'mejor-hora');
  assert.equal(i.titulo, 'Tu mejor hora es a las 10 h.');
  assert.equal(i.evidencia.valor, '0.6');
});

test('insight_umbral', () => {
  const r = generarInsights({
    sesiones: [ses(1, 'completada', 1)],
    lecturas: [lec(1, { distancia_cm: 8.5 }), lec(1, { distancia_cm: 9 }), lec(1, { distancia_cm: 11, celular_presente: false })],
    config: cfg,
  });
  const i = r.find((x) => x.id === 'umbral-estricto');
  assert.equal(i.titulo, 'El umbral de 8 cm podría ser muy estricto.');
  assert.equal(i.evidencia.valor, '2');
});

test('insight_ignora_nulos', () => {                   // Review Focus 1
  const r = generarInsights({
    sesiones: [ses(30, 'abandonada', 1)],
    lecturas: [lec(30, { luz_pct: null, temperatura_c: null, distancia_cm: null })],
    config: cfg,
  });
  assert.ok(!r.some((x) => x.id === 'abandono-ambiente'));
  assert.ok(r.every((x) => !/NaN|null|undefined/.test(x.titulo + x.texto + x.evidencia.valor)));
});

test('insight_fallback', () => {
  const r = generarInsights({});
  assert.equal(r.length, 1);
  assert.equal(r[0].id, 'sin-datos');
  assert.equal(r[0].titulo, 'Todavía no hay suficientes sesiones.');
});
