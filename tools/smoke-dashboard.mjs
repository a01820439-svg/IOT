// Prueba de humo del dashboard: inicia sesión, se suscribe a OVERDRIVE-SIM,
// envía sonar_buzzer y espera a que el simulador lo marque como ejecutado.
// Uso (con el simulador corriendo en otra terminal):
//   $env:OVERDRIVE_EMAIL="..."; $env:OVERDRIVE_PASSWORD="..."; node smoke-dashboard.mjs
import { createClient } from '@supabase/supabase-js';
import { crearOverdrive } from '../js/api/overdrive-api.js';

const { OVERDRIVE_EMAIL: email, OVERDRIVE_PASSWORD: password } = process.env;
if (!email || !password) { console.error('Define OVERDRIVE_EMAIL y OVERDRIVE_PASSWORD'); process.exit(1); }

const id = process.env.OVERDRIVE_ID || 'OVERDRIVE-SIM';
const api = crearOverdrive({ createClient });
await api.auth.signIn(email, password);
console.log('✔ sesión iniciada');

let enviado = null;
const resultado = new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('sin respuesta del dispositivo en 10 s')), 10_000);
  api.live.subscribe(id, {
    comando: (fila) => {
      if (enviado && fila.id === enviado.id && fila.estado !== 'pendiente') { clearTimeout(t); resolve(fila); }
    },
    onStatus: async (s) => {
      if (s !== 'SUBSCRIBED' || enviado) return;
      console.log('✔ suscrito en vivo');
      enviado = await api.commands.send(id, 'sonar_buzzer', { patron: 'corto' });
      console.log(`→ comando ${enviado.id} enviado`);
    },
  });
});

try {
  const fila = await resultado;
  console.log(`✔ comando ${fila.id} → ${fila.estado} (${fila.resultado ?? ''})`);
  console.log(`✔ estado: ${JSON.stringify(await api.data.getState(id))}`);
  process.exit(fila.estado === 'ejecutado' ? 0 : 1);
} catch (e) {
  console.error('✖', e.message);
  process.exit(1);
}
