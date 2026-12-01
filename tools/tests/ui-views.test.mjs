import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearStore } from '../../js/store.js';
import { crearSeguimiento } from '../../js/commands.js';
import * as actividad from '../../js/views/actividad.js';
import * as sesiones from '../../js/views/sesiones.js';
import * as insights from '../../js/views/insights.js';
import * as dispositivo from '../../js/views/dispositivo.js';

test('lcd_contador', () => {                           // Review Focus 5
  assert.deepEqual(dispositivo.contadorLcd('A ESTUDIAR!'), { texto: '11/16', puedeEnviar: true });
  assert.equal(dispositivo.contadorLcd('X'.repeat(16)).puedeEnviar, true);
  assert.deepEqual(dispositivo.contadorLcd('X'.repeat(17)), { texto: '17/16', puedeEnviar: false });
  assert.equal(dispositivo.contadorLcd('').puedeEnviar, false);
});

test('dispositivo_campos', () => {
  const s = crearStore();
  s.config = { duracion_enfoque_min: 25, duracion_descanso_min: 5, umbral_distancia_cm: 8, luz_minima_pct: 40, temp_maxima_c: 28, intervalo_lectura_s: 30, modo_silencioso: false };
  const r = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
  dispositivo.render(r, s, { id: 'OVERDRIVE-SIM', seguimiento: crearSeguimiento(), api: { data: {}, auth: {} }, filtro: { sessionId: null } });
  assert.match(r.innerHTML, /min="1" max="120"/);
  assert.match(r.innerHTML, /segundos · 5–600/);
  assert.match(r.innerHTML, /Sin cambios pendientes/);
});

const raiz = () => ({ innerHTML: '', querySelector: () => null, querySelectorAll: () => [], addEventListener() {} });
const ctx = (extra = {}) => ({
  api: { data: {} }, id: 'OVERDRIVE-SIM', seguimiento: crearSeguimiento(), ahora: () => Date.now(),
  ir() {}, enviar: async () => {}, recargar: async () => {}, guardarConfig: async () => {}, filtro: { sessionId: null }, ...extra,
});

test('actividad_escapa_html', () => {                  // Review Focus 4
  const s = crearStore();
  const ahora = new Date().toISOString();
  s.comandos = [{ id: 1, tipo: 'mensaje_lcd', estado: 'rechazado', resultado: '<img src=x onerror=alert(1)>', creado_en: ahora }];
  s.eventos = [{ id: 2, actuador: 'lcd', accion: 'mensaje', valor: '<b>x</b>', registrado_en: ahora }];
  const r = raiz();
  actividad.render(r, s, ctx());
  assert.match(r.innerHTML, /&lt;img/);
  assert.match(r.innerHTML, /&lt;b&gt;/);
  assert.doesNotMatch(r.innerHTML, /<img/);
  assert.doesNotMatch(r.innerHTML, /<b>x/);
});

test('actividad_filtro_fallido_muestra_error', () => {
  const s = crearStore();
  s.errores.filtradas = 'JWT expired';
  const r = raiz();
  actividad.render(r, s, ctx({ filtro: { sessionId: 30 } }));
  assert.doesNotMatch(r.innerHTML, /Cargando la sesión/);
  assert.match(r.innerHTML, /JWT expired/);
  assert.match(r.innerHTML, /Sesión 30 ✕/);
});

test('sesiones_vacio', () => {
  const r = raiz();
  sesiones.render(r, crearStore(), ctx());
  assert.match(r.innerHTML, /Todavía no hay sesiones/);
});

test('insights_numerados', () => {
  const s = crearStore();
  s.config = { umbral_distancia_cm: 8, luz_minima_pct: 40, temp_maxima_c: 28 };
  s.sesiones = [{ id: 30, estado: 'abandonada', levantamientos: 2 }];
  s.lecturas = [
    { id: 1, sesion_id: 30, luz_pct: 33, temperatura_c: 24, distancia_cm: 8.5, celular_presente: true },
  ];
  const r = raiz();
  insights.render(r, s, ctx());
  assert.match(r.innerHTML, />01</);
  assert.match(r.innerHTML, />02</);
});
