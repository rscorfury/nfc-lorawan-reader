# Avances — NFC LoRaWAN Reader (Milesight EM300-DI-915M)

**Versión actual: `v1.3.0`** (ver [Versionado](#versionado--cómo-volver-atrás) más abajo).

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

### Nuevo, confirmado en terreno (2026-07-15, probado en vivo con ToolBox + esta app)
- **Plantillas de sensores**: se puede crear, editar, activar y eliminar una o varias
  plantillas con los mismos campos que pide la web del gateway (Device Name — prefijo +
  número que nunca se repite —, Description, Device-Profile, Application, Payload Codec,
  fPort, Application Key). La idea: trabajar en paralelo con Milesight ToolBox — ToolBox
  graba el sensor (con su propio template guardado ahí), y esta app solo lee el Dev EUI real
  del sensor y arma el resto de la fila del CSV a partir de la plantilla activa. La app
  **no escribe nada en el sensor**.
- Confirmado contra una plantilla real exportada de ToolBox
  (`Sensores-blumar-planta-frio.json`, campo `applicationKey`) que la App Key de fábrica es
  la misma constante ya documentada por Milesight: `5572404C696E6B4C6F52613230313823`. Por
  eso las plantillas nuevas la traen prellenada por defecto (editable).
- Con una plantilla activa, cada lectura NFC sugiere automáticamente el siguiente Device
  Name (prefijo + contador, ej. `EM300-DI-915M0`, `EM300-DI-915M1`...) y precarga
  Description/Device-Profile/Application/Payload Codec/fPort/App Key de la plantilla.
- **Escaneo continuo**: interruptor + botón que arma la lectura NFC en loop (sin tocar el
  botón entre un sensor y el siguiente). Combinado con "Guardar automáticamente al leer",
  permite pasar varios sensores seguidos sin tocar la pantalla. Probado en terreno leyendo
  varios sensores en serie sin problemas.
- **Bug de Android resuelto**: al principio, cuando se usaba en paralelo con Milesight
  ToolBox (grabar con ToolBox, después leer con esta app), a veces aparecía el selector
  nativo de Android ("Selecciona una acción: ToolBox / Nueva etiqueta") en vez de que esta
  app leyera el tag directo, sobre todo del segundo sensor en adelante. Causa raíz
  encontrada con logcat: la librería NFC (`react-native-nfc-manager`) se auto-registra y
  se auto-da-de-baja (con 1 segundo de demora) en cada lectura si no hay una sesión ya
  registrada — ese apagado retrasado podía llegar justo mientras ya se esperaba el
  siguiente sensor, cediéndole el control a Android. Se probó también forzar el modo lector
  exclusivo (`isReaderModeEnabled: true`), pero en este equipo el propio Android tira
  `Reader mode Binder was never registered` (bug/limitación del NfcService del sistema, no
  de la app) y falla peor. Solución final: registrar la sesión NFC manualmente una sola vez
  al arrancar el escaneo (modo foreground dispatch normal, sin reader mode) y no soltarla
  hasta terminar la tanda — confirmado sin el selector de Android en una sesión completa de
  pruebas.
- Detección de sensor duplicado (mismo Dev EUI ya en el historial) se avisa con un texto
  simple en pantalla, sin diálogo que aceptar — no interrumpe el flujo de lectura en serie.
- Una lectura sin Dev EUI (falla de lectura/tag retirado muy rápido) ya **no se guarda**
  (ni automático ni manual) — antes se colaba como entrada sin forma de identificarla.
- Historial más compacto: cada sensor muestra solo Device Name + EUI, tocar para expandir
  el resto de los campos (editables) y ver el botón "Eliminar este sensor" (antes solo
  existía "Borrar todo").
- El export a CSV ahora exige también Dev EUI (antes solo pedía Device Name/Application/
  Device Profile) — evita exportar filas sin forma de identificar el sensor en el gateway.
- Payload Codec y fPort dejaron de ir fijos en el export CSV: ahora son parte de cada
  sensor (heredados de la plantilla, editables por sensor), con `EM300-DI`/`85` como
  respaldo si faltan.
- **Prueba real de carga masiva al gateway UG67, exitosa**: el botón "Bulk Import" de la
  web del gateway (Device → Bulk Import) **agrega dispositivos sin borrar los existentes**
  (se probó con 4 sensores ya cargados + 4 nuevos vía CSV de esta app — quedaron los 8).
  El CSV que exporta esta app es 100% compatible (`Success: 4`, sin errores). El botón
  "Template Download" de ese mismo diálogo es solo un ejemplo de formato (un dispositivo
  genérico), no un export del listado real — el gateway no tiene forma de exportar su
  listado real de dispositivos desde la web.
- Confirmado con un sensor real: tras el join OTAA, el gateway completa solo Device
  Address/Network Session Key/Application Session Key y los contadores de frame — no hay
  que llenarlos a mano, son resultado de la conexión, no un requisito previo.
- **"Device Status" (On/Off) de ToolBox no vive en la memoria NFC legible**: se comparó
  byte a byte el volcado completo (64 páginas) del mismo sensor en estado On vs Off — cero
  diferencias. Ese interruptor no se puede replicar escribiendo NFC (no hay página que
  tocar); debe ser un comando propietario de Milesight o un estado interno de firmware.
  Sigue siendo un paso manual en ToolBox después de grabar cada sensor con el template.

### Entorno de desarrollo (2026-07-15)
- Se armó build local (sin depender de la nube de Expo, mucho más rápido para iterar):
  JDK 17 (Temurin) + Android SDK (`C:\Android`, platform-tools + Android 34 + build-tools
  34.0.0) instalados en la PC de desarrollo. `npx expo run:android --device` compila e
  instala directo al celular por USB; con eso ya instalado, los cambios de JS se ven al
  instante conectando el dev-client a Metro (`npx expo start --dev-client`, IP de Tailscale
  o LAN) — no hace falta recompilar por cada cambio de código JS.
- Bug de Windows encontrado y resuelto: compilar con Gradle daba
  `AccessDeniedException` al mover archivos de caché, **solo dentro de la carpeta
  `Desktop`** — moviendo el proyecto a `C:\dev\nfc-lorawan-reader` se resolvió (probable
  interferencia de algún servicio de monitoreo/backup sobre esa carpeta puntual, no de
  Windows Defender ni de Acceso controlado a carpetas, ambos confirmados apagados).
  **Ojo**: por este motivo el proyecto activo para desarrollo vive en `C:\dev\nfc-lorawan-
  reader`, no en `Desktop\nfc-lorawan-reader` — hay que sincronizar manualmente los cambios
  entre las dos copias (o migrar del todo a `C:\dev` en algún momento) hasta que se
  resuelva o se decida un único directorio de trabajo.

### Confirmado en terreno (2026-07-13, vía captura de la interfaz del gateway)
- Application real: `Sensores de Planta Linea 0` (no `Sensores-lorawan-linea0`).
- Device Profile real: `ClassA-OTAA` (era una errata en las notas; no es `ClassA-OTTA`).
- Payload Codec: `EM300-DI`. fPort: `85`.
- Formato real de CSV de dispositivos del gateway (columnas y orden), rescatado como
  `UG67-20260710-1609-60.0.0.45-devices_example.csv` — usado para ajustar el export de la
  app (ver arriba).

### Pendiente / próximos pasos
- [x] ~~Probar la importación real del CSV exportado al gateway UG67~~ — **confirmado
      2026-07-15**: "Bulk Import" agrega sin borrar los existentes, el CSV de esta app
      importa sin errores. Ya no hace falta la API HTTP del gateway para esto (se investigó
      antes pero no es necesaria: el CSV manual alcanza).
- [ ] Confirmar la fórmula EUI = "24E124" + SN[1:11] con más sensores — en las pruebas de
      hoy coincidió en casi todos, pero no se descarta que otros modelos/lotes difieran.
- [ ] Investigar en qué página vive realmente la App Key (mismo método de comparar
      volcados que se usó para "Device Status" — ver arriba). Sigue pendiente porque no se
      hizo la prueba puntual para este campo. Ojo: "Device Status" resultó no vivir en la
      memoria NFC en absoluto (comando propietario o estado de firmware), así que no hay
      garantía de que la App Key sí sea escribible aunque se encuentre su página — hay que
      confirmarlo antes de intentar escribir nada.
- [ ] Recordatorio de procedimiento (no es un bug de la app): después de grabar un sensor
      con el template en ToolBox, activar manualmente "Device Status" a On — no queda
      activado solo, y no hay forma de automatizarlo desde esta app (ver hallazgo arriba).
- [ ] Configuración de red del gateway ya confirmada: servidor embebido (Embedded Network
      Server) habilitado, NetID `010203`, Channel Plan `AU915` canales 8-15.
- [ ] Decidir un único directorio de trabajo (hoy hay dos copias: `Desktop\nfc-lorawan-
      reader` y `C:\dev\nfc-lorawan-reader`) y comitear/subir a GitHub los cambios de hoy
      (plantillas, escaneo continuo, fixes) — todavía no se subió nada de esta sesión.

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
- `v1.3.0` — sistema de plantillas (Device Name autoincremental, Description, Device-Profile,
  Application, Payload Codec, fPort, App Key); escaneo continuo; historial compacto con
  eliminar sensor individual; export CSV exige Dev EUI; fix de conflicto NFC con Milesight
  ToolBox; confirmada en terreno la carga masiva al gateway UG67 (agrega sin borrar).

## Notas técnicas relevantes

- El chip NFC del sensor es Mifare Ultralight, no NDEF — hay que usar
  `NfcTech.MifareUltralight` en vez de `NfcTech.Ndef`.
- El postinstall de una dependencia (relacionado a `react-native-builder-bob`, ejecuta
  `bob build`) falla tanto localmente como en el build de EAS si no se usa
  `--ignore-scripts` / `.npmrc` con `ignore-scripts=true`.
- Expo Go no sirve para esta app — requiere development build (`expo-dev-client`) porque usa
  módulos nativos (NFC).
