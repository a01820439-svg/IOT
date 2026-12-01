import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tiempoRestante, crearOverdrive } from '../../js/api/overdrive-api.js';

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

// Cliente falso: registra la cadena de llamadas del query builder de supabase-js.
function clienteFalso(filas = []) {
  const llamadas = [];
  const builder = new Proxy({}, {
    get(_, prop) {
      if (prop === 'then') return (res) => res({ data: filas, error: null });
      return (...args) => { llamadas.push([prop, ...args]); return builder; };
    },
  });
  const createClient = () => ({ from: (t) => { llamadas.push(['from', t]); return builder; } });
  return { createClient, llamadas };
}

test('listCommands_mas_nuevos_primero', async () => {
  const { createClient, llamadas } = clienteFalso([{ id: 2 }, { id: 1 }]);
  const api = crearOverdrive({ createClient });
  assert.deepEqual(await api.data.listCommands('OVERDRIVE-01', { limit: 5 }), [{ id: 2 }, { id: 1 }]);
  assert.deepEqual(llamadas, [
    ['from', 'comando'], ['select', '*'], ['eq', 'dispositivo_id', 'OVERDRIVE-01'],
    ['order', 'creado_en', { ascending: false }], ['limit', 5],
  ]);
});

test('listCommands_limite_por_defecto', async () => {
  const { createClient, llamadas } = clienteFalso();
  await crearOverdrive({ createClient }).data.listCommands('X');
  assert.deepEqual(llamadas.at(-1), ['limit', 20]);
});
