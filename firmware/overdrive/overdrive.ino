// =====================================================================
// OVERDRIVE — firmware de la base (ESP32 Dev Module)
//
// Sensores:   HC-SR04 (celular en la base), DHT11 (temp/humedad), LDR (luz)
// Actuadores: LCD1602 I2C (timer), buzzer pasivo (alertas), anillo de 8 LED
//             RGB Freenove / WS2812 (estado y progreso del Pomodoro)
// Nube:       Supabase — REST/RPC para escribir; WebSocket Realtime para
//             recibir comandos y cambios de configuración del dashboard.
//
// La lógica de sesión vive en maquina.h (port de tools/simulador/maquina.mjs)
// y la red en red.h. Este archivo solo lee sensores, mueve actuadores y
// conecta ambas piezas. Ver firmware/README.md para conexiones y pruebas.
//
// Librerías: WebSockets (Markus Sattler) 2.7.x, ArduinoJson 7, LiquidCrystal I2C,
//            DHT sensor library + Adafruit Unified Sensor, Adafruit NeoPixel.
// =====================================================================
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <DHT.h>
#include <Adafruit_NeoPixel.h>
#include "secrets.h"
#include "maquina.h"
#include "red.h"

using namespace od;

// ---------------- Pines ----------------
const int PIN_SDA = 21, PIN_SCL = 22;     // LCD I2C
const int PIN_BUZZER = 25;
const int PIN_TRIG = 26, PIN_ECHO = 27;   // HC-SR04 (Echo con divisor 1k/2k)
const int PIN_DHT = 4;
const int PIN_LDR = 34;                   // ADC1: funciona con WiFi activo
const int PIN_LED = 13;                   // S del header IN del módulo Freenove
const int NUM_LEDS = 8;

const int LUZ_MIN_RAW = 200, LUZ_MAX_RAW = 3800;
const uint32_t LATIDO_ESTADO_MS = 30000;
const uint32_t TICK_MS = 100;
const uint32_t LED_FRAME_MS = 40;

LiquidCrystal_I2C lcd(0x27, 16, 2);
DHT dht(PIN_DHT, DHT11);
Adafruit_NeoPixel anillo(NUM_LEDS, PIN_LED, NEO_GRB + NEO_KHZ800);

Config cfgInicial;
Maquina maq(cfgInicial);
Red red;

float umbralCm = 8;
uint32_t intervaloLecturaMs = 30000;
uint32_t tMuestra = 0, tTick = 0, tLectura = 0, tReporte = 0, tLed = 0;
Fase faseAnterior = INACTIVO;

// ---------------- Buzzer (patrones sin bloquear) ----------------
struct Nota { uint16_t hz, ms; };
const Nota P_CORTO[]   = {{1500, 120}};
const Nota P_LARGO[]   = {{1000, 600}};
const Nota P_MELODIA[] = {{523, 200}, {659, 200}, {784, 200}, {1047, 400}};
const Nota P_ALERTA[]  = {{2000, 150}, {0, 90}, {2000, 150}};
const Nota* patron = nullptr;
uint8_t nNotas = 0, iNota = 0;
uint32_t finNota = 0;

#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
void buzzerInit() { ledcAttach(PIN_BUZZER, 2000, 10); }
void tono(int hz) { ledcWriteTone(PIN_BUZZER, hz); }
#else
void buzzerInit() { ledcSetup(0, 2000, 10); ledcAttachPin(PIN_BUZZER, 0); }
void tono(int hz) { ledcWriteTone(0, hz); }
#endif

void tocar(const char* p) {
  if (!strcmp(p, "largo")) { patron = P_LARGO; nNotas = 1; }
  else if (!strcmp(p, "melodia")) { patron = P_MELODIA; nNotas = 4; }
  else if (!strcmp(p, "alerta")) { patron = P_ALERTA; nNotas = 3; }
  else { patron = P_CORTO; nNotas = 1; }
  iNota = 0;
  tono(patron[0].hz);
  finNota = millis() + patron[0].ms;
}

void buzzerLoop(uint32_t ahora) {
  if (!patron || (int32_t)(ahora - finNota) < 0) return;
  if (++iNota >= nNotas) { tono(0); patron = nullptr; return; }
  tono(patron[iNota].hz);
  finNota = ahora + patron[iNota].ms;
}

