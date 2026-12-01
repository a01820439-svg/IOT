// Modelo puro del temporizador: convierte la fila de estado_dispositivo + configuracion
// en todo lo que la vista necesita pintar. Sin DOM.
import { tiempoRestante } from '../api/overdrive-api.js';
import { formatReloj, formatHora } from '../utils.js';

const ENFOQUE_DEFAULT = 25;
const DESCANSO_DEFAULT = 5;
const LEDS = 8;

const COPIA = {
  enfoque: { titulo: 'Enfocando' },
  alerta: { titulo: '¡Regresa el celular!', sub: 'en pausa', texto: 'El temporizador se detuvo. La base está parpadeando en rojo.' },
  descanso: { titulo: 'Descansa', texto: 'Buen bloque. Levántate y estírate; el siguiente empieza solo.' },
  inactivo: { titulo: 'Listo para enfocarte', sub: 'listo', texto: 'Pon el celular en la base o inicia desde aquí.' },
  desconectado: {
    titulo: 'Dispositivo sin conexión',
    sub: 'sin datos',
    texto: 'Revisa que la base esté encendida y con Wi-Fi. Los comandos se entregarán al reconectar.',
  },
};

const boton = (etiqueta, comando, primario, habilitado) => ({ etiqueta, comando, primario, habilitado });

// planeadaMin: duración planeada de la sesión en curso (sesion.duracion_planeada_min). Un cambio de
// configuración solo aplica desde la siguiente fase, así que el bloque actual se mide contra lo planeado.
export function vistaTimer({ estado, config, ahora = Date.now(), pendiente = false, planeadaMin = null }) {
  const t = tiempoRestante(estado, ahora);
  const enfoqueMin = Number(config?.duracion_enfoque_min) || ENFOQUE_DEFAULT;
  const descansoMin = Number(config?.duracion_descanso_min) || DESCANSO_DEFAULT;
  const enCurso = t.fase === 'enfoque' || t.fase === 'alerta';
  const minutosBloque = enCurso && Number(planeadaMin) > 0 ? Number(planeadaMin) : enfoqueMin;
  const totalEnfoque = minutosBloque * 60;
  const totalDescanso = descansoMin * 60;
  // Nunca menos de lo que falta: evita anillos > 100 % y LEDs negativos si la fase empezó con otra duración.
  const total = (base) => Math.max(base, t.segundos);
  const ok = !pendiente;
  const kicker = estado?.sesion_id != null ? `Sesión ${estado.sesion_id}` : 'Sin sesión activa';

  if (t.desconectado) {
    return {
      fase: 'desconectado', reloj: '--:--', kicker: 'Sin reporte reciente', ...COPIA.desconectado,
      fin: null, progreso: 0, arco: 'tom', leds: { encendidos: 0, modo: 'apagado' },
      botones: [boton('Iniciar', 'iniciar', true, false), boton('Detener', 'detener', false, false)],
      alerta: false,
    };
  }

  const base = { fase: t.fase, kicker, reloj: formatReloj(t.segundos), fin: null, arco: 'tom', alerta: false };
  const finDesde = () => new Date(Date.parse(estado.actualizado_en) + (Number(estado.segundos_restantes) || 0) * 1000);

  switch (t.fase) {
    case 'enfoque': {
      const fin = finDesde();
      const tot = total(totalEnfoque);
      return {
        ...base, ...COPIA.enfoque,
        sub: `de ${formatReloj(tot)}`,
        texto: `El celular está en la base. Termina a las ${formatHora(fin)}.`,
        fin,
        progreso: Math.min(1, t.segundos / tot),
        leds: { encendidos: Math.max(0, Math.min(LEDS, Math.ceil(LEDS * (tot - t.segundos) / tot))), modo: 'ambar' },
        botones: [boton('Detener sesión', 'detener', true, ok)],
      };
    }
    case 'alerta':
      return {
        ...base, ...COPIA.alerta,
        progreso: Math.min(1, t.segundos / total(totalEnfoque)),
        leds: { encendidos: LEDS, modo: 'rojo' },
        botones: [boton('Detener sesión', 'detener', true, ok)],
        alerta: true,
      };
    case 'descanso':
      return {
        ...base, ...COPIA.descanso,
        sub: `de ${formatReloj(total(totalDescanso))} · descanso`,
        fin: finDesde(),
        progreso: Math.min(1, t.segundos / total(totalDescanso)),
        arco: 'ink',
        leds: { encendidos: LEDS, modo: 'verde' },
        botones: [boton('Saltar descanso', 'iniciar', true, ok), boton('Detener', 'detener', false, ok)],
      };
    default:
      return {
        ...base, ...COPIA.inactivo,
        fase: 'inactivo',
        reloj: formatReloj(totalEnfoque),
        progreso: 0,
        leds: { encendidos: 0, modo: 'apagado' },
        botones: [boton('Iniciar sesión', 'iniciar', true, ok)],
      };
  }
}
