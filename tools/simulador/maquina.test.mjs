import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearMaquina, CONST } from './maquina.mjs';

const CFG = { duracion_enfoque_min: 1, duracion_descanso_min: 1, modo_silencioso: false };
const UMBRAL = 8;
const CEL = 4;      // cm: celular sobre la base
const NADA = -1;    // sin eco: celular fuera

// Envía muestras de distancia cada 250 ms en [t0, t1) y junta las acciones.
function correr(m, t0, t1, cm) {
  const acciones = [];
  for (let t = t0; t < t1; t += CONST.MUESTREO_PRESENCIA_MS) {
    acciones.push(...m.paso({ tipo: 'distancia', cm, umbral: UMBRAL, ahora: t }));
  }
  return acciones;
}
const de = (acciones, tipo) => acciones.filter((a) => a.tipo === tipo);
const cmd = (m, id, tipo, ahora, parametros = {}) => m.paso({ tipo: 'comando', comando: { id, tipo, parametros }, ahora });

// Máquina ya en enfoque en t=6000 con el celular puesto.
function enEnfoque(cfg = CFG) {
  const m = crearMaquina(cfg);
  correr(m, 0, 6000, CEL);
  assert.equal(m.snapshot().fase, 'enfoque');
  return m;
}

test('auto_inicio', () => {
  const m = crearMaquina(CFG);
  assert.equal(de(correr(m, 0, 5000, CEL), 'iniciar_sesion').length, 0);
  assert.equal(de(correr(m, 5000, 5500, CEL), 'iniciar_sesion').length, 1);
  const s = m.snapshot();
  assert.equal(s.fase, 'enfoque');
  assert.equal(s.segundosRestantes, 60);
});

test('auto_inicio_interrumpido', () => {
  const m = crearMaquina(CFG);
  const a = [...correr(m, 0, 4000, CEL), ...correr(m, 4000, 4500, NADA), ...correr(m, 4500, 8500, CEL)];
  assert.equal(de(a, 'iniciar_sesion').length, 0);
  assert.equal(m.snapshot().fase, 'inactivo');
});

test('debounce_presencia', () => {
  const m = enEnfoque();
  correr(m, 6000, 6250, NADA);              // una sola muestra sin eco
  correr(m, 6250, 7000, CEL);
  assert.equal(m.snapshot().levantamientos, 0);
  assert.equal(m.snapshot().fase, 'enfoque');
  correr(m, 7000, 7500, NADA);              // dos muestras seguidas
  assert.equal(m.snapshot().levantamientos, 1);
  assert.equal(m.snapshot().fase, 'alerta');
});

test('alerta_pausa_timer', () => {
  const m = enEnfoque();
  correr(m, 6000, 6500, NADA);
  const congelado = m.snapshot().segundosRestantes;
  correr(m, 6500, 66500, NADA);
  assert.equal(m.snapshot().segundosRestantes, congelado);
  correr(m, 66500, 67000, CEL);
  assert.equal(m.snapshot().fase, 'enfoque');
  correr(m, 67000, 77000, CEL);
  assert.ok(m.snapshot().segundosRestantes < congelado);
});

test('alerta_beep', () => {
  const m = enEnfoque();
  const a = correr(m, 6000, 15500, NADA);   // alerta desde 6250: beeps en 6250, 9250, 12250, 15250
  assert.equal(de(a, 'buzzer').filter((b) => b.patron === 'alerta').length, 4);
  const s = enEnfoque({ ...CFG, modo_silencioso: true });
  const b = correr(s, 6000, 15500, NADA);
  assert.equal(de(b, 'buzzer').length, 0);
  assert.ok(de(b, 'led').some((l) => l.modo === 'parpadeo_rapido'));
});

test('abandono', () => {
  const m = enEnfoque();
  const a = correr(m, 6000, 6000 + 250 + CONST.ABANDONO_MS + 250, NADA);
  const fin = de(a, 'finalizar_sesion');
  assert.equal(fin.length, 1);
  assert.equal(fin[0].estado, 'abandonada');
  assert.equal(fin[0].levantamientos, 1);
  assert.equal(m.snapshot().fase, 'inactivo');
});

