// OVERDRIVE — máquina de estados de la sesión (port de tools/simulador/maquina.mjs).
// Pura: no toca pines ni red. Cada paso llena un arreglo fijo de acciones
// (sin memoria dinámica) que overdrive.ino ejecuta.
//
// Paridad con las pruebas de maquina.test.mjs (cada nombre → rama que lo implementa):
//   auto_inicio, auto_inicio_interrumpido → revisarAutoInicio() + muestra() (presenteDesde)
//   debounce_presencia                    → muestra(): MUESTRAS_DEBOUNCE consecutivas
//   alerta_pausa_timer                    → avanzar(): en ALERTA no se descuenta restanteMs
//   alerta_beep                           → beepSiToca(): cada BEEP_ALERTA_MS, sin buzzer si modo_silencioso
//   abandono                              → avanzar(): ausenteMs >= ABANDONO_MS → abandonar()
//   completa_y_descanso                   → avanzar() → completar()
//   descanso_luego_auto_inicio            → terminarDescanso(): presenteDesde = ahora si hay celular
//   comando_detener, comando_iniciar      → ejecutarComando() casos C_DETENER / C_INICIAR
//   dedupe_comandos                       → idsVistos[] (últimos 50)
//   config_siguiente_fase                 → config() solo cambia cfg; la duración se lee al iniciar la fase
//   comandos_actuadores, led_color        → ejecutarComando() casos de actuadores + revisarOverrides()
//   reportes                              → cambiarFase(), marcar(), sesionIniciada() emiten A_REPORTAR
#pragma once
#include <Arduino.h>

namespace od {

const uint32_t AUTO_INICIO_MS = 5000;
const uint32_t MUESTREO_PRESENCIA_MS = 250;
const uint8_t  MUESTRAS_DEBOUNCE = 2;
const uint32_t BEEP_ALERTA_MS = 3000;
const uint32_t ABANDONO_MS = 120000;
const uint8_t  MAX_ACCIONES = 16;
const uint8_t  MAX_IDS_VISTOS = 50;

enum Fase : uint8_t { INACTIVO, ENFOQUE, ALERTA, DESCANSO };
inline const char* nombreFase(Fase f) {
  switch (f) { case ENFOQUE: return "enfoque"; case ALERTA: return "alerta"; case DESCANSO: return "descanso"; default: return "inactivo"; }
}
inline const char* ledPorFase(Fase f) {
  switch (f) { case ENFOQUE: return "on"; case ALERTA: return "parpadeo_rapido"; case DESCANSO: return "lento"; default: return "off"; }
}

enum TipoAccion : uint8_t {
  A_INICIAR_SESION, A_FINALIZAR_SESION, A_REPORTAR, A_EVENTO,
  A_BUZZER, A_LED, A_LCD, A_MARCAR, A_RECARGAR
};

// Campos por tipo:
//   A_FINALIZAR_SESION: s1=estado, n1=segundos, n2=levantamientos
//   A_EVENTO:           s1=actuador, s2=accion, s3=valor
//   A_BUZZER:           s1=patron ("corto"|"largo"|"melodia"|"alerta")
//   A_LED:              s1=modo, s2=color ("" si no hay)
//   A_LCD:              s1=línea 1, s2=línea 2 (≤16 caracteres)
//   A_MARCAR:           id, s1=estado ("ejecutado"|"rechazado"), s3=resultado
struct Accion {
  TipoAccion tipo;
  int64_t id;
  int32_t n1, n2;
  char s1[17];
  char s2[25];
  char s3[48];
};

struct Config {
  uint16_t duracion_enfoque_min = 25;
  uint16_t duracion_descanso_min = 5;
  bool modo_silencioso = false;
};

enum TipoComando : uint8_t { C_INICIAR, C_DETENER, C_SONAR_BUZZER, C_MENSAJE_LCD, C_LED, C_RECARGAR, C_DESCONOCIDO };

struct Comando {
  int64_t id = 0;
  TipoComando tipo = C_DESCONOCIDO;
  char tipoTexto[20] = "";
  char patron[10] = "";     // sonar_buzzer
  char texto[17] = "";      // mensaje_lcd (ya recortado a 16)
  char modo[10] = "";       // led
  char color[8] = "";       // led, "#rrggbb" o ""
  bool colorInvalido = false;
  float segundos = 0;
};

struct Snapshot {
  Fase fase;
  int64_t sesionId;          // 0 = sin sesión
  int32_t segundosRestantes;
  int32_t totalMs;           // duración de la fase actual (para la barra de progreso del LED)
  int32_t restanteMs;
  bool presente;
  int16_t levantamientos;
};

class Maquina {
 public:
  explicit Maquina(const Config& c) : cfg(c) {}

