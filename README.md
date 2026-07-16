# NFC LoRaWAN Reader — EM300-DI-915M

App standalone (Expo/React Native) para leer por NFC los sensores Milesight EM300-DI-915M
en terreno y armar el CSV de carga masiva para el gateway Milesight UG67, sin depender del
enlace LoRaWAN ni de registrar cada sensor a mano en la web del gateway.

Para el detalle completo de avances, hallazgos técnicos y pendientes ver [PROGRESS.md](PROGRESS.md).

## Qué hace hoy

- **Login** con usuario/contraseña de fábrica (`admin` / `xiriox3000`, cambiables desde la
  app) — la sesión queda guardada, no pide login en cada apertura.
- Lee el tag NFC (Mifare Ultralight) de cada sensor y detecta automáticamente **Dev EUI** y
  **SN**.
- **Plantillas**: se configuran una vez (Device Name con numeración automática, Description,
  Device-Profile, Application, Payload Codec, fPort, App Key) y cada lectura NFC arma la fila
  del sensor sola. Se pueden **exportar/importar** entre celulares por archivo JSON: por
  selector de archivos, pegando el JSON a mano, o recibiéndolas por "Compartir" desde Drive
  u otra app (recomendado en celulares con el selector de archivos limitado — ver
  PROGRESS.md).
- **Escaneo continuo**: lee varios sensores seguidos sin tocar el botón entre uno y otro.
- Historial local persistente y editable, con detección de sensores duplicados (por EUI) y
  borrado individual.
- Genera App Keys aleatorias (todas, o solo las seleccionadas).
- Exporta el historial a un CSV 100% compatible con "Bulk Import" del gateway UG67 (probado
  en terreno: agrega dispositivos sin borrar los existentes).
- Colores personalizables (menú ☰ → Personalizar colores): combinaciones predefinidas o
  selector libre, con reset a los valores de fábrica.

La app **no escribe nada en el sensor** — solo lee. La grabación del sensor (template,
frecuencia, etc.) se sigue haciendo con Milesight ToolBox; esta app solo lee el Dev EUI real
y arma el resto de la fila con la plantilla activa.

## Instalación en tu celular (Android)

Expo Go **no sirve** para esto porque NFC (y ahora también importar archivos) requiere
módulos nativos. Dos formas de compilar:

### Build local (recomendado si tenés el celular a mano)

```bash
npm install --ignore-scripts
npx expo run:android --device
```

Compila e instala directo al celular por USB (requiere JDK 17 + Android SDK — ver
[PROGRESS.md](PROGRESS.md#entorno-de-desarrollo-2026-07-15)). Una vez instalado el dev-client,
los cambios de JS se ven al instante con:

```bash
npx expo start --dev-client
```

### Build en la nube (sin Android Studio/SDK local)

```bash
npm install --ignore-scripts
npx eas-cli login
npx eas-cli build --platform android --profile preview
```

Da un link para descargar el `.apk` (~10-15 min de build). Se instala como cualquier app
normal (hay que permitir "instalar apps de fuentes desconocidas" la primera vez).

## Estructura del proyecto

```
nfc-lorawan-reader/
├── App.js
├── app.json
├── auth.js
├── theme.js
├── package.json
├── assets/
│   └── xiriox-logo.png
├── components/
│   ├── HueSlider.js
│   └── PasswordField.js
├── screens/
│   ├── LoginScreen.js
│   └── NfcReaderScreen.js   # toda la UI: lectura, plantillas, historial, export/import
└── services/
    └── nfcService.js        # lectura NFC, parseo EUI/SN, generación de App Key
```

## Cómo continuar en otro PC

Todo el progreso vive en GitHub: `https://github.com/rscorfury/nfc-lorawan-reader`
(rama `main`).

```bash
git clone https://github.com/rscorfury/nfc-lorawan-reader.git
cd nfc-lorawan-reader
npm install --ignore-scripts
```

Después seguí cualquiera de las dos formas de compilar de arriba.

## Notas técnicas relevantes

- El chip NFC del sensor es Mifare Ultralight, no NDEF — se usa `NfcTech.MifareUltralight`.
- El postinstall de una dependencia falla local y en EAS si no se usa `--ignore-scripts` /
  `.npmrc` con `ignore-scripts=true`.
- El Dev EUI no vive en texto plano en el tag; se deriva con la fórmula documentada en
  PROGRESS.md (`24E124` + parte del SN) cuando no se encuentra en binario crudo.