test('completa_y_descanso', () => {
  const m = enEnfoque();
  const a = correr(m, 6000, 6000 + 61_000, CEL);
  const fin = de(a, 'finalizar_sesion');
  assert.equal(fin.length, 1);
  assert.deepEqual(fin[0], { tipo: 'finalizar_sesion', estado: 'completada', segundos: 60, levantamientos: 0 });
  assert.ok(de(a, 'buzzer').some((b) => b.patron === 'melodia'));
  assert.equal(m.snapshot().fase, 'descanso');
});

test('descanso_luego_auto_inicio', () => {
  const m = enEnfoque();
  correr(m, 6000, 67_000, CEL);             // termina enfoque
  correr(m, 67_000, 128_000, CEL);          // termina descanso (60 s)
  assert.equal(m.snapshot().fase, 'inactivo');
  const a = correr(m, 128_000, 134_000, CEL);
  assert.equal(de(a, 'iniciar_sesion').length, 1);
  assert.equal(m.snapshot().fase, 'enfoque');
});

test('comando_detener', () => {
  const m = enEnfoque();
  const a = cmd(m, 1, 'detener', 7000);
  assert.equal(de(a, 'finalizar_sesion')[0].estado, 'abandonada');
  assert.deepEqual(de(a, 'marcar_comando')[0], { tipo: 'marcar_comando', id: 1, estado: 'ejecutado', resultado: 'sesión detenida' });
  assert.equal(m.snapshot().fase, 'inactivo');
  const b = cmd(m, 2, 'detener', 8000);
  assert.equal(de(b, 'marcar_comando')[0].estado, 'rechazado');
});

test('comando_iniciar', () => {
  const m = crearMaquina(CFG);
  const a = cmd(m, 1, 'iniciar', 0);
  assert.equal(de(a, 'iniciar_sesion').length, 1);
  assert.equal(de(a, 'marcar_comando')[0].estado, 'ejecutado');
  const r = cmd(m, 2, 'iniciar', 100);
  assert.equal(de(r, 'marcar_comando')[0].estado, 'rechazado');
  assert.match(de(r, 'marcar_comando')[0].resultado, /ya hay sesión/);

  const d = enEnfoque();
  correr(d, 6000, 67_000, CEL);
  assert.equal(d.snapshot().fase, 'descanso');
  const b = cmd(d, 3, 'iniciar', 70_000);
  assert.equal(de(b, 'iniciar_sesion').length, 1);
  assert.equal(d.snapshot().fase, 'enfoque');
});

test('dedupe_comandos', () => {
  const m = crearMaquina(CFG);
  assert.ok(cmd(m, 7, 'sonar_buzzer', 0, { patron: 'corto' }).length > 0);
  assert.deepEqual(cmd(m, 7, 'sonar_buzzer', 10, { patron: 'corto' }), []);
});

test('config_siguiente_fase', () => {
  const m = enEnfoque();
  m.paso({ tipo: 'config', config: { ...CFG, duracion_enfoque_min: 2 } });
  correr(m, 6000, 16_000, CEL);
  assert.ok(m.snapshot().segundosRestantes <= 50);    // sigue en la pista de 60 s
  const fin = de(correr(m, 16_000, 67_000, CEL), 'finalizar_sesion');   // termina enfoque
  assert.equal(fin[0].segundos, 60);                  // lo realmente enfocado, no la nueva duración
  correr(m, 67_000, 128_000, CEL);                    // termina descanso
  correr(m, 128_000, 134_000, CEL);                   // auto-inicio
  assert.equal(m.snapshot().fase, 'enfoque');
  assert.ok(m.snapshot().segundosRestantes > 100);    // nueva duración: 120 s
});

