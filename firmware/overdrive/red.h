// OVERDRIVE — red del dispositivo (port de tools/simulador/supabase-dispositivo.mjs).
//  * Escrituras: REST/RPC de Supabase con una cola en orden y reintentos
//    (errores de red/5xx se reintentan cada 2 s; otros 4xx se descartan).
//  * Comandos y configuración en vivo: WebSocket a Supabase Realtime
//    (protocolo Phoenix), con catch-up por REST al unirse y cada 5 s sin socket.
#pragma once
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <WebSocketsClient.h>
#include <ArduinoJson.h>
#include "secrets.h"
#include "maquina.h"

namespace od {

const uint32_t LATIDO_WS_MS = 25000;
const uint32_t CATCHUP_MS = 5000;
const uint32_t REINTENTO_MS = 2000;       // primer reintento; luego se duplica
const uint32_t REINTENTO_MAX_MS = 30000;
const uint32_t REINTENTO_WIFI_MS = 5000;
const uint8_t  MAX_OPS = 32;

// Marcadores dentro del JSON encolado; se sustituyen al ejecutar la operación,
// porque el id de sesión puede venir de un iniciar_sesion que sigue en la cola.
//   "__SESION__"        → id de la última sesión abierta (o null)
//   "__SESION_ACTIVA__" → ese id solo si la fase actual es enfoque/alerta (o null)
#define MARCA_SESION        "\"__SESION__\""
#define MARCA_SESION_ACTIVA "\"__SESION_ACTIVA__\""

struct Op {
  bool rpc;           // true: /rest/v1/rpc/<ruta>; false: insertar en tabla <ruta>
  bool esIniciar;     // la respuesta es el id de la nueva sesión
  bool esReporte;     // reportar_estado: solo importa el más reciente
  char ruta[28];
  char cuerpo[420];
};

typedef void (*FnComando)(const Comando&);
typedef void (*FnConfig)(JsonObjectConst);
typedef void (*FnSesion)(int64_t);
typedef void (*FnUnido)();
typedef String (*FnReporte)();   // arma el cuerpo de reportar_estado al momento de enviarlo

inline TipoComando tipoDeTexto(const char* t) {
  if (!strcmp(t, "iniciar")) return C_INICIAR;
  if (!strcmp(t, "detener")) return C_DETENER;
  if (!strcmp(t, "sonar_buzzer")) return C_SONAR_BUZZER;
  if (!strcmp(t, "mensaje_lcd")) return C_MENSAJE_LCD;
  if (!strcmp(t, "led")) return C_LED;
  if (!strcmp(t, "recargar_config")) return C_RECARGAR;
  return C_DESCONOCIDO;
}

inline bool colorValido(const char* c) {
  if (strlen(c) != 7 || c[0] != '#') return false;
  for (int i = 1; i < 7; i++) if (!isxdigit((unsigned char)c[i])) return false;
  return true;
}

// Convierte una fila de la tabla comando (JSON) en un Comando para la máquina.
inline void parsearComando(JsonObjectConst rec, Comando& c) {
  c = Comando();
  c.id = rec["id"].as<long long>();
  const char* tipo = rec["tipo"] | "";
  strncpy(c.tipoTexto, tipo, sizeof c.tipoTexto - 1);
  c.tipo = tipoDeTexto(tipo);
  JsonObjectConst p = rec["parametros"];
  strncpy(c.patron, p["patron"] | "", sizeof c.patron - 1);
  strncpy(c.modo, p["modo"] | "", sizeof c.modo - 1);
  // Texto del LCD: se recorta a 16 caracteres; el .ino adapta acentos al mostrarlo.
  String t = String(p["texto"] | "");
  t.trim();
  strncpy(c.texto, t.c_str(), sizeof c.texto - 1);
  c.segundos = p["segundos"] | 0.0f;
  if (!p["color"].isNull()) {
    const char* col = p["color"] | "";
    if (colorValido(col)) strncpy(c.color, col, sizeof c.color - 1);
    else c.colorInvalido = true;
  }
}

class Red;
static Red* g_red = nullptr;

class Red {
 public:
  int64_t sesionActual = 0;   // la escribe esIniciar; la lee la sustitución de marcadores
  bool faseActiva = false;    // la actualiza el .ino en cada vuelta (enfoque/alerta)

