// Paridad: las mismas pruebas de tools/simulador/maquina.test.mjs contra maquina.h.
// Compilar y correr:  g++ -std=c++17 -I test -I overdrive test/maquina_test.cpp -o maquina_test && ./maquina_test
#include "maquina.h"
#include <vector>
#include <string>
#include <functional>
using namespace od;

static int fallos = 0, pruebas = 0;
#define CHECK(c) do { if (!(c)) { printf("    FALLO %s:%d  %s\n", __FILE__, __LINE__, #c); fallos++; } } while (0)

struct R { std::vector<Accion> a; };
static R junta(Maquina& m, uint8_t n) { R r; for (uint8_t i = 0; i < n; i++) r.a.push_back(m.accion(i)); return r; }
static void mas(R& r, const R& o) { r.a.insert(r.a.end(), o.a.begin(), o.a.end()); }
static int cuenta(const R& r, TipoAccion t, const char* s1 = nullptr) {
  int n = 0; for (auto& x : r.a) if (x.tipo == t && (!s1 || !strcmp(x.s1, s1))) n++; return n;
}
static const Accion* primera(const R& r, TipoAccion t) { for (auto& x : r.a) if (x.tipo == t) return &x; return nullptr; }
static const Accion* ultima(const R& r, TipoAccion t) { const Accion* p = nullptr; for (auto& x : r.a) if (x.tipo == t) p = &x; return p; }

static const float UMBRAL = 8, CEL = 4, NADA = -1;
static Config CFG() { Config c; c.duracion_enfoque_min = 1; c.duracion_descanso_min = 1; c.modo_silencioso = false; return c; }

static R correr(Maquina& m, uint32_t t0, uint32_t t1, float cm) {
  R r; for (uint32_t t = t0; t < t1; t += MUESTREO_PRESENCIA_MS) mas(r, junta(m, m.distancia(cm, UMBRAL, t))); return r;
}
static R cmd(Maquina& m, int64_t id, TipoComando tipo, uint32_t ahora, std::function<void(Comando&)> f = nullptr) {
  Comando c; c.id = id; c.tipo = tipo; if (f) f(c); return junta(m, m.comando(c, ahora));
}
static Maquina enEnfoque(Config c = CFG()) { Maquina m(c); correr(m, 0, 6000, CEL); return m; }

static void prueba(const char* nombre, std::function<void()> f) {
  int antes = fallos; pruebas++; f(); printf("%s %s\n", fallos == antes ? "ok  " : "FAIL", nombre);
}