test('comandos_actuadores', () => {
  const m = crearMaquina(CFG);
  const b = cmd(m, 1, 'sonar_buzzer', 0, { patron: 'largo' });
  assert.deepEqual(de(b, 'buzzer'), [{ tipo: 'buzzer', patron: 'largo' }]);
  assert.equal(de(b, 'evento')[0].actuador, 'buzzer');
  assert.equal(de(b, 'marcar_comando')[0].estado, 'ejecutado');

  const l = cmd(m, 2, 'mensaje_lcd', 1000, { texto: 'Hola equipo', segundos: 3 });
  assert.equal(de(l, 'lcd').at(-1).l2, 'Hola equipo');
  assert.equal(de(l, 'evento')[0].actuador, 'lcd');
  assert.equal(de(l, 'marcar_comando')[0].estado, 'ejecutado');
  const durante = m.paso({ tipo: 'tick', ahora: 2500 });
  assert.ok(de(durante, 'lcd').every((x) => x.l2 === 'Hola equipo'));
  const despues = m.paso({ tipo: 'tick', ahora: 4500 });
  assert.notEqual(de(despues, 'lcd').at(-1).l2, 'Hola equipo');

  const d = cmd(m, 3, 'led', 5000, { modo: 'parpadeo', segundos: 2 });
  assert.deepEqual(de(d, 'led'), [{ tipo: 'led', modo: 'parpadeo' }]);
  assert.equal(de(d, 'evento')[0].actuador, 'led');
  assert.equal(de(d, 'marcar_comando')[0].estado, 'ejecutado');
  assert.deepEqual(de(m.paso({ tipo: 'tick', ahora: 7500 }), 'led'), [{ tipo: 'led', modo: 'off' }]);

  const c = cmd(m, 4, 'recargar_config', 8000);
  assert.equal(de(c, 'recargar_config').length, 1);
  assert.equal(de(c, 'marcar_comando')[0].estado, 'ejecutado');

  const malo = cmd(m, 5, 'mensaje_lcd', 9000, {});
  assert.equal(de(malo, 'marcar_comando')[0].estado, 'rechazado');
});

test('reportes', () => {
  const m = crearMaquina(CFG);
  const inicio = correr(m, 0, 6000, CEL);
  assert.ok(de(inicio, 'reportar_estado').length >= 1);
  assert.ok(de(m.paso({ tipo: 'sesion_iniciada', sesionId: 42 }), 'reportar_estado').length === 1);
  assert.equal(m.snapshot().sesionId, 42);
  const lev = correr(m, 6000, 6500, NADA);
  assert.equal(de(lev, 'reportar_estado').length, 1);
  const vuelta = correr(m, 6500, 7000, CEL);
  assert.equal(de(vuelta, 'reportar_estado').length, 1);
});

test('led_color', () => {
  const m = crearMaquina(CFG);
  const a = cmd(m, 1, 'led', 0, { modo: 'on', color: '#00aaff', segundos: 3 });
  assert.deepEqual(de(a, 'led'), [{ tipo: 'led', modo: 'on', color: '#00aaff' }]);
  assert.equal(de(a, 'evento')[0].valor, 'on #00aaff');
  const malo = cmd(m, 2, 'led', 10, { modo: 'on', color: 'azul' });
  assert.equal(de(malo, 'marcar_comando')[0].estado, 'rechazado');
});

test('reloj_no_retrocede', () => {
  const m = enEnfoque();
  m.paso({ tipo: 'distancia', cm: CEL, umbral: UMBRAL, ahora: 6001 });
  const a = m.paso({ tipo: 'tick', ahora: 6000 });          // evento con reloj más viejo
  assert.equal(de(a, 'finalizar_sesion').length, 0);
  correr(m, 6250, 16_250, CEL);
  const s = m.snapshot().segundosRestantes;
  assert.ok(s >= 49 && s <= 51, `restante ${s}`);           // ~10 s descontados, no doble conteo
});

test('detener_no_reinicia', () => {
  const m = enEnfoque();
  correr(m, 6000, 6500, NADA);                              // levanta
  correr(m, 6500, 7000, CEL);                               // regresa (presenteDesde = 6750)
  correr(m, 7000, 20_000, CEL);
  cmd(m, 1, 'detener', 20_000);
  const a = correr(m, 20_000, 30_000, CEL);                 // celular sigue en la base
  assert.equal(de(a, 'iniciar_sesion').length, 0);
  assert.equal(m.snapshot().fase, 'inactivo');
  const b = crearMaquina(CFG);
  cmd(b, 2, 'iniciar', 0);                                  // inicio remoto sin celular
  correr(b, 0, 10_000, CEL);                                // pone el celular
  cmd(b, 3, 'detener', 10_000);
  assert.equal(de(correr(b, 10_000, 20_000, CEL), 'iniciar_sesion').length, 0);
});
