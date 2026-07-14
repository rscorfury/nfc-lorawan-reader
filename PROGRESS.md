# Avances — NFC LoRaWAN Reader (Milesight EM300-DI-915M)

**Versión actual: `v1.2.0`** (ver [Versionado](#versionado--cómo-volver-atrás) más abajo).

App Expo/React Native standalone para leer, registrar y preparar para importación masiva
sensores Milesight EM300-DI-915M vía NFC, sin depender del enlace LoRaWAN.

## Objetivo del proyecto

Reemplazar el proceso manual de registrar sensores uno por uno en la interfaz web del
gateway Milesight UG67-915M por un flujo de campo: leer cada sensor por NFC, armar un
historial local, y exportar un archivo listo para la carga masiva del gateway.

Parte de [oee-congelados-sv] (proyecto Blumar San Vicente).

## Estado actual

### Funciona
- Lectura NFC de sensores EM300-DI-915M vía tecnología Mifare Ultralight (no NDEF —
  confirmado que el chip no expone datos como NDEF estándar).
- Detección automática de **SN** (Serial Number): viene en texto ASCII plano dentro del
  volcado de páginas (páginas 8-14 aprox).
- Detección/derivación automática de **Dev EUI**: no está guardado en texto ni en binario
  crudo dentro de las páginas legibles (0-63) — las páginas 38-63 contienen datos que
  parecen protegidos/aleatorios. Se descubrió que Milesight deriva el EUI del SN con una
  fórmula fija: `EUI = "24E124" + SN[1:11]`. Confirmado con 1 sensor real
  (SN `6136056245F54308` → EUI `24E124136056245F`). **Pendiente confirmar con más
  sensores** antes de confiar 100% en la fórmula.
- Historial local persistente (AsyncStorage) con: EUI, SN, App Key, Device Name, Application,
  Device Profile, nota.
- Textbox de **Device Name** editable (tanto al leer un sensor como después, desde el
  historial), prellenado con sugerencia `EM300-DI_<SN>`.
- Detección de sensores duplicados al guardar (por EUI o SN) — avisa en vez de duplicar.
- Generación de App Key aleatoria (16 bytes), aplicable a todos los sensores del historial
  o solo a los seleccionados. Casilla "Seleccionar todos" que marca de una vez todo el
  historial (además de poder seleccionar sensor por sensor) para asignarles una App Key
  distinta a cada uno en un solo paso.
- Interruptor para auto-generar App Key inmediatamente al leer cada sensor (sin paso extra
  después).
- Barra de progreso (0-100%) durante la lectura NFC, debajo del botón "Acercar y leer
  sensor" — no bloquea la pantalla, solo indica cuántas de las 64 páginas se han leído.
- Exportación a CSV con el formato real usado por el gateway UG67, verificado contra un CSV
  exportado directo del gateway (`UG67-...-devices_example.csv`):
  `name,description,deveui,deviceprofile,application,payloadcodec,fport,appkey,devaddr,nwkskey,appskey`.
  `payloadcodec` (`EM300-DI`) y `fport` (`85`) van fijos — confirmados contra un sensor real
  ya registrado en el gateway. `devaddr`/`nwkskey`/`appskey` quedan vacíos (se completan
  solos al hacer join OTAA).
- El CSV se comparte vía el selector nativo de Android (compatible con guardar directo en
  Google Drive).

### Confirmado en terreno (2026-07-13, vía captura de la interfaz del gateway)
- Application real: `Sensores de Planta Linea 0` (no `Sensores-lorawan-linea0`).
- Device Profile real: `ClassA-OTAA` (era una errata en las notas; no es `ClassA-OTTA`).
- Payload Codec: `EM300-DI`. fPort: `85`.
- Formato real de CSV de dispositivos del gateway (columnas y orden), rescatado como
  `UG67-20260710-1609-60.0.0.45-devices_example.csv` — usado para ajustar el export de la
  app (ver arriba).

### Pendiente / próximos pasos
- [ ] Confirmar la fórmula EUI = "24E124" + SN[1:11] con 2-3 sensores más.
- [ ] Probar la importación real del CSV exportado (con el nuevo formato de columnas) contra
      el gateway UG67 y ajustar si hace falta.
- [ ] Investigar en qué página vive realmente la App Key, para eventualmente poder escribirla
      directo desde la app en vez de depender de Milesight ToolBox App. Se quitó de la app
      (a pedido del usuario) el modo experimental de escritura NFC a ciegas — no era seguro
      ni útil sin saber primero la página exacta. Esta investigación debe hacerse comparando
      volcados de lectura (esta app) contra Milesight ToolBox App, no escribiendo a ciegas.
- [ ] Configuración de red del gateway ya confirmada: servidor embebido (Embedded Network
      Server) habilitado, NetID `010203`, Channel Plan `AU915` canales 8-15.

## Estructura del proyecto

```
nfc-lorawan-reader/
├── App.js
├── app.json          # incluye projectId real de EAS
├── package.json
├── .npmrc            # ignore-scripts=true (necesario por un postinstall roto de una dependencia)
├── screens/
│   └── NfcReaderScreen.js
└── services/
    └── nfcService.js # lectura/escritura NFC, parseo EUI/SN, generación de App Key
```

## Cómo compilar

```bash
npm install --ignore-scripts
npx eas-cli login
npx eas-cli build --platform android --profile preview
```

Genera un APK instalable directo (sin necesidad de Android Studio) vía build en la nube de
Expo. El QR/link de descarga aparece al final del build.

## Cómo continuar en otro PC

Todo el progreso (código, este archivo, `eas.json`) vive en GitHub:
`https://github.com/rscorfury/nfc-lorawan-reader`. Para retomar en otra máquina:

```bash
git clone https://github.com/rscorfury/nfc-lorawan-reader.git
cd nfc-lorawan-reader
npm install --ignore-scripts
npx eas-cli login          # mismo usuario: rscorfury
npx eas-cli build --platform android --profile preview
```

Requiere tener Node.js y git instalados en el PC nuevo. Si el repo es privado, GitHub pedirá
autenticación (token de acceso personal por HTTPS, o una key SSH ya asociada a la cuenta).

## Versionado / cómo volver atrás

Cada avance importante se sube como commit a `main` y, cuando queda confirmado que funciona,
se marca con un **git tag** de versión (`vX.Y.Z`, en `package.json` y `app.json`). Para volver
a un estado anterior si algo falla:

```bash
git tag                        # lista las versiones marcadas
git checkout v1.0.0             # vuelve al código de esa versión (detached HEAD)
```

Historial de versiones:
- `v1.0.0` — estructura inicial del proyecto (lectura NFC, historial, export CSV básico).
- `v1.1.0` — Device Name editable + CSV alineado al formato real exportado del gateway UG67 +
  datos de Application/Device Profile/Payload Codec/fPort confirmados en terreno.
- `v1.2.0` — se quitó la sección "Escritura NFC" (modo experimental, no era seguro escribir a
  ciegas); checkbox "Seleccionar todos" para generar App Keys a todo el historial de un toque;
  barra de progreso (0-100%) durante la lectura NFC.

## Notas técnicas relevantes

- El chip NFC del sensor es Mifare Ultralight, no NDEF — hay que usar
  `NfcTech.MifareUltralight` en vez de `NfcTech.Ndef`.
- El postinstall de una dependencia (relacionado a `react-native-builder-bob`, ejecuta
  `bob build`) falla tanto localmente como en el build de EAS si no se usa
  `--ignore-scripts` / `.npmrc` con `ignore-scripts=true`.
- Expo Go no sirve para esta app — requiere development build (`expo-dev-client`) porque usa
  módulos nativos (NFC).
