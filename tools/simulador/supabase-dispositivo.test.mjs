import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { crearCanal, crearRest, crearCola, LATIDO_WS_MS, CATCHUP_MS } from './supabase-dispositivo.mjs';

const URL = 'https://demo.supabase.co';
const KEY = 'sb_publishable_x';
const flush = () => new Promise((r) => setImmediate(r));

class FakeWS {
  static ultimo = null;
  constructor(url) { this.url = url; this.enviados = []; this.readyState = 0; FakeWS.ultimo = this; }
  send(s) { this.enviados.push(JSON.parse(s)); }
  close() { this.readyState = 3; this.onclose?.({ code: 1000 }); }
  abrir() { this.readyState = 1; this.onopen?.(); }
  recibir(obj) { this.onmessage?.({ data: JSON.stringify(obj) }); }
}

function canalDePrueba(extra = {}) {
  const comandos = [];
  const configs = [];
  const pendientes = extra.pendientes ?? [];
  const rest = { pendientes: mock.fn(async () => pendientes) };
  const canal = crearCanal({
    url: URL, key: KEY, dispositivoId: 'OVERDRIVE-SIM', WebSocketImpl: FakeWS, rest,
    onComando: (c) => comandos.push(c), onConfig: (c) => configs.push(c),
  });
  return { canal, comandos, configs, rest };
}

test('join_payload', () => {
  const { canal } = canalDePrueba();
  canal.conectar();
  const ws = FakeWS.ultimo;
  assert.equal(ws.url, 'wss://demo.supabase.co/realtime/v1/websocket?apikey=sb_publishable_x&vsn=1.0.0');
  ws.abrir();
  const join = ws.enviados[0];
  assert.equal(join.event, 'phx_join');
  assert.equal(join.topic, 'realtime:overdrive-OVERDRIVE-SIM');
  assert.deepEqual(join.payload.config.postgres_changes, [
    { event: 'INSERT', schema: 'public', table: 'comando', filter: 'dispositivo_id=eq.OVERDRIVE-SIM' },
    { event: 'UPDATE', schema: 'public', table: 'configuracion', filter: 'dispositivo_id=eq.OVERDRIVE-SIM' },
  ]);
  canal.cerrar();
});

test('heartbeat', () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  try {
    const { canal } = canalDePrueba();
    canal.conectar();
    const ws = FakeWS.ultimo;
    ws.abrir();
    mock.timers.tick(LATIDO_WS_MS * 2);
    const latidos = ws.enviados.filter((m) => m.event === 'heartbeat');
    assert.equal(latidos.length, 2);
    assert.equal(latidos[0].topic, 'phoenix');
    canal.cerrar();
  } finally { mock.timers.reset(); }
});

test('entrega_comando', () => {
  const { canal, comandos, configs } = canalDePrueba();
  canal.conectar();
  const ws = FakeWS.ultimo;
  ws.abrir();
  const record = { id: 5, tipo: 'sonar_buzzer', parametros: { patron: 'corto' }, dispositivo_id: 'OVERDRIVE-SIM' };
  ws.recibir({ topic: 'realtime:overdrive-OVERDRIVE-SIM', event: 'postgres_changes', ref: null,
    payload: { data: { table: 'comando', type: 'INSERT', record } } });
  ws.recibir({ topic: 'realtime:overdrive-OVERDRIVE-SIM', event: 'postgres_changes', ref: null,
    payload: { data: { table: 'configuracion', type: 'UPDATE', record: { duracion_enfoque_min: 30 } } } });
  assert.deepEqual(comandos, [record]);
  assert.deepEqual(configs, [{ duracion_enfoque_min: 30 }]);
  canal.cerrar();
});

test('catchup_al_unir', async () => {
  const p = [{ id: 1, tipo: 'iniciar', parametros: {} }, { id: 2, tipo: 'detener', parametros: {} }];
  const { canal, comandos, rest } = canalDePrueba({ pendientes: p });
  canal.conectar();
  const ws = FakeWS.ultimo;
  ws.abrir();
  const ref = ws.enviados[0].ref;
  ws.recibir({ topic: 'realtime:overdrive-OVERDRIVE-SIM', event: 'phx_reply', ref, payload: { status: 'ok', response: {} } });
  await flush();
  assert.equal(canal.conectado(), true);
  assert.equal(rest.pendientes.mock.callCount(), 1);
  assert.deepEqual(rest.pendientes.mock.calls[0].arguments, ['OVERDRIVE-SIM']);
  assert.deepEqual(comandos, p);
  canal.cerrar();
});

test('catchup_desconectado', async () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  try {
    const { canal, rest } = canalDePrueba();
    canal.conectar();                       // nunca abre: desconectado
    mock.timers.tick(CATCHUP_MS * 3);
    await flush();
    assert.equal(rest.pendientes.mock.callCount(), 3);
    canal.cerrar();
  } finally { mock.timers.reset(); }
});

test('reconecta_tras_cierre', () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  try {
    const { canal } = canalDePrueba();
    canal.conectar();
    const primero = FakeWS.ultimo;
    primero.abrir();
    primero.onclose({ code: 1006 });
    assert.equal(canal.conectado(), false);
    mock.timers.tick(1000);
    assert.notEqual(FakeWS.ultimo, primero);
    canal.cerrar();
  } finally { mock.timers.reset(); }
});