  void begin(FnComando onComando, FnConfig onConfig, FnSesion onSesion, FnUnido onUnido, FnReporte armarReporte) {
    g_red = this;
    cbComando = onComando; cbConfig = onConfig; cbSesion = onSesion; cbUnido = onUnido; cbReporte = armarReporte;
    tls.setInsecure();        // HTTPS sin validar certificado (aceptado para el proyecto)
    tls.setHandshakeTimeout(4);   // segundos (el default es 120 s y congelaría el loop)
    http.setReuse(true);
    http.setConnectTimeout(2500);
    http.setTimeout(4000);
    ws.beginSSL(SUPABASE_HOST, 443, "/realtime/v1/websocket?apikey=" SUPABASE_KEY "&vsn=1.0.0", "", "");
    ws.onEvent(alEventoWs);
    ws.setReconnectInterval(3000);
  }

  bool unido() const { return wsUnido; }
  uint8_t pendientes() const { return nOps; }

  void encolarRpc(const char* nombre, const String& cuerpo, bool esIniciar = false, bool esReporte = false) {
    encolar(true, nombre, cuerpo, esIniciar, esReporte);
  }
  void encolarInsert(const char* tabla, const String& cuerpo) { encolar(false, tabla, cuerpo, false, false); }

  // GET de la fila de configuración; true si llegó.
  bool leerConfig(JsonDocument& doc) {
    String r;
    int c = pedir("GET", "configuracion?dispositivo_id=eq." DISPOSITIVO_ID "&select=*", nullptr, false, &r);
    if (c != 200) return false;
    if (deserializeJson(doc, r) || !doc.is<JsonArray>() || doc.as<JsonArray>().size() == 0) {
      Serial.println("[CFG] respuesta vacía: ¿existe " DISPOSITIVO_ID " en configuracion?");
      return false;
    }
    return true;
  }

  // permitirHttp=false (p. ej. mientras suena el buzzer) pospone las peticiones
  // bloqueantes; el WebSocket sigue atendiéndose.
  void loop(uint32_t ahora, bool permitirHttp = true) {
    if (WiFi.status() != WL_CONNECTED) {
      if (ahora - ultimoIntentoWifi >= REINTENTO_WIFI_MS) {
        ultimoIntentoWifi = ahora;
        Serial.println("[WiFi] reconectando...");
        WiFi.reconnect();
      }
      return;
    }
    ws.loop();
    if (wsUnido && ahora - ultimoLatido >= LATIDO_WS_MS) {
      ultimoLatido = ahora;
      char m[80];
      snprintf(m, sizeof m, "{\"topic\":\"phoenix\",\"event\":\"heartbeat\",\"payload\":{},\"ref\":\"%lu\"}", (unsigned long)++ref);
      ws.sendTXT(m);
    }
    if (!permitirHttp) return;
    if (unidoPendiente) {
      unidoPendiente = false;
      if (cbUnido) cbUnido();     // p. ej. recargar configuración si falló al arrancar
    }
    // Mientras la cola esté fallando (Supabase inalcanzable) no se agrega otra petición bloqueante.
    if (!fallando && (catchupPendiente || (!wsUnido && ahora - ultimoCatchup >= CATCHUP_MS))) {
      catchupPendiente = false;
      ultimoCatchup = ahora;
      ponerseAlDia();
    }
    if (nOps && (!fallando || ahora - ultimoFallo >= espera)) bombearUna(ahora);
  }

 private:
  WiFiClientSecure tls;
  HTTPClient http;
  WebSocketsClient ws;
  FnComando cbComando = nullptr;
  FnConfig cbConfig = nullptr;
  FnSesion cbSesion = nullptr;
  FnUnido cbUnido = nullptr;
  FnReporte cbReporte = nullptr;
  uint32_t espera = REINTENTO_MS;
  bool unidoPendiente = false;

