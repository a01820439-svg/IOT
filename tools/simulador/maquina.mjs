// OVERDRIVE — máquina de estados de la sesión (referencia).
// Pura: no hace I/O. Recibe eventos con el reloj (`ahora`, ms) y devuelve
// acciones que la capa de transporte ejecuta. El firmware (maquina.h) es un
// port línea por línea de este archivo: mismos estados, constantes y acciones.

export const CONST = Object.freeze({
  AUTO_INICIO_MS: 5000,
  MUESTREO_PRESENCIA_MS: 250,
  MUESTRAS_DEBOUNCE: 2,
  BEEP_ALERTA_MS: 3000,
  ABANDONO_MS: 120000,
});

const MAX_IDS_VISTOS = 50;
const LED_POR_FASE = { inactivo: 'off', enfoque: 'on', alerta: 'parpadeo_rapido', descanso: 'lento' };
const PATRONES = new Set(['corto', 'largo', 'melodia']);
const MODOS_LED = new Set(['on', 'off', 'parpadeo']);

const mmss = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const lcd16 = (s) => String(s).slice(0, 16);

export function crearMaquina(configInicial) {
  let cfg = { ...configInicial };
  let fase = 'inactivo';
  let sesionId = null;
  let reloj = null;               // último `ahora` visto
  let restanteMs = 0;             // cuenta regresiva de la fase actual
  let enfocadoMs = 0;             // tiempo con el celular puesto durante el enfoque
  let ausenteMs = 0;              // tiempo en alerta
  let proximoBeep = 0;
  let levantamientos = 0;

  let presente = false;           // presencia con debounce
  let opuestas = 0;               // muestras seguidas que contradicen `presente`
  let presenteDesde = null;       // para el auto-inicio

  let lcdOverride = null;         // { texto, hasta }
  let ledOverride = null;         // { modo, hasta }
  let ultimoSegundoLcd = null;
  let lcdSucio = true;
  const idsVistos = [];

  let acc = [];
  const emitir = (a) => acc.push(a);
  const evento = (actuador, accion, valor) => emitir({ tipo: 'evento', actuador, accion, valor });

  function cambiarFase(nueva) {
    fase = nueva;
    lcdSucio = true;
    if (!ledOverride) emitir({ tipo: 'led', modo: LED_POR_FASE[fase] });
    emitir({ tipo: 'reportar_estado' });
  }

  function iniciar(ahora) {
    presenteDesde = null;   // el auto-inicio se rearma solo cuando el celular vuelve a ponerse
    sesionId = null;
    restanteMs = cfg.duracion_enfoque_min * 60_000;
    enfocadoMs = 0;
    levantamientos = 0;
    emitir({ tipo: 'iniciar_sesion' });
    evento('lcd', 'inicio', `ENFOQUE ${mmss(restanteMs)}`);
    evento('led', 'enfoque', 'on');
    cambiarFase('enfoque');
    // Iniciada desde el dashboard sin celular en la base: arranca en alerta (sin contar levantamiento).
    if (!presente) entrarAlerta(ahora, false);
  }

  function finalizar(estado) {
    emitir({
      tipo: 'finalizar_sesion', estado,
      segundos: Math.floor(enfocadoMs / 1000), levantamientos,
    });
  }

  function entrarAlerta(ahora, contarLevantamiento = true) {
    if (contarLevantamiento) levantamientos += 1;
    ausenteMs = 0;
    cambiarFase('alerta');
    proximoBeep = ahora;
    beepSiToca(ahora);
    if (contarLevantamiento) evento('buzzer', 'alerta_celular', 'celular fuera de la base');
  }

  function beepSiToca(ahora) {
    if (fase !== 'alerta' || ahora < proximoBeep) return;
    if (!cfg.modo_silencioso) emitir({ tipo: 'buzzer', patron: 'alerta' });
    proximoBeep = ahora + CONST.BEEP_ALERTA_MS;
  }

  function abandonar() {
    finalizar('abandonada');
    evento('lcd', 'fin', 'sesión abandonada');
    sesionId = null;
    presenteDesde = null;   // detener/abandono no debe auto-reiniciar con el celular puesto
    cambiarFase('inactivo');
  }

  function completar() {
    finalizar('completada');
    emitir({ tipo: 'buzzer', patron: 'melodia' });
    evento('buzzer', 'fin', 'enfoque completado');
    sesionId = null;
    restanteMs = cfg.duracion_descanso_min * 60_000;
    cambiarFase('descanso');
    evento('led', 'descanso', 'lento');
  }

  function terminarDescanso(ahora) {
    emitir({ tipo: 'buzzer', patron: 'corto' });
    evento('buzzer', 'fin_descanso', 'descanso terminado');
    restanteMs = 0;
    cambiarFase('inactivo');
    presenteDesde = presente ? ahora : null;
  }

  // Avanza los contadores de la fase con el tiempo transcurrido.
  function avanzar(ahora) {
    if (reloj === null) { reloj = ahora; return; }
    if (ahora <= reloj) return;   // un evento con reloj más viejo no retrocede el reloj
    const dt = ahora - reloj;
    reloj = ahora;
    if (fase === 'enfoque') {
      const usado = Math.min(dt, restanteMs);
      restanteMs -= usado;
      enfocadoMs += usado;
      if (restanteMs <= 0) completar();
    } else if (fase === 'alerta') {
      ausenteMs += dt;
      if (ausenteMs >= CONST.ABANDONO_MS) abandonar();
      else beepSiToca(ahora);
    } else if (fase === 'descanso') {
      restanteMs -= dt;
      if (restanteMs <= 0) terminarDescanso(ahora);
    }
  }

  function muestra(cm, umbral, ahora) {
    const ahoraPresente = cm > 0 && cm <= umbral;
    if (ahoraPresente === presente) { opuestas = 0; return; }
    opuestas += 1;
    if (opuestas < CONST.MUESTRAS_DEBOUNCE) return;
    opuestas = 0;
    presente = ahoraPresente;
    presenteDesde = presente ? ahora : null;
    lcdSucio = true;
    if (fase === 'enfoque' && !presente) entrarAlerta(ahora);
    else if (fase === 'alerta' && presente) {
      cambiarFase('enfoque');
      evento('led', 'enfoque', 'celular de vuelta');
    }
  }

  function revisarAutoInicio(ahora) {
    if (fase === 'inactivo' && presente && presenteDesde !== null && ahora - presenteDesde >= CONST.AUTO_INICIO_MS) {
      presenteDesde = null;
      iniciar(ahora);
    }
  }

  function revisarOverrides(ahora) {
    if (lcdOverride && ahora >= lcdOverride.hasta) { lcdOverride = null; lcdSucio = true; }
    if (ledOverride && ahora >= ledOverride.hasta) {
      ledOverride = null;
      emitir({ tipo: 'led', modo: LED_POR_FASE[fase] });
    }
  }

  function lineasLcd() {
    const lev = `Lev:${levantamientos}`;
    let l1, l2;
    if (fase === 'enfoque') { l1 = `ENFOQUE    ${mmss(restanteMs)}`; l2 = `${lev}  Cel:SI`; }
    else if (fase === 'alerta') { l1 = `ALERTA     ${mmss(restanteMs)}`; l2 = `${lev}  Cel:NO`; }
    else if (fase === 'descanso') { l1 = `DESCANSO   ${mmss(restanteMs)}`; l2 = 'Toma un respiro'; }
    else { l1 = 'OVERDRIVE'; l2 = presente ? 'Iniciando...' : 'Pon tu celular'; }
    if (lcdOverride) l2 = lcdOverride.texto;
    return { l1: lcd16(l1), l2: lcd16(l2) };
  }

  function refrescarLcd(ahora) {
    const seg = Math.floor(ahora / 1000);
    if (!lcdSucio && seg === ultimoSegundoLcd) return;
    lcdSucio = false;
    ultimoSegundoLcd = seg;
    emitir({ tipo: 'lcd', ...lineasLcd() });
  }

  function marcar(id, estado, resultado) {
    emitir({ tipo: 'marcar_comando', id, estado, resultado });
    emitir({ tipo: 'reportar_estado' });
  }

  function ejecutarComando({ id, tipo, parametros = {} }, ahora) {
    if (idsVistos.includes(id)) return false;
    idsVistos.push(id);
    if (idsVistos.length > MAX_IDS_VISTOS) idsVistos.shift();

    switch (tipo) {
      case 'iniciar':
        if (fase === 'enfoque' || fase === 'alerta') return marcar(id, 'rechazado', 'ya hay sesión en curso');
        iniciar(ahora);
        return marcar(id, 'ejecutado', 'sesión iniciada');
      case 'detener':
        if (fase === 'inactivo') return marcar(id, 'rechazado', 'no hay sesión en curso');
        if (fase === 'descanso') {
          restanteMs = 0;
          cambiarFase('inactivo');
          presenteDesde = null;
        } else {
          abandonar();
        }
        return marcar(id, 'ejecutado', 'sesión detenida');
      case 'sonar_buzzer': {
        const patron = PATRONES.has(parametros.patron) ? parametros.patron : 'corto';
        emitir({ tipo: 'buzzer', patron });
        evento('buzzer', 'comando', patron);
        return marcar(id, 'ejecutado', `buzzer ${patron}`);
      }
      case 'mensaje_lcd': {
        const texto = typeof parametros.texto === 'string' ? parametros.texto.trim() : '';
        if (!texto) return marcar(id, 'rechazado', 'falta texto');
        const segundos = Number(parametros.segundos) > 0 ? Number(parametros.segundos) : 5;
        lcdOverride = { texto: lcd16(texto), hasta: ahora + segundos * 1000 };
        lcdSucio = true;
        refrescarLcd(ahora);
        evento('lcd', 'mensaje', lcd16(texto));
        return marcar(id, 'ejecutado', 'mensaje mostrado');
      }
      case 'led': {
        if (!MODOS_LED.has(parametros.modo)) return marcar(id, 'rechazado', 'modo de LED inválido');
        const color = parametros.color;
        if (color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(color)) return marcar(id, 'rechazado', 'color inválido (usa #rrggbb)');
        const segundos = Number(parametros.segundos) > 0 ? Number(parametros.segundos) : 5;
        ledOverride = { modo: parametros.modo, hasta: ahora + segundos * 1000 };
        emitir(color ? { tipo: 'led', modo: parametros.modo, color } : { tipo: 'led', modo: parametros.modo });
        const desc = color ? `${parametros.modo} ${color}` : parametros.modo;
        evento('led', 'comando', desc);
        return marcar(id, 'ejecutado', `led ${desc}`);
      }
      case 'recargar_config':
        emitir({ tipo: 'recargar_config' });
        return marcar(id, 'ejecutado', 'configuración recargada');
      default:
        return marcar(id, 'rechazado', `tipo desconocido: ${tipo}`);
    }
  }

  function paso(e) {
    acc = [];
    switch (e.tipo) {
      case 'tick':
        avanzar(e.ahora);
        revisarAutoInicio(e.ahora);
        revisarOverrides(e.ahora);
        refrescarLcd(e.ahora);
        break;
      case 'distancia':
        avanzar(e.ahora);
        muestra(e.cm, e.umbral, e.ahora);
        revisarAutoInicio(e.ahora);
        revisarOverrides(e.ahora);
        refrescarLcd(e.ahora);
        break;
      case 'comando':
        avanzar(e.ahora);
        ejecutarComando(e.comando, e.ahora);
        refrescarLcd(e.ahora);
        break;
      case 'config':
        cfg = { ...cfg, ...e.config };
        break;
      case 'sesion_iniciada':
        sesionId = e.sesionId;
        emitir({ tipo: 'reportar_estado' });
        break;
      default:
        break;
    }
    return acc;
  }

  function snapshot() {
    return {
      fase, sesionId,
      segundosRestantes: fase === 'inactivo' ? 0 : Math.max(0, Math.ceil(restanteMs / 1000)),
      presente, levantamientos,
    };
  }

  return { paso, snapshot };
}
