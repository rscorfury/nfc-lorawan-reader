# NFC LoRaWAN Reader — EM300-DI-915M

App standalone (Expo/React Native) para leer por NFC los sensores Milesight EM300-DI-915M
en terreno, sin depender del enlace LoRaWAN.

## ⚠️ Qué SÍ y qué NO hace hoy

- **SÍ** detecta el tag NFC del sensor y muestra el volcado hexadecimal crudo de cada record.
- **SÍ** guarda un historial local (con nota de línea/ubicación/técnico) en el celular.
- **NO** interpreta todavía el significado de cada byte (estado del DI, batería, etc.) — el
  protocolo NFC de Milesight es propietario y no está documentado públicamente. Esa parte
  hay que construirla comparando el volcado hex de esta app contra lo que muestra la app
  oficial **Milesight ToolBox** (Google Play) en el mismo instante.

## Instalación en tu celular (Android)

Expo Go **no sirve** para esto porque NFC requiere un módulo nativo. Pasos:

```bash
# 1. Instalar dependencias
cd nfc-lorawan-reader
npm install

# 2. Iniciar sesión en Expo (crea cuenta gratis en expo.dev si no tienes)
npx eas login

# 3. Vincular el proyecto a tu cuenta (genera un projectId real, reemplaza el placeholder en app.json)
npx eas init

# 4. Compilar un APK instalable directamente en tu celular (build en la nube de Expo, gratis)
npx eas build --platform android --profile preview
```

El comando anterior te da un link para descargar el `.apk` una vez termine el build (demora
~10-15 min). Lo abres desde el celular (necesitas permitir "instalar apps de fuentes
desconocidas" la primera vez) y queda instalada como cualquier app normal — no necesitas
cable ni Android Studio.

Si prefieres compilar localmente con Android Studio instalado, `npx expo run:android` con el
celular conectado por USB también funciona.

## Flujo recomendado para descifrar el protocolo

1. Abre Milesight ToolBox App y anota el estado actual del sensor (DI abierto/cerrado, %
   batería, etc.).
2. Inmediatamente después, lee el mismo sensor con esta app y guarda el volcado hex.
3. Cambia el estado del DI físicamente (abre/cierra el contacto) y repite — comparando qué
   bytes cambiaron entre una lectura y otra vas a poder aislar qué posición corresponde al
   estado del DI, cuál a la batería, etc.
4. Una vez identificados los offsets, se agrega la lógica de parseo en
   `services/nfcService.js` (función `readTagOnce`) para que la app empiece a mostrar los
   valores ya interpretados en vez del hex crudo.

## Próximo paso natural

Si quieres, en la siguiente iteración conecto el botón "Guardar" para que en vez de (o además
de) guardar localmente, mande la lectura directo al backend de Xiriox (`historial_asistencias`
o una tabla nueva), asociada a la OT/línea correspondiente — así queda trazabilidad real del
recorrido de verificación en terreno.