// ---------------- Anillo LED ----------------
char ledModo[17] = "off";
uint32_t ledColor = 0;     // 0 = color por defecto (ámbar)

uint32_t colorDeHex(const char* hex) {
  if (!hex || !hex[0]) return 0;
  return (uint32_t)strtoul(hex + 1, nullptr, 16);
}

void llenar(uint32_t c) { for (int i = 0; i < NUM_LEDS; i++) anillo.setPixelColor(i, c); }

void renderLed(uint32_t ahora) {
  const uint32_t AMBAR = anillo.Color(255, 110, 0), ROJO = anillo.Color(255, 0, 0);
  uint32_t color = ledColor ? ledColor : AMBAR;
  Snapshot s = maq.snapshot();
  anillo.clear();
  if (!strcmp(ledModo, "on")) {
    if (!ledColor && s.fase == ENFOQUE && s.totalMs > 0) {
      // Reloj: los LED se encienden uno a uno conforme avanza el bloque de enfoque.
      int32_t transcurrido = s.totalMs - s.restanteMs;
      int encendidos = 1 + (int)((int64_t)transcurrido * NUM_LEDS / s.totalMs);
      for (int i = 0; i < min(encendidos, NUM_LEDS); i++) anillo.setPixelColor(i, AMBAR);
    } else {
      llenar(color);
    }
  } else if (!strcmp(ledModo, "parpadeo")) {
    if ((ahora / 500) % 2) llenar(color);
  } else if (!strcmp(ledModo, "parpadeo_rapido")) {
    if ((ahora / 250) % 2) llenar(ROJO);
  } else if (!strcmp(ledModo, "lento")) {
    // Respiración verde, periodo 3 s.
    float f = (sinf(2.0f * PI * (ahora % 3000) / 3000.0f) + 1.0f) / 2.0f;
    llenar(anillo.Color(0, (uint8_t)(15 + 200 * f), (uint8_t)(6 + 60 * f)));
  }
  anillo.show();
}

// ---------------- LCD ----------------
// El HD44780 no tiene acentos: se aproximan a ASCII.
void aAscii(const char* in, char* out, size_t tam) {
  size_t j = 0;
  for (size_t i = 0; in[i] && j < tam - 1; i++) {
    unsigned char c = in[i];
    if (c < 0x80) { out[j++] = c; continue; }
    if (c == 0xC3 && in[i + 1]) {
      unsigned char d = in[++i];
      const char* m = "AAAAAAACEEEEIIIIDNOOOOOxOUUUUYPsaaaaaaaceeeeiiiidnooooo/ouuuuypy";
      out[j++] = (d >= 0x80 && d <= 0xBF) ? m[d - 0x80] : '?';
    } else if (c == 0xC2 && in[i + 1]) {
      i++;                                   // ¡ ¿ y otros: se omiten
    } else {
      out[j++] = '?';
      while ((in[i + 1] & 0xC0) == 0x80) i++;
    }
  }
  out[j] = '\0';
}

void escribirLcd(const char* l1, const char* l2) {
  char a[17], b[17], linea[17];
  aAscii(l1, a, sizeof a);
  aAscii(l2, b, sizeof b);
  snprintf(linea, sizeof linea, "%-16s", a); lcd.setCursor(0, 0); lcd.print(linea);
  snprintf(linea, sizeof linea, "%-16s", b); lcd.setCursor(0, 1); lcd.print(linea);
}

// ---------------- Sensores ----------------
float medirCm() {
  digitalWrite(PIN_TRIG, LOW);  delayMicroseconds(2);
  digitalWrite(PIN_TRIG, HIGH); delayMicroseconds(10);
  digitalWrite(PIN_TRIG, LOW);
  unsigned long d = pulseIn(PIN_ECHO, HIGH, 25000UL);   // ~4 m máx.
  return d ? d * 0.0343f / 2.0f : -1;                   // -1 = sin eco = celular fuera
}

int leerLuzRaw() {
  long s = 0;
  for (int i = 0; i < 8; i++) { s += analogRead(PIN_LDR); delayMicroseconds(200); }
  return s / 8;
}