  Op ops[MAX_OPS];
  uint8_t nOps = 0;
  bool fallando = false;
  uint32_t ultimoFallo = 0, ultimoLatido = 0, ultimoCatchup = 0, ultimoIntentoWifi = 0;
  bool wsUnido = false, catchupPendiente = false;
  uint32_t ref = 0, joinRef = 0;

  void encolar(bool rpc, const char* ruta, const String& cuerpo, bool esIniciar, bool esReporte) {
    if (esReporte) {
      // Solo vale el reporte más nuevo: se quitan los pendientes (salvo el que puede estar en curso).
      for (int i = nOps - 1; i >= 1; i--) if (ops[i].esReporte) quitar(i);
    }
    if (nOps >= MAX_OPS) {
      Serial.printf("[BD] cola llena, se descarta %s\n", ruta);
      return;
    }
    if (cuerpo.length() >= sizeof ops[0].cuerpo) {
      Serial.printf("[BD] cuerpo demasiado grande para %s\n", ruta);
      return;
    }
    Op& o = ops[nOps++];
    o.rpc = rpc; o.esIniciar = esIniciar; o.esReporte = esReporte;
    strncpy(o.ruta, ruta, sizeof o.ruta - 1); o.ruta[sizeof o.ruta - 1] = '\0';
    strcpy(o.cuerpo, cuerpo.c_str());
  }

  void quitar(int i) {
    memmove(&ops[i], &ops[i + 1], sizeof(Op) * (nOps - i - 1));
    nOps--;
  }

  String sustituir(const char* cuerpo) {
    String s(cuerpo);
    char id[24];
    if (sesionActual > 0) snprintf(id, sizeof id, "%lld", (long long)sesionActual); else strcpy(id, "null");
    s.replace(MARCA_SESION, id);
    s.replace(MARCA_SESION_ACTIVA, faseActiva ? id : "null");
    return s;
  }

  static bool reintentable(int c) { return c < 0 || c >= 500 || c == 408 || c == 429; }

  void bombearUna(uint32_t ahora) {
    Op& o = ops[0];
    String cuerpo = sustituir((o.esReporte && cbReporte) ? cbReporte().c_str() : o.cuerpo);
    String ruta = o.rpc ? String("rpc/") + o.ruta : String(o.ruta);
    String resp;
    int c = pedir("POST", ruta, cuerpo.c_str(), !o.rpc, o.esIniciar ? &resp : nullptr);
    if (c >= 200 && c < 300) {
      fallando = false;
      espera = REINTENTO_MS;
      bool iniciar = o.esIniciar;
      quitar(0);
      if (iniciar) {
        sesionActual = atoll(resp.c_str());
        Serial.printf("[BD] sesión %lld abierta\n", (long long)sesionActual);
        if (cbSesion) cbSesion(sesionActual);
      }
    } else if (reintentable(c)) {
      if (fallando) espera = min(espera * 2, REINTENTO_MAX_MS);
      fallando = true;
      ultimoFallo = millis();
      Serial.printf("[BD] reintento en %lu ms\n", (unsigned long)espera);
    } else {
      Serial.printf("[BD] descartada %s (%d)\n", ruta.c_str(), c);
      fallando = false;
      quitar(0);
    }
  }

  int pedir(const char* metodo, const String& ruta, const char* cuerpo, bool insertar, String* resp) {
    if (!http.begin(tls, String(SUPABASE_URL) + "/rest/v1/" + ruta)) return -1;
    http.addHeader("apikey", SUPABASE_KEY);
    http.addHeader("Content-Type", "application/json");
    if (insertar) http.addHeader("Prefer", "return=minimal");
    int c = cuerpo ? http.sendRequest(metodo, (uint8_t*)cuerpo, strlen(cuerpo)) : http.sendRequest(metodo);
    String r = c > 0 ? http.getString() : String();
    if (resp) *resp = r;
    bool ok = c >= 200 && c < 300;
    // Las lecturas son frecuentes: solo se imprimen si fallan.
    if (!ok || !ruta.startsWith("lectura")) Serial.printf("[BD] %s %s -> %d %s\n", metodo, ruta.c_str(), c, ok ? "OK" : r.c_str());
    http.end();
    return c;
  }

