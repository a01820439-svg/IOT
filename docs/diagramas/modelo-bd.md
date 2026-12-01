# OVERDRIVE — Modelo de base de datos

Generado del esquema real de Supabase (proyecto `hryuetvttmewvnkqkedi`, esquema `public`) el 2026-12-01.

```mermaid
erDiagram
    usuario ||--o{ dispositivo : "posee"
    dispositivo ||--|| configuracion : "se configura con"
    dispositivo ||--|| estado_dispositivo : "reporta en vivo"
    dispositivo ||--o{ sesion : "registra"
    dispositivo ||--o{ lectura : "mide"
    dispositivo ||--o{ evento_actuador : "acciona"
    dispositivo ||--o{ comando : "recibe"
    sesion ||--o{ lectura : "agrupa"
    sesion ||--o{ evento_actuador : "agrupa"
    sesion |o--o| estado_dispositivo : "sesión actual"

    usuario {
        uuid id PK
        text nombre
        text correo "único"
        timestamptz creado_en
    }
    dispositivo {
        text id PK "OVERDRIVE-01"
        uuid usuario_id FK
        text nombre
        text ubicacion
        text version_firmware
        timestamptz ultima_conexion "trigger al insertar lectura"
        timestamptz creado_en
    }
    configuracion {
        text dispositivo_id PK, FK
        int2 duracion_enfoque_min "1-120"
        int2 duracion_descanso_min "1-60"
        float4 umbral_distancia_cm "2-50"
        int2 luz_minima_pct "0-100"
        float4 temp_maxima_c "10-50"
        bool modo_silencioso
        int2 intervalo_lectura_s "5-600"
        timestamptz actualizado_en
    }
    estado_dispositivo {
        text dispositivo_id PK, FK
        fase_dispositivo fase
        int8 sesion_id FK
        int4 segundos_restantes
        bool celular_presente
        int2 levantamientos
        timestamptz actualizado_en "sellado por el servidor"
    }
    sesion {
        int8 id PK
        text dispositivo_id FK
        timestamptz inicio
        timestamptz fin
        int2 duracion_planeada_min
        int4 segundos_enfocados
        int2 levantamientos
        estado_sesion estado
    }
    lectura {
        int8 id PK
        text dispositivo_id FK
        int8 sesion_id FK
        timestamptz registrado_en
        float4 distancia_cm "HC-SR04"
        bool celular_presente
        float4 temperatura_c "DHT11"
        float4 humedad_pct "DHT11"
        int2 luz_raw "LDR 0-4095"
        int2 luz_pct
    }
    evento_actuador {
        int8 id PK
        text dispositivo_id FK
        int8 sesion_id FK
        tipo_actuador actuador
        text accion
        text valor
        timestamptz registrado_en
    }
    comando {
        int8 id PK
        text dispositivo_id FK
        tipo_comando tipo
        jsonb parametros
        estado_comando estado
        uuid creado_por "auth.uid()"
        timestamptz creado_en
        timestamptz ejecutado_en
        text resultado
    }
```

## Tipos enumerados

| Tipo | Valores |
|---|---|
| `estado_sesion` | `en_curso`, `completada`, `abandonada` |
| `tipo_actuador` | `lcd`, `buzzer`, `led` |
| `fase_dispositivo` | `inactivo`, `enfoque`, `descanso`, `alerta` |
| `tipo_comando` | `iniciar`, `detener`, `sonar_buzzer`, `mensaje_lcd`, `led`, `recargar_config` |
| `estado_comando` | `pendiente`, `ejecutado`, `rechazado` |

## Funciones (RPC) y trigger

| Función | Quién la usa | Qué hace |
|---|---|---|
| `iniciar_sesion(p_dispositivo)` | ESP32 | Cierra como `abandonada` cualquier sesión `en_curso` y abre una nueva con la duración de `configuracion`. Devuelve el id. |
| `finalizar_sesion(p_sesion, p_estado, p_segundos, p_levantamientos)` | ESP32 | Cierra la sesión con el resultado. |
| `reportar_estado(...)` | ESP32 | Upsert de `estado_dispositivo` con `actualizado_en = now()` (reloj del servidor). |
| `marcar_comando(p_id, p_estado, p_resultado)` | ESP32 | Pasa un comando de `pendiente` a `ejecutado`/`rechazado`. Solo una vez. |
| trigger `lectura_marca_conexion` | automático | Cada lectura actualiza `dispositivo.ultima_conexion`. |

## Vistas (indicadores del dashboard)

`v_enfoque_diario`, `v_resumen_sesiones`, `v_racha`, `v_ambiente_sesion`, `v_enfoque_por_hora` y `v_estado_dispositivo`. Todas usan `security_invoker`, así que respetan el RLS de quien consulta.

## Seguridad (RLS)

| Rol | Puede |
|---|---|
| `anon` (ESP32, llave publicable) | Leer `configuracion` y `comando`. Insertar `lectura` y `evento_actuador`. Ejecutar las 4 funciones. |
| `authenticated` (dashboard con login) | Leer todas las tablas y vistas. Insertar `comando`. Actualizar `configuracion`. |