// ---------------- Acciones de la máquina → hardware y nube ----------------
String json(JsonDocument& d) { String s; serializeJson(d, s); return s; }

// Se llama al ENVIAR el reporte (red.h), así segundos_restantes coincide con el now() del servidor.
String cuerpoReporte() {
  Snapshot s = maq.snapshot();
  JsonDocument d;
  d["p_dispositivo"] = DISPOSITIVO_ID;
  d["p_fase"] = nombreFase(s.fase);
  d["p_sesion"] = "__SESION_ACTIVA__";
  d["p_segundos"] = s.segundosRestantes;
  d["p_presente"] = s.presente;
  d["p_levantamientos"] = s.levantamientos;
  return json(d);
}

void reportarEstado() { red.encolarRpc("reportar_estado", "{}", false, true); }

void cargarConfig();

void ejecutar(uint8_t n) {
  for (uint8_t i = 0; i < n; i++) {
    const Accion& a = maq.accion(i);
    switch (a.tipo) {
      case A_INICIAR_SESION:
        red.encolarRpc("iniciar_sesion", "{\"p_dispositivo\":\"" DISPOSITIVO_ID "\"}", true);
        break;
      case A_FINALIZAR_SESION: {
        JsonDocument d;
        d["p_sesion"] = "__SESION__";
        d["p_estado"] = a.s1;
        d["p_segundos"] = a.n1;
        d["p_levantamientos"] = a.n2;
        red.encolarRpc("finalizar_sesion", json(d));
        Serial.printf("[FASE] sesión %s: %d s enfocados, %d levantamientos\n", a.s1, (int)a.n1, (int)a.n2);
        break;
      }
      case A_REPORTAR: reportarEstado(); break;
      case A_EVENTO: {
        JsonDocument d;
        d["dispositivo_id"] = DISPOSITIVO_ID;
        d["sesion_id"] = "__SESION_ACTIVA__";
        d["actuador"] = a.s1;
        d["accion"] = a.s2;
        d["valor"] = a.s3;
        red.encolarInsert("evento_actuador", json(d));
        break;
      }
      case A_BUZZER: tocar(a.s1); break;
      case A_LED:
        strncpy(ledModo, a.s1, sizeof ledModo - 1);
        ledColor = colorDeHex(a.s2);
        break;
      case A_LCD: escribirLcd(a.s1, a.s2); break;
      case A_MARCAR: {
        JsonDocument d;
        d["p_id"] = a.id;
        d["p_estado"] = a.s1;
        d["p_resultado"] = a.s3;
        red.encolarRpc("marcar_comando", json(d));
        Serial.printf("[CMD] %lld %s (%s)\n", (long long)a.id, a.s1, a.s3);
        break;
      }
      case A_RECARGAR: cargarConfig(); break;
    }
  }
  Fase f = maq.snapshot().fase;
  red.faseActiva = (f == ENFOQUE || f == ALERTA);
  if (f != faseAnterior) {
    Serial.printf("[FASE] %s -> %s\n", nombreFase(faseAnterior), nombreFase(f));
    faseAnterior = f;
  }
}

void aplicarConfig(JsonObjectConst o) {
  umbralCm = o["umbral_distancia_cm"] | umbralCm;
  intervaloLecturaMs = (uint32_t)(o["intervalo_lectura_s"] | (int)(intervaloLecturaMs / 1000)) * 1000;
  Config c = maq.configuracion();
  c.duracion_enfoque_min = o["duracion_enfoque_min"] | (int)c.duracion_enfoque_min;
  c.duracion_descanso_min = o["duracion_descanso_min"] | (int)c.duracion_descanso_min;
  c.modo_silencioso = o["modo_silencioso"] | c.modo_silencioso;
  ejecutar(maq.config(c));
  Serial.printf("[CFG] enfoque=%d min, descanso=%d min, umbral=%.1f cm, lecturas cada %lu s, silencioso=%s\n",
    c.duracion_enfoque_min, c.duracion_descanso_min, umbralCm, (unsigned long)(intervaloLecturaMs / 1000),
    c.modo_silencioso ? "si" : "no");
}

