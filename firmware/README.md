# OVERDRIVE firmware (ESP32 Dev Module)

## Wiring

| Part | Part pin | ESP32 |
|---|---|---|
| LCD1602 + I2C adapter | VCC / GND / SDA / SCL | 5 V (VIN) / GND / **21** / **22** |
| Passive buzzer | + / − | **25** / GND |
| HC-SR04 | VCC / GND / Trig / Echo | 5 V / GND / **26** / Echo → 1 kΩ → **27**, plus 2 kΩ from 27 to GND |
| DHT11 (3-pin module) | + / S / − | 3.3 V / **4** / GND |
| LDR | one leg / other leg | 3.3 V / **34**, plus 10 kΩ from 34 to GND |
| Freenove 8 RGB LED Module (ring of 8 WS2812) | **IN** header: S / V / G | **13** / 5 V (VIN) / GND (leave **OUT** unconnected) |

The ring uses only the **IN** header. Its LED driver needs no resistor. If the colors flicker, add 330 Ω in series on S.

## Software

1. Arduino IDE: **Boards Manager → esp32 by Espressif** (tested on 4.0.0; 3.x also works). Board: **ESP32 Dev Module**.
2. **Library Manager:**
   - **WebSockets** by Markus Sattler (2.7.x)
   - **ArduinoJson** (7.x)
   - **LiquidCrystal I2C** (Frank de Brabander, 1.1.2)
   - **DHT sensor library** + **Adafruit Unified Sensor**
   - **Adafruit NeoPixel**
3. Copy `overdrive/secrets.example.h` to `overdrive/secrets.h` and fill in the Wi-Fi details (2.4 GHz network). `secrets.h` is in `.gitignore`. **Never commit it**, because the repo is public.
4. Open `overdrive/overdrive.ino` and upload. It takes about 96 % of the default partition. If you add code and it stops fitting, choose **Tools → Partition Scheme → Huge APP (3MB No OTA)**.

Compile check from the command line:

```
arduino-cli compile --fqbn esp32:esp32:esp32 firmware/overdrive
```

The session logic (`maquina.h`) has the same tests as the JS simulator, and they run on a PC:

```
g++ -std=c++17 -I firmware/test -I firmware/overdrive firmware/test/maquina_test.cpp -o maquina_test && ./maquina_test
```

## Bring-up checklist (Serial Monitor at 115200)

Do the steps in order. If an expected line doesn't appear, check the right-hand column before moving on.

| # | Do | Expected in Serial / on the hardware | If not |
|---|---|---|---|
| 1 | Power on | `=== OVERDRIVE OVERDRIVE-01 ===`. LCD shows `OVERDRIVE / Conectando WiFi` | Nothing on the LCD: turn the contrast pot. Try address `0x3F` in `lcd(0x27,…)`. |
| 2 | Wait | `[WiFi] OK  IP=…` | 2.4 GHz network? Is the password in `secrets.h` right? |
| 3 | Wait | `[BD] GET configuracion?… -> 200 OK`, then `[CFG] enfoque=25 min, …` | `-> 401`: wrong key. Empty response: `DISPOSITIVO_ID` doesn't exist in `dispositivo`/`configuracion`. |
| 4 | Wait | `[WS] conectado`, then `[WS] unido` | Wi-Fi or firewall issue. The board still works: commands arrive by catch-up every 5 s. |
| 5 | Wait 30 s | `[SENSORES] dist=… temp=… hum=… luz=…`. No `[BD] … lectura -> 4xx` lines | `temp=ERROR`: DHT wire on GPIO 4. `dist=-1.0` with no phone is normal. |
| 6 | Put the phone on the base | After about 5 s: `[FASE] inactivo -> enfoque`, `[BD] sesión N abierta`. LCD `ENFOQUE    24:59`. The first LED of the ring lights amber. | No change: check the distance with the phone on top. It must be ≤ the threshold (8 cm by default). |
| 7 | Lift the phone | `[FASE] enfoque -> alerta`. Buzzer beeps every 3 s. Ring flashes red. LCD `ALERTA` + `Cel:NO` | No sound: buzzer on GPIO 25, and is it passive? Is `modo_silencioso` off? |
| 8 | Put it back | `[FASE] alerta -> enfoque`. The countdown resumes. | |
| 8b | Leave the phone on for over 60 s | The LCD keeps counting down second by second. There's no `sesión completada` before the configured duration. | It completes instantly: report it. This was a fixed bug, and the board may have old firmware. |
| 9 | Dashboard → `sonar_buzzer` | `[CMD] recibido …`, then `[CMD] … ejecutado (buzzer corto)` within about 1 s | Arrives only after 5 s: the WebSocket isn't joined (check step 4). |
| 10 | Dashboard → `led` with a color | The whole ring turns that color for the given seconds | Nothing: S is on IN (not OUT)? V on 5 V? |
| 10b | Dashboard → `detener` with the phone on the base | `[FASE] … -> inactivo`, and it **stays** idle. No new `sesión N abierta` appears. | A new session starts by itself: old firmware (fixed bug). |
| 11 | Dashboard → change `duracion_enfoque_min` | `[CFG] enfoque=… min …`. Applies from the next session. | |

For a quick demo, set `duracion_enfoque_min = 1` and `duracion_descanso_min = 1` from the dashboard.