  uint8_t tick(uint32_t ahora) {
    empezar(); avanzar(ahora); revisarAutoInicio(ahora); revisarOverrides(ahora); refrescarLcd(ahora);
    return n;
  }
  uint8_t distancia(float cm, float umbral, uint32_t ahora) {
    empezar(); avanzar(ahora); muestra(cm, umbral, ahora); revisarAutoInicio(ahora); revisarOverrides(ahora); refrescarLcd(ahora);
    return n;
  }
  uint8_t comando(const Comando& c, uint32_t ahora) {
    empezar(); avanzar(ahora); ejecutarComando(c, ahora); refrescarLcd(ahora);
    return n;
  }
  uint8_t config(const Config& c) { empezar(); cfg = c; return n; }
  uint8_t sesionIniciada(int64_t id) { empezar(); sesionId = id; emitir(A_REPORTAR); return n; }

  const Accion& accion(uint8_t i) const { return acc[i]; }
  const Config& configuracion() const { return cfg; }

  Snapshot snapshot() const {
    Snapshot s;
    s.fase = fase;
    s.sesionId = sesionId;
    s.restanteMs = restanteMs > 0 ? restanteMs : 0;
    s.segundosRestantes = fase == INACTIVO ? 0 : (s.restanteMs + 999) / 1000;
    s.totalMs = totalMs;
    s.presente = presente;
    s.levantamientos = levantamientos;
    return s;
  }

 private:
  Config cfg;
  Fase fase = INACTIVO;
  int64_t sesionId = 0;
  bool relojIniciado = false;
  uint32_t reloj = 0;
  int32_t restanteMs = 0, totalMs = 0;
  uint32_t enfocadoMs = 0, ausenteMs = 0, proximoBeep = 0;
  int16_t levantamientos = 0;

  bool presente = false;
  uint8_t opuestas = 0;
  bool hayPresenteDesde = false;
  uint32_t presenteDesde = 0;

  bool hayLcdOverride = false; char lcdOverrideTexto[17] = ""; uint32_t lcdOverrideHasta = 0;
  bool hayLedOverride = false; uint32_t ledOverrideHasta = 0;
  bool lcdSucio = true;
  bool hayUltimoSegundo = false; uint32_t ultimoSegundoLcd = 0;

  int64_t idsVistos[MAX_IDS_VISTOS] = {0};
  uint8_t nIds = 0, sigId = 0;

  Accion acc[MAX_ACCIONES];
  uint8_t n = 0;

  static void copiar(char* dst, size_t tam, const char* src) { strncpy(dst, src ? src : "", tam - 1); dst[tam - 1] = '\0'; }
  static bool antes(uint32_t a, uint32_t b) { return (int32_t)(a - b) < 0; }   // a < b con wrap de millis()

  void empezar() { n = 0; }
  Accion* emitir(TipoAccion t) {
    if (n >= MAX_ACCIONES) return &acc[MAX_ACCIONES - 1];   // no debería pasar; se sobrescribe la última
    Accion* a = &acc[n++];
    a->tipo = t; a->id = 0; a->n1 = a->n2 = 0; a->s1[0] = a->s2[0] = a->s3[0] = '\0';
    return a;
  }
  void evento(const char* actuador, const char* accion, const char* valor) {
    Accion* a = emitir(A_EVENTO);
    copiar(a->s1, sizeof a->s1, actuador); copiar(a->s2, sizeof a->s2, accion); copiar(a->s3, sizeof a->s3, valor);
  }
  void led(const char* modo, const char* color = "") {
    Accion* a = emitir(A_LED); copiar(a->s1, sizeof a->s1, modo); copiar(a->s2, sizeof a->s2, color);
  }
  void buzzer(const char* patron) { Accion* a = emitir(A_BUZZER); copiar(a->s1, sizeof a->s1, patron); }

  static void mmss(int32_t ms, char* out) {
    int32_t s = ms > 0 ? (ms + 999) / 1000 : 0;
    snprintf(out, 6, "%02ld:%02ld", (long)(s / 60) % 100, (long)(s % 60));
  }

  void cambiarFase(Fase nueva) {
    fase = nueva;
    lcdSucio = true;
    if (!hayLedOverride) led(ledPorFase(fase));
    emitir(A_REPORTAR);
  }