  void ponerseAlDia() {
    String r;
    // El servidor caduca los pendientes de más de 2 min (clics hechos con la base apagada).
    if (pedir("POST", "rpc/comandos_pendientes", "{\"p_dispositivo\":\"" DISPOSITIVO_ID "\"}", false, &r) != 200) return;
    JsonDocument doc;
    if (deserializeJson(doc, r)) return;
    for (JsonObjectConst rec : doc.as<JsonArrayConst>()) entregar(rec);
  }

  void entregar(JsonObjectConst rec) {
    Comando c;
    parsearComando(rec, c);
    Serial.printf("[CMD] recibido %lld %s\n", (long long)c.id, c.tipoTexto);
    if (cbComando) cbComando(c);
  }

  void unirse() {
    joinRef = ++ref;
    char m[640];
    snprintf(m, sizeof m,
      "{\"topic\":\"realtime:overdrive-" DISPOSITIVO_ID "\",\"event\":\"phx_join\",\"ref\":\"%lu\",\"join_ref\":\"%lu\","
      "\"payload\":{\"config\":{\"broadcast\":{\"ack\":false,\"self\":false},\"presence\":{\"key\":\"\"},"
      "\"postgres_changes\":["
      "{\"event\":\"INSERT\",\"schema\":\"public\",\"table\":\"comando\",\"filter\":\"dispositivo_id=eq." DISPOSITIVO_ID "\"},"
      "{\"event\":\"UPDATE\",\"schema\":\"public\",\"table\":\"configuracion\",\"filter\":\"dispositivo_id=eq." DISPOSITIVO_ID "\"}"
      "],\"private\":false}}}",
      (unsigned long)joinRef, (unsigned long)joinRef);
    ws.sendTXT(m);
    ultimoLatido = millis();
  }

  void alMensaje(uint8_t* datos, size_t largo) {
    JsonDocument doc;
    if (deserializeJson(doc, datos, largo)) return;
    const char* ev = doc["event"] | "";
    if (!strcmp(ev, "phx_reply")) {
      if (strtoul(doc["ref"] | "0", nullptr, 10) != joinRef) return;
      if (!strcmp(doc["payload"]["status"] | "", "ok")) {
        wsUnido = true;
        catchupPendiente = true;   // se hace en loop(), fuera del callback
        unidoPendiente = true;
        Serial.println("[WS] unido");
      } else {
        Serial.println("[WS] join rechazado");
      }
    } else if (!strcmp(ev, "postgres_changes")) {
      JsonObjectConst d = doc["payload"]["data"];
      const char* tabla = d["table"] | "";
      const char* tipo = d["type"] | "";
      if (!strcmp(tabla, "comando") && !strcmp(tipo, "INSERT")) entregar(d["record"]);
      else if (!strcmp(tabla, "configuracion") && !strcmp(tipo, "UPDATE") && cbConfig) cbConfig(d["record"]);
    } else if (!strcmp(ev, "phx_error") || !strcmp(ev, "phx_close")) {
      Serial.println("[WS] canal cerrado por el servidor; reconectando");
      wsUnido = false;
      ws.disconnect();
    }
  }

  static void alEventoWs(WStype_t tipo, uint8_t* datos, size_t largo) {
    if (!g_red) return;
    switch (tipo) {
      case WStype_CONNECTED: Serial.println("[WS] conectado"); g_red->unirse(); break;
      case WStype_DISCONNECTED:
        if (g_red->wsUnido) Serial.println("[WS] desconectado");
        g_red->wsUnido = false;
        break;
      case WStype_TEXT: g_red->alMensaje(datos, largo); break;
      default: break;
    }
  }
};

}  // namespace od
