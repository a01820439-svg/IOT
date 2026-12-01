// secrets.h — copia este archivo como secrets.h y llena tus datos.
// secrets.h está en .gitignore: NUNCA lo subas (el repositorio es público).
#pragma once

// Red WiFi de 2.4 GHz (el ESP32 no se conecta a redes de 5 GHz)
#define WIFI_SSID      "tu_red"
#define WIFI_PASSWORD  "tu_contraseña"

// Proyecto Supabase "OVERDRIVE". La llave publicable es pública por diseño:
// el RLS solo deja al dispositivo leer configuración/comandos, insertar
// lecturas/eventos y llamar sus funciones.
#define SUPABASE_HOST  "hryuetvttmewvnkqkedi.supabase.co"
#define SUPABASE_URL   "https://" SUPABASE_HOST
#define SUPABASE_KEY   "sb_publishable_QXP1siCpMxAqV8XqWfGszg_GI_nyP6W"

// Identificador de esta base en la tabla dispositivo
#define DISPOSITIVO_ID "OVERDRIVE-01"