  void iniciar(uint32_t ahora) {
    hayPresenteDesde = false;   // el auto-inicio se rearma solo cuando el celular vuelve a ponerse
    sesionId = 0;
    restanteMs = totalMs = (int32_t)cfg.duracion_enfoque_min * 60000;
    enfocadoMs = 0;
    levantamientos = 0;
    emitir(A_INICIAR_SESION);
    char t[6], v[20]; mmss(restanteMs, t); snprintf(v, sizeof v, "ENFOQUE %s", t);
    evento("lcd", "inicio", v);
    evento("led", "enfoque", "on");
    cambiarFase(ENFOQUE);
    // Iniciada desde el dashboard sin celular en la base: arranca en alerta (sin contar levantamiento).
    if (!presente) entrarAlerta(ahora, false);
  }

  void finalizar(const char* estado) {
    Accion* a = emitir(A_FINALIZAR_SESION);
    copiar(a->s1, sizeof a->s1, estado);
    a->n1 = enfocadoMs / 1000;
    a->n2 = levantamientos;
  }

  void entrarAlerta(uint32_t ahora, bool contarLevantamiento) {
    if (contarLevantamiento) levantamientos++;
    ausenteMs = 0;
    cambiarFase(ALERTA);
    proximoBeep = ahora;
    beepSiToca(ahora);
    if (contarLevantamiento) evento("buzzer", "alerta_celular", "celular fuera de la base");
  }

  void beepSiToca(uint32_t ahora) {
    if (fase != ALERTA || antes(ahora, proximoBeep)) return;
    if (!cfg.modo_silencioso) buzzer("alerta");
    proximoBeep = ahora + BEEP_ALERTA_MS;
  }

  void abandonar() {
    finalizar("abandonada");
    evento("lcd", "fin", "sesión abandonada");
    sesionId = 0;
    hayPresenteDesde = false;   // detener/abandono no debe auto-reiniciar con el celular puesto
    cambiarFase(INACTIVO);
  }

  void completar() {
    finalizar("completada");
    buzzer("melodia");
    evento("buzzer", "fin", "enfoque completado");
    sesionId = 0;
    restanteMs = totalMs = (int32_t)cfg.duracion_descanso_min * 60000;
    cambiarFase(DESCANSO);
    evento("led", "descanso", "lento");
  }

  void terminarDescanso(uint32_t ahora) {
    buzzer("corto");
    evento("buzzer", "fin_descanso", "descanso terminado");
    restanteMs = 0;
    cambiarFase(INACTIVO);
    hayPresenteDesde = presente;
    presenteDesde = ahora;
  }

  void avanzar(uint32_t ahora) {
    if (!relojIniciado) { reloj = ahora; relojIniciado = true; return; }
    // Un evento con un `ahora` más viejo (p. ej. tomado antes de una petición HTTP)
    // no debe retroceder el reloj: con uint32 la resta daría ~4e9 ms.
    if ((int32_t)(ahora - reloj) <= 0) return;
    uint32_t dt = ahora - reloj;
    reloj = ahora;
    if (fase == ENFOQUE) {
      uint32_t usado = restanteMs > 0 ? min(dt, (uint32_t)restanteMs) : 0;
      restanteMs -= usado;
      enfocadoMs += usado;
      if (restanteMs <= 0) completar();
    } else if (fase == ALERTA) {
      ausenteMs += dt;
      if (ausenteMs >= ABANDONO_MS) abandonar();
      else beepSiToca(ahora);
    } else if (fase == DESCANSO) {
      restanteMs -= (int32_t)dt;
      if (restanteMs <= 0) terminarDescanso(ahora);
    }
  }

  void muestra(float cm, float umbral, uint32_t ahora) {
    bool ahoraPresente = cm > 0 && cm <= umbral;
    if (ahoraPresente == presente) { opuestas = 0; return; }
    if (++opuestas < MUESTRAS_DEBOUNCE) return;
    opuestas = 0;
    presente = ahoraPresente;
    hayPresenteDesde = presente;
    presenteDesde = ahora;
    lcdSucio = true;
    if (fase == ENFOQUE && !presente) entrarAlerta(ahora, true);
    else if (fase == ALERTA && presente) {
      cambiarFase(ENFOQUE);
      evento("led", "enfoque", "celular de vuelta");
    }
  }

  void revisarAutoInicio(uint32_t ahora) {
    if (fase == INACTIVO && presente && hayPresenteDesde && ahora - presenteDesde >= AUTO_INICIO_MS) {
      hayPresenteDesde = false;
      iniciar(ahora);
    }
  }

  void revisarOverrides(uint32_t ahora) {
    if (hayLcdOverride && !antes(ahora, lcdOverrideHasta)) { hayLcdOverride = false; lcdSucio = true; }
    if (hayLedOverride && !antes(ahora, ledOverrideHasta)) { hayLedOverride = false; led(ledPorFase(fase)); }
  }