int main() {
  prueba("auto_inicio", [] {
    Maquina m(CFG());
    CHECK(cuenta(correr(m, 0, 5000, CEL), A_INICIAR_SESION) == 0);
    CHECK(cuenta(correr(m, 5000, 5500, CEL), A_INICIAR_SESION) == 1);
    CHECK(m.snapshot().fase == ENFOQUE);
    CHECK(m.snapshot().segundosRestantes == 60);
  });
  prueba("auto_inicio_interrumpido", [] {
    Maquina m(CFG()); R a = correr(m, 0, 4000, CEL); mas(a, correr(m, 4000, 4500, NADA)); mas(a, correr(m, 4500, 8500, CEL));
    CHECK(cuenta(a, A_INICIAR_SESION) == 0); CHECK(m.snapshot().fase == INACTIVO);
  });
  prueba("debounce_presencia", [] {
    Maquina m = enEnfoque(); correr(m, 6000, 6250, NADA); correr(m, 6250, 7000, CEL);
    CHECK(m.snapshot().levantamientos == 0); CHECK(m.snapshot().fase == ENFOQUE);
    correr(m, 7000, 7500, NADA);
    CHECK(m.snapshot().levantamientos == 1); CHECK(m.snapshot().fase == ALERTA);
  });
  prueba("alerta_pausa_timer", [] {
    Maquina m = enEnfoque(); correr(m, 6000, 6500, NADA); int32_t c = m.snapshot().segundosRestantes;
    correr(m, 6500, 66500, NADA); CHECK(m.snapshot().segundosRestantes == c);
    correr(m, 66500, 67000, CEL); CHECK(m.snapshot().fase == ENFOQUE);
    correr(m, 67000, 77000, CEL); CHECK(m.snapshot().segundosRestantes < c);
  });
  prueba("alerta_beep", [] {
    Maquina m = enEnfoque(); CHECK(cuenta(correr(m, 6000, 15500, NADA), A_BUZZER, "alerta") == 4);
    Config s = CFG(); s.modo_silencioso = true; Maquina q = enEnfoque(s); R b = correr(q, 6000, 15500, NADA);
    CHECK(cuenta(b, A_BUZZER) == 0); CHECK(cuenta(b, A_LED, "parpadeo_rapido") >= 1);
  });
  prueba("abandono", [] {
    Maquina m = enEnfoque(); R a = correr(m, 6000, 6000 + 250 + ABANDONO_MS + 250, NADA);
    CHECK(cuenta(a, A_FINALIZAR_SESION) == 1);
    CHECK(!strcmp(primera(a, A_FINALIZAR_SESION)->s1, "abandonada"));
    CHECK(primera(a, A_FINALIZAR_SESION)->n2 == 1); CHECK(m.snapshot().fase == INACTIVO);
  });
  prueba("completa_y_descanso", [] {
    Maquina m = enEnfoque(); R a = correr(m, 6000, 67000, CEL);
    CHECK(cuenta(a, A_FINALIZAR_SESION) == 1);
    auto f = primera(a, A_FINALIZAR_SESION);
    CHECK(!strcmp(f->s1, "completada")); CHECK(f->n1 == 60); CHECK(f->n2 == 0);
    CHECK(cuenta(a, A_BUZZER, "melodia") >= 1); CHECK(m.snapshot().fase == DESCANSO);
  });
  prueba("descanso_luego_auto_inicio", [] {
    Maquina m = enEnfoque(); correr(m, 6000, 67000, CEL); correr(m, 67000, 128000, CEL);
    CHECK(m.snapshot().fase == INACTIVO);
    CHECK(cuenta(correr(m, 128000, 134000, CEL), A_INICIAR_SESION) == 1); CHECK(m.snapshot().fase == ENFOQUE);
  });
  prueba("comando_detener", [] {
    Maquina m = enEnfoque(); R a = cmd(m, 1, C_DETENER, 7000);
    CHECK(!strcmp(primera(a, A_FINALIZAR_SESION)->s1, "abandonada"));
    auto mc = primera(a, A_MARCAR); CHECK(mc->id == 1); CHECK(!strcmp(mc->s1, "ejecutado")); CHECK(!strcmp(mc->s3, "sesión detenida"));
    CHECK(m.snapshot().fase == INACTIVO);
    CHECK(!strcmp(primera(cmd(m, 2, C_DETENER, 8000), A_MARCAR)->s1, "rechazado"));
  });
  prueba("comando_iniciar", [] {
    Maquina m(CFG()); R a = cmd(m, 1, C_INICIAR, 0);
    CHECK(cuenta(a, A_INICIAR_SESION) == 1); CHECK(!strcmp(primera(a, A_MARCAR)->s1, "ejecutado"));
    R r = cmd(m, 2, C_INICIAR, 100);
    CHECK(!strcmp(primera(r, A_MARCAR)->s1, "rechazado")); CHECK(strstr(primera(r, A_MARCAR)->s3, "ya hay sesión"));
    Maquina d = enEnfoque(); correr(d, 6000, 67000, CEL); CHECK(d.snapshot().fase == DESCANSO);
    CHECK(cuenta(cmd(d, 3, C_INICIAR, 70000), A_INICIAR_SESION) == 1); CHECK(d.snapshot().fase == ENFOQUE);
  });
  prueba("dedupe_comandos", [] {
    Maquina m(CFG()); auto p = [](Comando& c) { strcpy(c.patron, "corto"); };
    CHECK(cmd(m, 7, C_SONAR_BUZZER, 0, p).a.size() > 0); CHECK(cmd(m, 7, C_SONAR_BUZZER, 10, p).a.empty());
  });
  prueba("config_siguiente_fase", [] {
    Maquina m = enEnfoque(); Config c = CFG(); c.duracion_enfoque_min = 2; m.config(c);
    correr(m, 6000, 16000, CEL); CHECK(m.snapshot().segundosRestantes <= 50);
    R fin = correr(m, 16000, 67000, CEL); CHECK(primera(fin, A_FINALIZAR_SESION)->n1 == 60);
    correr(m, 67000, 128000, CEL); correr(m, 128000, 134000, CEL);
    CHECK(m.snapshot().fase == ENFOQUE); CHECK(m.snapshot().segundosRestantes > 100);
  });
  prueba("comandos_actuadores", [] {
    Maquina m(CFG());
    R b = cmd(m, 1, C_SONAR_BUZZER, 0, [](Comando& c) { strcpy(c.patron, "largo"); });
    CHECK(cuenta(b, A_BUZZER, "largo") == 1); CHECK(!strcmp(primera(b, A_EVENTO)->s1, "buzzer"));
    R l = cmd(m, 2, C_MENSAJE_LCD, 1000, [](Comando& c) { strcpy(c.texto, "Hola equipo"); c.segundos = 3; });
    CHECK(!strcmp(ultima(l, A_LCD)->s2, "Hola equipo")); CHECK(!strcmp(primera(l, A_MARCAR)->s1, "ejecutado"));
    R durante = junta(m, m.tick(2500)); for (auto& x : durante.a) if (x.tipo == A_LCD) CHECK(!strcmp(x.s2, "Hola equipo"));
    R despues = junta(m, m.tick(4500)); CHECK(ultima(despues, A_LCD) && strcmp(ultima(despues, A_LCD)->s2, "Hola equipo"));
    R d = cmd(m, 3, C_LED, 5000, [](Comando& c) { strcpy(c.modo, "parpadeo"); c.segundos = 2; });
    CHECK(cuenta(d, A_LED, "parpadeo") == 1); CHECK(!strcmp(primera(d, A_MARCAR)->s1, "ejecutado"));
    R t = junta(m, m.tick(7500)); CHECK(cuenta(t, A_LED) == 1 && cuenta(t, A_LED, "off") == 1);
    R c = cmd(m, 4, C_RECARGAR, 8000); CHECK(cuenta(c, A_RECARGAR) == 1);
    CHECK(!strcmp(primera(cmd(m, 5, C_MENSAJE_LCD, 9000), A_MARCAR)->s1, "rechazado"));
  });
  prueba("led_color", [] {
    Maquina m(CFG());
    R a = cmd(m, 1, C_LED, 0, [](Comando& c) { strcpy(c.modo, "on"); strcpy(c.color, "#00aaff"); c.segundos = 3; });
    CHECK(!strcmp(primera(a, A_LED)->s2, "#00aaff")); CHECK(!strcmp(primera(a, A_EVENTO)->s3, "on #00aaff"));
    R malo = cmd(m, 2, C_LED, 10, [](Comando& c) { strcpy(c.modo, "on"); c.colorInvalido = true; });
    CHECK(!strcmp(primera(malo, A_MARCAR)->s1, "rechazado"));
  });
  prueba("reportes", [] {
    Maquina m(CFG()); CHECK(cuenta(correr(m, 0, 6000, CEL), A_REPORTAR) >= 1);
    CHECK(cuenta(junta(m, m.sesionIniciada(42)), A_REPORTAR) == 1); CHECK(m.snapshot().sesionId == 42);
    CHECK(cuenta(correr(m, 6000, 6500, NADA), A_REPORTAR) == 1);
    CHECK(cuenta(correr(m, 6500, 7000, CEL), A_REPORTAR) == 1);
  });
  prueba("reloj_no_retrocede", [] {
    Maquina m = enEnfoque();
    m.distancia(CEL, UMBRAL, 6001);
    R a = junta(m, m.tick(6000));
    CHECK(cuenta(a, A_FINALIZAR_SESION) == 0); CHECK(m.snapshot().fase == ENFOQUE);
    correr(m, 6250, 16250, CEL);
    int32_t s = m.snapshot().segundosRestantes; CHECK(s >= 49 && s <= 51);
  });
  prueba("detener_no_reinicia", [] {
    Maquina m = enEnfoque(); correr(m, 6000, 6500, NADA); correr(m, 6500, 7000, CEL); correr(m, 7000, 20000, CEL);
    cmd(m, 1, C_DETENER, 20000);
    CHECK(cuenta(correr(m, 20000, 30000, CEL), A_INICIAR_SESION) == 0); CHECK(m.snapshot().fase == INACTIVO);
    Maquina b(CFG()); cmd(b, 2, C_INICIAR, 0); correr(b, 0, 10000, CEL); cmd(b, 3, C_DETENER, 10000);
    CHECK(cuenta(correr(b, 10000, 20000, CEL), A_INICIAR_SESION) == 0);
  });
  printf("\n%d pruebas, %d fallos\n", pruebas, fallos);
  return fallos ? 1 : 0;
}
