import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vistaTimer } from '../../js/model/timer.js';
import { lineaConexion } from '../../js/model/conexion.js';
import { RANGOS, diffConfig, validarConfig, meterVista } from '../../js/model/config.js';
import { formatReloj } from '../../js/utils.js';

const T = Date.parse('2026-12-01T17:00:00Z');
const cfg = { duracion_enfoque_min: 25, duracion_descanso_min: 5, umbral_distancia_cm: 8, luz_minima_pct: 40, temp_maxima_c: 28 };
const est = (fase, s, extra = {}) => ({ fase, segundos_restantes: s, sesion_id: 32, levantamientos: 1, actualizado_en: new Date(T).toISOString(), ...extra });

test('reloj_formato', () => { assert.equal(formatReloj(1062), '17:42'); assert.equal(formatReloj(3000), '50:00'); assert.equal(formatReloj(0), '00:00'); });

test('timer_enfoque', () => {
  const v = vistaTimer({ estado: est('enfoque', 1062), config: cfg, ahora: T });
  assert.equal(v.reloj, '17:42'); assert.equal(v.titulo, 'Enfocando'); assert.equal(v.kicker, 'Sesión 32');
  assert.equal(v.sub, 'de 25:00'); assert.equal(v.fin.toISOString(), new Date(T + 1062_000).toISOString());
  assert.ok(Math.abs(v.progreso - 1062 / 1500) < 1e-9); assert.equal(v.arco, 'tom');
  assert.deepEqual(v.leds, { encendidos: 3, modo: 'ambar' });           // ceil(8 * 438/1500) = 3
  assert.deepEqual(v.botones.map(b => [b.etiqueta, b.comando, b.primario, b.habilitado]), [['Detener sesión', 'detener', true, true]]);
  assert.equal(v.alerta, false);
});

test('timer_alerta_congelado', () => {
  const v = vistaTimer({ estado: est('alerta', 1062), config: cfg, ahora: T + 30_000 });
  assert.equal(v.reloj, '17:42'); assert.equal(v.sub, 'en pausa'); assert.equal(v.titulo, '¡Regresa el celular!');
  assert.deepEqual(v.leds, { encendidos: 8, modo: 'rojo' }); assert.equal(v.alerta, true);
  assert.equal(v.botones[0].comando, 'detener');
});

test('timer_descanso', () => {
  const v = vistaTimer({ estado: est('descanso', 190), config: cfg, ahora: T });
  assert.equal(v.titulo, 'Descansa'); assert.equal(v.sub, 'de 05:00 · descanso'); assert.equal(v.arco, 'ink');
  assert.deepEqual(v.leds, { encendidos: 8, modo: 'verde' });
  assert.deepEqual(v.botones.map(b => [b.etiqueta, b.comando, b.primario]), [['Saltar descanso', 'iniciar', true], ['Detener', 'detener', false]]);
});

test('timer_inactivo_usa_config', () => {
  const v = vistaTimer({ estado: est('inactivo', 0), config: { ...cfg, duracion_enfoque_min: 50 }, ahora: T });
  assert.equal(v.reloj, '50:00'); assert.equal(v.titulo, 'Listo para enfocarte'); assert.equal(v.progreso, 0);
  assert.deepEqual(v.botones.map(b => [b.etiqueta, b.comando]), [['Iniciar sesión', 'iniciar']]);
});

test('timer_desconectado_sin_filas', () => {           // Review Focus 2
  const v = vistaTimer({ estado: null, config: null, ahora: T });
  assert.equal(v.fase, 'desconectado'); assert.equal(v.reloj, '--:--'); assert.equal(v.titulo, 'Dispositivo sin conexión');
  assert.ok(v.botones.length === 2 && v.botones.every(b => !b.habilitado)); assert.equal(v.alerta, false);
  const viejo = vistaTimer({ estado: est('alerta', 900), config: cfg, ahora: T + 91_000 });
  assert.equal(viejo.fase, 'desconectado'); assert.equal(viejo.alerta, false);
});

test('timer_duracion_cambiada_a_media_sesion', () => {  // Final review #1
  const corta = { ...cfg, duracion_enfoque_min: 15, duracion_descanso_min: 1 };
  const v = vistaTimer({ estado: est('enfoque', 1400), config: corta, ahora: T, planeadaMin: 25 });
  assert.equal(v.sub, 'de 25:00');
  assert.ok(Math.abs(v.progreso - 1400 / 1500) < 1e-9);
  assert.deepEqual(v.leds, { encendidos: 1, modo: 'ambar' });
  const sinSesion = vistaTimer({ estado: est('enfoque', 1400), config: corta, ahora: T });
  assert.ok(sinSesion.progreso <= 1 && sinSesion.leds.encendidos >= 0);
  const descanso = vistaTimer({ estado: est('descanso', 290), config: corta, ahora: T });
  assert.ok(descanso.progreso <= 1);
});

test('timer_pendiente_deshabilita', () => {
  const v = vistaTimer({ estado: est('enfoque', 600), config: cfg, ahora: T, pendiente: true });
  assert.ok(v.botones.every(b => !b.habilitado));
});

test('linea_conexion', () => {
  assert.deepEqual(lineaConexion('SUBSCRIBED', false), { texto: 'en vivo', tono: 'normal' });
  assert.deepEqual(lineaConexion('SUBSCRIBED', true), { texto: 'dispositivo sin conexión', tono: 'tom' });
  assert.deepEqual(lineaConexion('CHANNEL_ERROR', false), { texto: 'reconectando…', tono: 'mut' });
  assert.deepEqual(lineaConexion(null, true), { texto: 'reconectando…', tono: 'mut' });
});

test('config_diff_y_validacion', () => {                // Review Focus 5
  const orig = { ...cfg, intervalo_lectura_s: 30, modo_silencioso: false };
  assert.deepEqual(diffConfig(orig, { ...orig, duracion_enfoque_min: '50', modo_silencioso: true }), { duracion_enfoque_min: 50, modo_silencioso: true });
  assert.deepEqual(diffConfig(orig, { ...orig }), {});
  assert.deepEqual(validarConfig({ duracion_enfoque_min: 121 }), { duracion_enfoque_min: 'Entre 1 y 120' });
  assert.deepEqual(validarConfig({ temp_maxima_c: NaN }), { temp_maxima_c: 'Requerido' });
  assert.deepEqual(validarConfig({ luz_minima_pct: 0 }), {});
  assert.deepEqual(RANGOS.intervalo_lectura_s, [5, 600]);
});

test('meter_nulos_y_fuera', () => {                     // Review Focus 1
  assert.equal(meterVista('temperatura', { temperatura_c: null }, cfg).valor, '—');
  assert.equal(meterVista('temperatura', null, cfg).valor, '—');
  const t = meterVista('temperatura', { temperatura_c: 28.6 }, cfg);
  assert.equal(t.valor, '28.6 °C'); assert.equal(t.fuera, true); assert.equal(t.nota, 'máximo 28 °C');
  assert.equal(meterVista('luz', { luz_pct: 33 }, cfg).fuera, true);
  assert.equal(meterVista('humedad', { humedad_pct: 70 }, cfg).fuera, true);
  const c = meterVista('celular', { distancia_cm: 5, celular_presente: true }, cfg);
  assert.equal(c.valor, 'en base · 5.0 cm'); assert.equal(c.fuera, false);
  assert.equal(meterVista('celular', { distancia_cm: 11.2, celular_presente: false }, cfg).valor, 'fuera · 11.2 cm');
});