  void refrescarLcd(uint32_t ahora) {
    uint32_t seg = ahora / 1000;
    if (!lcdSucio && hayUltimoSegundo && seg == ultimoSegundoLcd) return;
    lcdSucio = false;
    hayUltimoSegundo = true;
    ultimoSegundoLcd = seg;
    Accion* a = emitir(A_LCD);
    char t[6]; mmss(restanteMs, t);
    switch (fase) {
      case ENFOQUE:  snprintf(a->s1, 17, "ENFOQUE    %s", t); snprintf(a->s2, 17, "Lev:%d  Cel:SI", levantamientos); break;
      case ALERTA:   snprintf(a->s1, 17, "ALERTA     %s", t); snprintf(a->s2, 17, "Lev:%d  Cel:NO", levantamientos); break;
      case DESCANSO: snprintf(a->s1, 17, "DESCANSO   %s", t); copiar(a->s2, 17, "Toma un respiro"); break;
      default:       copiar(a->s1, 17, "OVERDRIVE"); copiar(a->s2, 17, presente ? "Iniciando..." : "Pon tu celular"); break;
    }
    if (hayLcdOverride) copiar(a->s2, 17, lcdOverrideTexto);
  }

  void marcar(int64_t id, const char* estado, const char* resultado) {
    Accion* a = emitir(A_MARCAR);
    a->id = id;
    copiar(a->s1, sizeof a->s1, estado);
    copiar(a->s3, sizeof a->s3, resultado);
    emitir(A_REPORTAR);
  }

  bool yaVisto(int64_t id) {
    for (uint8_t i = 0; i < nIds; i++) if (idsVistos[i] == id) return true;
    idsVistos[sigId] = id;
    sigId = (sigId + 1) % MAX_IDS_VISTOS;
    if (nIds < MAX_IDS_VISTOS) nIds++;
    return false;
  }

  void ejecutarComando(const Comando& c, uint32_t ahora) {
    if (yaVisto(c.id)) return;
    char r[48];
    switch (c.tipo) {
      case C_INICIAR:
        if (fase == ENFOQUE || fase == ALERTA) { marcar(c.id, "rechazado", "ya hay sesión en curso"); return; }
        iniciar(ahora);
        marcar(c.id, "ejecutado", "sesión iniciada");
        return;
      case C_DETENER:
        if (fase == INACTIVO) { marcar(c.id, "rechazado", "no hay sesión en curso"); return; }
        if (fase == DESCANSO) { restanteMs = 0; cambiarFase(INACTIVO); hayPresenteDesde = false; }
        else abandonar();
        marcar(c.id, "ejecutado", "sesión detenida");
        return;
      case C_SONAR_BUZZER: {
        const char* p = (!strcmp(c.patron, "largo") || !strcmp(c.patron, "melodia")) ? c.patron : "corto";
        buzzer(p);
        evento("buzzer", "comando", p);
        snprintf(r, sizeof r, "buzzer %s", p);
        marcar(c.id, "ejecutado", r);
        return;
      }
      case C_MENSAJE_LCD: {
        if (!c.texto[0]) { marcar(c.id, "rechazado", "falta texto"); return; }
        float s = c.segundos > 0 ? c.segundos : 5;
        hayLcdOverride = true;
        copiar(lcdOverrideTexto, sizeof lcdOverrideTexto, c.texto);
        lcdOverrideHasta = ahora + (uint32_t)(s * 1000);
        lcdSucio = true;
        refrescarLcd(ahora);
        evento("lcd", "mensaje", c.texto);
        marcar(c.id, "ejecutado", "mensaje mostrado");
        return;
      }
      case C_LED: {
        if (strcmp(c.modo, "on") && strcmp(c.modo, "off") && strcmp(c.modo, "parpadeo")) { marcar(c.id, "rechazado", "modo de LED inválido"); return; }
        if (c.colorInvalido) { marcar(c.id, "rechazado", "color inválido (usa #rrggbb)"); return; }
        float s = c.segundos > 0 ? c.segundos : 5;
        hayLedOverride = true;
        ledOverrideHasta = ahora + (uint32_t)(s * 1000);
        led(c.modo, c.color);
        char d[20];
        if (c.color[0]) snprintf(d, sizeof d, "%s %s", c.modo, c.color); else copiar(d, sizeof d, c.modo);
        evento("led", "comando", d);
        snprintf(r, sizeof r, "led %s", d);
        marcar(c.id, "ejecutado", r);
        return;
      }
      case C_RECARGAR:
        emitir(A_RECARGAR);
        marcar(c.id, "ejecutado", "configuración recargada");
        return;
      default:
        snprintf(r, sizeof r, "tipo desconocido: %s", c.tipoTexto);
        marcar(c.id, "rechazado", r);
        return;
    }
  }
};

}  // namespace od