function fetchFalso(respuestas) {
  const llamadas = [];
  const fn = async (url, init = {}) => {
    llamadas.push({ url, init });
    const r = respuestas.shift();
    if (r instanceof Error) throw r;
    return { ok: r.status < 300, status: r.status, text: async () => r.body ?? '' };
  };
  fn.llamadas = llamadas;
  return fn;
}

test('rest_rpc_y_headers', async () => {
  const f = fetchFalso([{ status: 200, body: '42' }]);
  const rest = crearRest({ url: URL, key: KEY, fetchImpl: f });
  assert.equal(await rest.rpc('iniciar_sesion', { p_dispositivo: 'X' }), 42);
  assert.equal(f.llamadas[0].url, 'https://demo.supabase.co/rest/v1/rpc/iniciar_sesion');
  assert.equal(f.llamadas[0].init.method, 'POST');
  assert.equal(f.llamadas[0].init.headers.apikey, KEY);
  assert.deepEqual(JSON.parse(f.llamadas[0].init.body), { p_dispositivo: 'X' });
});

test('cola_reintentos', async () => {
  const f = fetchFalso([new Error('sin red'), { status: 503 }, { status: 204 }, { status: 201 }]);
  const rest = crearRest({ url: URL, key: KEY, fetchImpl: f });
  const esperas = [];
  const cola = crearCola(rest, { reintentoMs: 2000, esperar: async (ms) => { esperas.push(ms); } });
  cola.encolar({ tipo: 'rpc', nombre: 'finalizar_sesion', args: { p_sesion: 1 } });
  cola.encolar({ tipo: 'insertar', tabla: 'lectura', fila: { a: 1 } });
  await cola.bombear();
  assert.deepEqual(f.llamadas.map((l) => l.url.split('/rest/v1/')[1]),
    ['rpc/finalizar_sesion', 'rpc/finalizar_sesion', 'rpc/finalizar_sesion', 'lectura']);
  assert.deepEqual(esperas, [2000, 2000]);
  assert.equal(cola.pendientes(), 0);
});

test('cola_descarta_4xx', async () => {
  const f = fetchFalso([{ status: 400, body: '{"message":"Comando 9 no existe o ya fue procesado"}' }, { status: 201 }]);
  const rest = crearRest({ url: URL, key: KEY, fetchImpl: f });
  const cola = crearCola(rest, { esperar: async () => {} });
  cola.encolar({ tipo: 'rpc', nombre: 'marcar_comando', args: { p_id: 9 } });
  cola.encolar({ tipo: 'insertar', tabla: 'lectura', fila: {} });
  await cola.bombear();
  assert.equal(f.llamadas.length, 2);
  assert.equal(cola.pendientes(), 0);
});

test('cola_entrega_resultado', async () => {
  const f = fetchFalso([{ status: 200, body: '77' }]);
  const cola = crearCola(crearRest({ url: URL, key: KEY, fetchImpl: f }), { esperar: async () => {} });
  let id = null;
  cola.encolar({ tipo: 'rpc', nombre: 'iniciar_sesion', args: {}, alResultado: (r) => { id = r; } });
  await cola.bombear();
  assert.equal(id, 77);
});

test('cola_args_perezosos', async () => {
  const f = fetchFalso([{ status: 200, body: '9' }, { status: 204 }, { status: 201 }]);
  const cola = crearCola(crearRest({ url: URL, key: KEY, fetchImpl: f }), { esperar: async () => {} });
  let sesion = null;
  cola.encolar({ tipo: 'rpc', nombre: 'iniciar_sesion', args: {}, alResultado: (r) => { sesion = r; } });
  cola.encolar({ tipo: 'rpc', nombre: 'finalizar_sesion', args: () => ({ p_sesion: sesion }) });
  cola.encolar({ tipo: 'insertar', tabla: 'lectura', fila: () => ({ sesion_id: sesion }) });
  await cola.bombear();
  assert.deepEqual(JSON.parse(f.llamadas[1].init.body), { p_sesion: 9 });
  assert.deepEqual(JSON.parse(f.llamadas[2].init.body), { sesion_id: 9 });
});

test('rest_pendientes_usa_rpc_con_caducidad', async () => {
  const f = fetchFalso([{ status: 200, body: '[{"id":3}]' }]);
  const rest = crearRest({ url: URL, key: KEY, fetchImpl: f });
  assert.deepEqual(await rest.pendientes('OVERDRIVE-SIM'), [{ id: 3 }]);
  assert.equal(f.llamadas[0].url, 'https://demo.supabase.co/rest/v1/rpc/comandos_pendientes');
  assert.deepEqual(JSON.parse(f.llamadas[0].init.body), { p_dispositivo: 'OVERDRIVE-SIM' });
});

test('on_unido', async () => {
  let unidos = 0;
  const rest = { pendientes: async () => [] };
  const canal = crearCanal({ url: URL, key: KEY, dispositivoId: 'X', WebSocketImpl: FakeWS, rest, onUnido: () => { unidos++; } });
  try {
    canal.conectar();
    const ws = FakeWS.ultimo;
    ws.abrir();
    ws.recibir({ topic: 'realtime:overdrive-X', event: 'phx_reply', ref: ws.enviados[0].ref, payload: { status: 'ok' } });
    assert.equal(unidos, 1);
  } finally { canal.cerrar(); }
});