void cargarConfig() {
  JsonDocument doc;
  if (red.leerConfig(doc)) aplicarConfig(doc[0]);
  else Serial.println("[CFG] no se pudo leer; se mantiene la configuración actual");
}

void alComando(const Comando& c) { ejecutar(maq.comando(c, millis())); }
void alConfig(JsonObjectConst o) { aplicarConfig(o); }
void alSesion(int64_t id) { ejecutar(maq.sesionIniciada(id)); }
void alUnido() { cargarConfig(); }   // re-lee la configuración en cada (re)conexión

void guardarLectura(float cm) {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  int raw = leerLuzRaw();
  int pct = constrain(map(raw, LUZ_MIN_RAW, LUZ_MAX_RAW, 0, 100), 0, 100);
  JsonDocument d;
  d["dispositivo_id"] = DISPOSITIVO_ID;
  d["sesion_id"] = "__SESION_ACTIVA__";
  if (cm > 0) d["distancia_cm"] = roundf(cm * 10) / 10; else d["distancia_cm"] = nullptr;
  d["celular_presente"] = maq.snapshot().presente;
  if (!isnan(t)) d["temperatura_c"] = roundf(t * 10) / 10; else d["temperatura_c"] = nullptr;
  if (!isnan(h)) d["humedad_pct"] = roundf(h); else d["humedad_pct"] = nullptr;
  d["luz_raw"] = raw;
  d["luz_pct"] = pct;
  red.encolarInsert("lectura", json(d));
  Serial.printf("[SENSORES] dist=%.1f cm  temp=%s  hum=%s  luz=%d (%d %%)  cola=%u  ws=%s\n",
    cm, isnan(t) ? "ERROR" : String(t, 1).c_str(), isnan(h) ? "ERROR" : String(h, 0).c_str(),
    raw, pct, red.pendientes(), red.unido() ? "unido" : "no");
}

// ---------------- Programa ----------------
float ultimaDistancia = -1;

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("\n=== OVERDRIVE " DISPOSITIVO_ID " ===");
  pinMode(PIN_TRIG, OUTPUT); pinMode(PIN_ECHO, INPUT);
  digitalWrite(PIN_TRIG, LOW);
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_LDR, ADC_11db);
  Wire.begin(PIN_SDA, PIN_SCL);
  lcd.init(); lcd.backlight();
  escribirLcd("OVERDRIVE", "Conectando WiFi");
  dht.begin();
  buzzerInit();
  anillo.begin(); anillo.setBrightness(60); anillo.clear(); anillo.show();

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.printf("[WiFi] Conectando a \"%s\"", WIFI_SSID);
  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 20000) { delay(500); Serial.print("."); }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("\n[WiFi] OK  IP=%s  señal=%d dBm\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());
  } else {
    Serial.println("\n[WiFi] FALLÓ. Revisa nombre/contraseña y que la red sea de 2.4 GHz. Se reintentará.");
    escribirLcd("OVERDRIVE", "Sin WiFi");
  }

  red.begin(alComando, alConfig, alSesion, alUnido, cuerpoReporte);
  cargarConfig();
  tocar("corto");
  reportarEstado();
  ejecutar(maq.tick(millis()));
}

void loop() {
  // Sin peticiones HTTP mientras suena un patrón: el tono no se queda pegado.
  red.loop(millis(), patron == nullptr);
  uint32_t ahora = millis();          // un solo reloj por vuelta, tomado después de la red
  buzzerLoop(ahora);

  if (ahora - tMuestra >= MUESTREO_PRESENCIA_MS) {
    tMuestra = ahora;
    ultimaDistancia = medirCm();
    ahora = millis();
    ejecutar(maq.distancia(ultimaDistancia, umbralCm, ahora));
  }
  if (ahora - tTick >= TICK_MS) {
    tTick = ahora;
    ejecutar(maq.tick(ahora));
  }
  if (ahora - tLectura >= intervaloLecturaMs) {
    tLectura = ahora;
    guardarLectura(ultimaDistancia);
  }
  if (ahora - tReporte >= LATIDO_ESTADO_MS) {
    tReporte = ahora;
    reportarEstado();
  }
  if (ahora - tLed >= LED_FRAME_MS) {
    tLed = ahora;
    renderLed(ahora);
  }
}
