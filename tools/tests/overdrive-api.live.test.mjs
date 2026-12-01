// Pruebas contra el proyecto real, sin login (rol anon). Corre con OVERDRIVE_LIVE=1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { crearOverdrive } from '../../js/api/overdrive-api.js';

const live = process.env.OVERDRIVE_LIVE === '1';

test('anon_lee_config_pero_no_datos', { skip: !live }, async () => {
  const api = crearOverdrive({ createClient });
  const cfg = await api.data.getConfig('OVERDRIVE-SIM');
  assert.equal(cfg.dispositivo_id, 'OVERDRIVE-SIM');
  assert.deepEqual(await api.data.listSessions('OVERDRIVE-SIM'), []);
});

test('anon_no_envia_comandos', { skip: !live }, async () => {
  const api = crearOverdrive({ createClient });
  await assert.rejects(api.commands.send('OVERDRIVE-SIM', 'sonar_buzzer', {}), /row-level security/);
});
