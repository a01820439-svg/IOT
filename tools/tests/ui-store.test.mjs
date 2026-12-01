import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearStore, aplicarCambio, sesionCerro, MAX_FILAS } from '../../js/store.js';
import { crearSeguimiento } from '../../js/commands.js';

test('store_upsert_sesion', () => {
  const s = crearStore();
  aplicarCambio(s, 'sesion', { id: 31, inicio: '2026-12-01T15:30:00Z', estado: 'en_curso' }, 'INSERT');
  const tabs = aplicarCambio(s, 'sesion', { id: 31, inicio: '2026-12-01T15:30:00Z', estado: 'completada' }, 'UPDATE');
  assert.equal(s.sesiones.length, 1);
  assert.equal(s.sesiones[0].estado, 'completada');
  assert.ok(tabs.has('sesiones'));
  assert.equal(sesionCerro(s.sesiones[0]), true);
});

test('store_sesiones_ordenadas', () => {
  const s = crearStore();
  aplicarCambio(s, 'sesion', { id: 1, inicio: '2026-12-01T08:00:00Z', estado: 'completada' }, 'INSERT');
  aplicarCambio(s, 'sesion', { id: 2, inicio: '2026-12-01T09:00:00Z', estado: 'en_curso' }, 'INSERT');
  assert.deepEqual(s.sesiones.map((x) => x.id), [2, 1]);
});

test('store_tope_lecturas', () => {
  const s = crearStore();
  for (let i = 1; i <= MAX_FILAS + 1; i++) aplicarCambio(s, 'lectura', { id: i }, 'INSERT');
  assert.equal(s.lecturas.length, 200);
  assert.equal(s.lecturas[0].id, 201);
});

test('store_comando_update', () => {
  const s = crearStore();
  aplicarCambio(s, 'comando', { id: 41, tipo: 'detener', estado: 'pendiente' }, 'INSERT');
  const tabs = aplicarCambio(s, 'comando', { id: 41, tipo: 'detener', estado: 'ejecutado' }, 'UPDATE');
  assert.equal(s.comandos.length, 1);
  assert.equal(s.comandos[0].estado, 'ejecutado');
  assert.deepEqual([...tabs].sort(), ['actividad', 'dispositivo', 'inicio']);
});

test('store_dedupe', () => {
  const s = crearStore();
  aplicarCambio(s, 'lectura', { id: 7 }, 'INSERT');
  aplicarCambio(s, 'lectura', { id: 7 }, 'INSERT');
  assert.equal(s.lecturas.length, 1);
});

test('store_estado_y_delete', () => {
  const s = crearStore();
  const tabs = aplicarCambio(s, 'estado', { fase: 'enfoque' }, 'UPDATE');
  assert.equal(s.estado.fase, 'enfoque');
  assert.deepEqual([...tabs], ['inicio']);
  aplicarCambio(s, 'evento', { id: 3 }, 'INSERT');
  aplicarCambio(s, 'evento', { id: 3 }, 'DELETE');
  assert.equal(s.eventos.length, 0);
});

function reloj(t0 = 1_000_000) {
  let t = t0;
  return { ahora: () => t, avanzar: (ms) => { t += ms; } };
}

test('seguimiento_ciclo', () => {                      // Review Focus 3
  const r = reloj();
  const seg = crearSeguimiento({ ahora: r.ahora });
  seg.enviado({ id: 41, tipo: 'detener', estado: 'pendiente' }, 'inicio');
  assert.equal(seg.pendiente(), true);
  let l = seg.linea('inicio');
  assert.equal(l.tipo, 'detener');
  assert.match(l.texto, /esperando al dispositivo/);
  assert.equal(l.tono, 'mut');
  seg.actualizado({ id: 41, estado: 'rechazado', resultado: 'no hay sesión' });
  assert.equal(seg.pendiente(), false);
  l = seg.linea('inicio');
  assert.equal(l.tono, 'tom');
  assert.equal(l.texto, 'rechazado · no hay sesión');
  r.avanzar(6001);
  assert.equal(seg.linea('inicio'), null);
});

test('seguimiento_ejecutado', () => {
  const r = reloj();
  const seg = crearSeguimiento({ ahora: r.ahora });
  seg.enviado({ id: 1, tipo: 'iniciar', estado: 'pendiente' }, 'inicio');
  seg.actualizado({ id: 1, estado: 'ejecutado' });
  assert.deepEqual(seg.linea('inicio'), { tipo: 'iniciar', texto: 'ejecutado', tono: 'normal' });
});

test('seguimiento_timeout', () => {                    // Review Focus 3
  const r = reloj();
  const seg = crearSeguimiento({ ahora: r.ahora });
  seg.enviado({ id: 42, tipo: 'iniciar', estado: 'pendiente' }, 'inicio');
  r.avanzar(10_001);
  assert.equal(seg.pendiente(), false);
  const l = seg.linea('inicio');
  assert.equal(l.texto, 'el dispositivo no respondió');
  assert.equal(l.tono, 'tom');
});

test('seguimiento_por_origen', () => {
  const seg = crearSeguimiento({ ahora: reloj().ahora });
  seg.enviado({ id: 43, tipo: 'sonar_buzzer', estado: 'pendiente' }, 'dispositivo');
  assert.equal(seg.linea('inicio'), null);
  assert.equal(seg.linea('dispositivo').tipo, 'sonar_buzzer');
});

test('seguimiento_enviando_cuenta_como_pendiente', () => {  // Final review #2
  const r = reloj();
  const seg = crearSeguimiento({ ahora: r.ahora });
  seg.iniciarEnvio('iniciar', 'inicio');
  assert.equal(seg.pendiente(), true);
  assert.deepEqual(seg.linea('inicio'), { tipo: 'iniciar', texto: 'enviando…', tono: 'mut' });
  seg.enviado({ id: 5, tipo: 'iniciar', estado: 'pendiente' }, 'inicio');
  assert.equal(seg.pendiente(), true);
  seg.iniciarEnvio('detener', 'inicio');
  seg.error('inicio', 'falló la red');
  seg.actualizado({ id: 5, estado: 'ejecutado' });
  assert.equal(seg.pendiente(), false);
});

test('seguimiento_resultado_antes_que_insert', () => {     // Final review #4
  const r = reloj();
  const seg = crearSeguimiento({ ahora: r.ahora });
  seg.iniciarEnvio('iniciar', 'inicio');
  seg.actualizado({ id: 7, tipo: 'iniciar', estado: 'ejecutado' });   // Realtime gana a la respuesta HTTP
  seg.enviado({ id: 7, tipo: 'iniciar', estado: 'pendiente' }, 'inicio');
  assert.equal(seg.pendiente(), false);
  assert.equal(seg.linea('inicio').texto, 'ejecutado');
  r.avanzar(10_001);
  assert.notEqual(seg.linea('inicio')?.texto, 'el dispositivo no respondió');
});

test('seguimiento_error_y_sembrar', () => {
  const r = reloj();
  const seg = crearSeguimiento({ ahora: r.ahora });
  seg.error('inicio', 'new row violates row-level security');
  assert.deepEqual(seg.linea('inicio'), { tipo: null, texto: 'new row violates row-level security', tono: 'tom' });
  seg.sembrar([{ id: 9, tipo: 'detener', estado: 'pendiente' }, { id: 8, tipo: 'iniciar', estado: 'ejecutado' }]);
  assert.equal(seg.pendiente(), true);
});
