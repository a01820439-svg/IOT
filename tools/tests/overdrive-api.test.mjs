import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tiempoRestante } from '../../js/api/overdrive-api.js';

const T = Date.parse('2026-12-01T12:00:00Z');
const est = (fase, segundos_restantes) => ({ fase, segundos_restantes, actualizado_en: new Date(T).toISOString() });

test('enfoque_cuenta_regresiva', () => {
  assert.deepEqual(tiempoRestante(est('enfoque', 600), T + 60_000),
    { fase: 'enfoque', segundos: 540, pausado: false, desconectado: false });
});

test('descanso_cuenta_regresiva', () => {
  assert.equal(tiempoRestante(est('descanso', 300), T + 30_000).segundos, 270);
});

test('alerta_pausado', () => {
  assert.deepEqual(tiempoRestante(est('alerta', 300), T + 60_000),
    { fase: 'alerta', segundos: 300, pausado: true, desconectado: false });
});

test('nunca_negativo', () => {
  assert.equal(tiempoRestante(est('enfoque', 10), T + 60_000).segundos, 0);
});

test('timer_desconectado', () => {
  const r = tiempoRestante(est('enfoque', 600), T + 91_000);
  assert.equal(r.desconectado, true);
  assert.equal(tiempoRestante(est('enfoque', 600), T + 89_000).desconectado, false);
});

test('inactivo', () => {
  assert.deepEqual(tiempoRestante(est('inactivo', 0), T + 1000),
    { fase: 'inactivo', segundos: 0, pausado: false, desconectado: false });
});

test('null_estado', () => {
  assert.deepEqual(tiempoRestante(null, T),
    { fase: 'inactivo', segundos: 0, pausado: false, desconectado: true });
});
