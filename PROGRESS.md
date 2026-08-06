# Avances — NFC LoRaWAN Reader (Milesight EM300-DI-915M)

**Versión actual: `v1.4.0`** (ver [Versionado](#versionado--cómo-volver-atrás) más abajo).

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

### Nuevo (2026-07-16): login, exportar/importar plantillas, personalización visual
- **Pantalla de login** (`screens/LoginScreen.js`): usuario/contraseña de fábrica
  `admin` / `xiriox3000`, guardados en AsyncStorage (`auth.js`, clave `nfc_auth_credentials`).
  La sesión queda guardada (`App.js`, clave `nfc_auth_session`) — no vuelve a pedir login en
  cada apertura, solo al cerrar sesión explícitamente. Campos de contraseña con botón de
  "ojo" (mostrar/ocultar, ícono `Ionicons eye-outline`/`eye-off-outline`, no emoji) y teclado
  en minúsculas fijas (`autoCapitalize="none"`). Cambiar usuario/contraseña pide la
  contraseña actual como confirmación (tanto desde el login como, ahora, desde el menú ☰ de
  la pantalla principal sin tener que cerrar sesión). Link "Restablecer a valores de fábrica"
  para recuperar acceso si se olvida una contraseña personalizada — el cartel de
  confirmación **no** muestra la contraseña en pantalla.
- **Exportar/Importar plantillas** (JSON) para llevarlas de un celular a otro sin volver a
  tipear todo:
  - Exportar: botón que comparte un `.json` con todas las plantillas vía el selector nativo
    de Android (Drive, WhatsApp, etc.) — usa `expo-file-system` + `expo-sharing`, sin
    dependencias nuevas.
  - Importar por selector de archivos (`expo-document-picker`, agregado 2026-07-15): en
    celulares MIUI puede toparse con el picker de Android roto (ver hallazgo abajo) —
    funciona normal en la mayoría de los demás celulares.
  - Importar pegando el JSON a mano (texto plano): respaldo que funciona en cualquier
    celular sin depender de ningún selector del sistema.
  - **Importar recibiendo un "Compartir" desde otra app** (`expo-share-intent@2.0.0`,
    fijado a esa versión — es la última compatible con Expo SDK 51; el proyecto usa `~51`):
    la app aparece como destino en el menú "Compartir" de Android (igual que Drive/WhatsApp)
    — desde Drive: mantener presionado el archivo → Compartir → elegir esta app, y se
    importa solo. Es el mecanismo recomendado para MIUI cuando el selector de archivos está
    roto. Requiere declarar un `scheme` en `app.json` (se usó `nfclorawanreader`) y una
    sección `ios.bundleIdentifier` aunque el proyecto sea solo Android (el plugin del paquete
    revienta en `expo prebuild` si `config.ios` no existe — ver Notas técnicas).
    - Los archivos compartidos desde Drive llegan como URI `content://`, no `file://` —
      `expo-file-system`'s `readAsStringAsync` no sabe leer ese esquema (`Unsupported
      scheme`), y el `fetch()` de React Native tampoco en esta versión de RN (`Failed to
      construct 'Response': status 0`). Sí funciona `FileSystem.copyAsync({from, to})`, que
      internamente usa el `ContentResolver` de Android para `content://` — se copia al caché
      local y de ahí se lee normal.
    - Bug encontrado y arreglado: al volver de compartir, el cambio de estado de la app
      (background → active) dispara un refresco interno de `expo-share-intent` que podía
      reprocesar el mismo contenido dos veces (plantilla duplicada). Se agregó una guarda por
      "firma" del contenido ya procesado (`lastProcessedShareRef`) para ignorarlo si se repite.
  - Import común a los tres métodos: genera IDs nuevos (no pisa plantillas existentes con el
    mismo id) pero conserva el `nextIndex` tal cual viene en el archivo, para que la
    numeración de Device Name siga donde quedó en el otro celular.
- **Identidad visual Xiriox**: logo (`assets/xiriox-logo.png`) en el login y en el header de
  la pantalla principal. Login con fondo degradado morado→negro (`expo-linear-gradient`).
  Pantalla principal con fondo lavanda muy claro y acentos morados en título/botones
  principales — colores definidos en `theme.js` (`FACTORY_THEME`).
- **Personalizar colores** (menú ☰ → 🎨): combinaciones predefinidas (Xiriox, Azul, Verde,
  Gris, Vino) o selector libre por matiz (`components/HueSlider.js` — franja arcoíris +
  arrastre con `PanResponder`, sin librería de color picker nueva; usa `expo-linear-gradient`
  que ya estaba instalado). El selector libre fija saturación/luminosidad según el rol del
  color (fondo siempre queda claro, acentos siempre quedan legibles con texto blanco encima)
  para que no se puedan armar combinaciones ilegibles. Se guarda en AsyncStorage
  (`nfc_theme_colors`) con opción "Restablecer a valores de fábrica".
- **Menú ☰** arriba a la derecha de la pantalla principal, agrupa "Personalizar colores",
  "Cambiar usuario/contraseña" y "Cerrar sesión" (antes esto último era un link suelto).
- Checkboxes de "Seleccionar todos" y de cada sensor del historial agrandados (mejor
  legibilidad/tacto).
- Se probó y **descartó** un buscador de texto en el historial (se agregó y se sacó de nuevo
  a pedido — no llegó a quedar en la versión final).

### Nuevo (2026-07-20): importar historial desde CSV
- **Importar CSV → Historial**: permite retomar en un celular nuevo que no tiene historial
  propio pero sí un `.csv` ya exportado desde otro celular (o descargado del gateway). Usa el
  mismo formato de columnas que ya exporta la app
  (`name,description,deveui,deviceprofile,application,payloadcodec,fport,appkey,devaddr,nwkskey,appskey`).
  Tres métodos, igual que el import de plantillas: selector de archivos
  (`expo-document-picker`), pegar el CSV a mano, o recibir por "Compartir" desde otra app — el
  receptor de "Compartir" ahora distingue solo por forma del contenido (empieza con `{`/`[` →
  plantillas JSON; primera línea con `deveui` → historial CSV) si es JSON de plantillas o CSV
  de historial, ya que el mimeType que llega desde otras apps (Drive, WhatsApp) no siempre es
  confiable.
  - Deduplica por Dev EUI (mismo criterio que la lectura NFC en vivo): omite filas ya
    presentes en el historial local y filas repetidas dentro del propio archivo, informando
    cuántas se omitieron.
  - El SN no viene en el CSV (esa columna no existe en el formato del gateway) — queda vacío
    en los sensores importados, igual que ya se mostraba "—" para sensores sin SN.
  - Parser CSV propio (`parseCsvLine`/`parseCsvToRows` en `screens/NfcReaderScreen.js`, RFC
    4180 básico: comillas y comas escapadas) — probado a mano contra 3 CSVs reales del
    proyecto, incluyendo uno exportado directo del gateway (columnas vacías caen a los
    defaults `EM300-DI`/`85` como ya hacía el export).
  - **Confirmado en dispositivo real (2026-07-20)**: probado en un celular Xiaomi/MIUI (mismo
    equipo `surya` del hallazgo de abajo) con historial vacío — los 3 métodos de import
    quedaron así:
    - **"Pegar CSV a mano"**: funciona siempre, es el método recomendado en celulares MIUI.
    - **Selector de archivos**: mismo bug ya documentado del selector roto en MIUI (limitado a
      "Reciente", que ni siquiera lista archivos copiados por cable/adb ya que esa pestaña solo
      indexa archivos ya abiertos antes por alguna app) — no es arreglable desde el código de
      esta app.
    - **Recibir por "Compartir"**: funciona el mecanismo (agregado `text/csv` y
      `text/comma-separated-values` a `androidIntentFilters` en `app.json`, además de
      `text/plain`/`application/json` que ya estaban — requiere recompilar nativo, no alcanza
      con Metro solo). Confirmado con logs de `expo-share-intent` (`options.debug`) que el
      import en sí funciona perfecto una vez que el contenido llega bien a la app.
      - **Bug real encontrado y arreglado con un parche**: compartir un `.csv` desde Google
        Drive llegaba como texto vacío (`{ type: 'text', text: null }`) en vez del archivo
        adjunto — pero **no era un límite de Drive**, era un bug de `expo-share-intent`
        (confirmado leyendo `ExpoShareIntentModule.kt`): decide si un intent es "texto" o
        "archivo" mirando si el mimeType empieza con la palabra `"text"` — y `text/csv`
        empieza con `"text"` igual que `text/plain`, así que caía por error en la rama de
        texto (lee `EXTRA_TEXT`, que Drive no llena) en vez de la rama de archivo (lee
        `EXTRA_STREAM`, donde sí estaba el archivo real). Por eso `application/json` (no
        empieza con "text") siempre funcionó bien y `text/csv` no. Arreglado con un parche
        (`patches/expo-share-intent+2.0.0.patch`, vía `patch-package`) que revisa primero si
        hay un `EXTRA_STREAM` real antes de asumir por el mimeType que es texto plano.
        **Importante**: como el proyecto usa `ignore-scripts=true` en `.npmrc`, el
        `postinstall` que aplica el parche solo no corre solo — después de
        `npm install --ignore-scripts` hay que correr `npx patch-package` a mano (o
        `npm run postinstall`). El parche toca código nativo Kotlin, así que después de
        aplicarlo hace falta recompilar con `expo run:android` (no alcanza con Metro).
      - **Confirmado en terreno (2026-07-20)**: recompilado con el parche aplicado y probado
        compartiendo un CSV real desde Drive (`historial_sensores_ug67_...csv`, con sensores
        reales `EM300-DI011/012/013`) en el mismo celular MIUI (`surya`) — se importaron los 3
        sensores correctamente al historial. Arreglo confirmado de punta a punta.

### Hallazgo: selector de archivos de Android roto en MIUI (2026-07-16)
En al menos un celular Xiaomi/MIUI (Redmi/POCO, codename `surya`), el selector nativo de
Android para **elegir** un archivo (`ACTION_OPEN_DOCUMENT`, el que usa
`expo-document-picker`) queda limitado a la pestaña "Reciente" — sin navegación a Drive,
almacenamiento interno, ni resultados de búsqueda más allá de lo ya abierto antes. Se
investigó a fondo:
- La causa original era un crash: Microsoft OneDrive (instalado en el celular) tiene un
  content provider roto (`com.microsoft.skydrive.content.StorageAccessProvider`) que
  crashea `com.android.documentsui` al intentar enumerar todas las raíces de almacenamiento
  disponibles — eso también arrastraba a la app abajo (`Force finishing activity`).
  **Desinstalar OneDrive** eliminó el crash.
- Sin el crash, el selector sigue sin mostrar Drive ni permitir navegar — parece ser una
  limitación propia de esta versión de DocumentsUI en MIUI (no hay swipe-desde-el-borde, ni
  ícono de menú/hamburguesa, ni root switcher visible). `uiautomator dump` tampoco funciona
  en este equipo (bug conocido de MIUI con `MiuiMultiWindowAdapter`/`Display.getSize()`).
- **Arreglado con un parche (2026-07-20)**: en su momento no parecía arreglable desde el
  código de la app porque `expo-document-picker` usaba siempre `ACTION_OPEN_DOCUMENT`
  (confirmado leyendo `DocumentPickerModule.kt`), que abre directo la app "Archivos" del
  sistema — la que está rota en MIUI — sin mostrar nunca una lista de apps. Se aplicó un
  parche (`patches/expo-document-picker+12.0.2.patch`, vía `patch-package`, mismo mecanismo
  que el de `expo-share-intent`) que cambia esa acción a `ACTION_GET_CONTENT`: con eso
  Android sí muestra el selector con íconos de cada app que puede dar contenido (Drive,
  Archivos, etc.), igual que el menú de "Compartir" — confirmado en terreno en el celular
  MIUI (`surya`) que ya no hace falta el respaldo de "pegar CSV/JSON a mano" para este bug
  puntual. Al ser un cambio nativo, requiere recompilar con `expo run:android` (no alcanza
  con Metro).

### Nuevo (2026-07-20): reorganización de la pantalla principal
- **Logo y menú ☰**: el logo Xiriox subió (menos padding arriba de la pantalla) y el ícono de
  menú (☰) pasó a compartir la misma fila que el logo, posicionado arriba a la derecha sin
  afectar el centrado del logo (antes estaba al lado del título "Lector NFC LoRaWAN"). El
  título quedó en su propia línea debajo.
- **Historial local colapsable**: "Historial local (N)" ahora es un desplegable (▼/▲) igual
  que "Plantillas" — adentro quedan agrupados Importar CSV → Historial, Generar App Key y
  Exportar CSV → Drive. Las tarjetas de sensores (una por sensor) siguen siempre visibles
  debajo, sin cambios. El checkbox "Seleccionar todos" quedó **fuera** del desplegable
  (siempre visible, justo antes de la lista de sensores) a pedido — se usa seguido y no tenía
  sentido esconderlo.
- Se sacó el texto de ayuda ("Toca el ☐ de cada sensor para seleccionar...") que estaba fijo
  arriba del historial — quedaba redundante una vez que el resto de los controles pasaron a
  estar plegados por defecto.
- Se sacó el respaldo "Pegar CSV a mano" del import de historial (quedaba debajo de "Importar
  CSV → Historial") — dejó de hacer falta una vez arreglado el selector de archivos (ver
  hallazgo de MIUI arriba, parche de `expo-document-picker`). El respaldo "Pegar JSON a mano"
  de plantillas se dejó igual, no se tocó.
- La tarjeta "Plantillas" se acercó al historial (menos espacio en blanco entre ambas
  secciones).

### Investigado y descartado (2026-07-20): abrir Milesight ToolBox junto a esta app
Se probó si la app podía abrir ToolBox (paquete `com.ursalinknfc`) en pantalla dividida junto
a esta app, para grabar el sensor en ToolBox mientras esta app solo lee el Dev EUI real (ver
flujo de trabajo con plantillas, arriba). Conclusión: **no es viable desde una app normal en
un celular común** (no plegable/tablet) — `FLAG_ACTIVITY_LAUNCH_ADJACENT` (la bandera de
Android para pedir pantalla dividida al abrir otra app) solo tiene efecto en equipos con
soporte de multi-ventana nativo; en un celular estándar Android simplemente la ignora y abre
la otra app a pantalla completa. No hay una API pública para forzar la pantalla dividida
entre dos apps desde código en un teléfono normal — el usuario tiene que activarla a mano
desde "Apps recientes". Se probó instalando `expo-intent-launcher` y confirmando el intento
en un celular real (`surya`); al no lograr el efecto buscado, se revirtió por completo
(desinstalado el paquete, sacado el botón y el código de `NfcReaderScreen.js`).
- De paso se encontró un bug real en `expo-intent-launcher@11.0.1`: `IntentLauncherModule.kt`
  nunca aplicaba `packageName` al intent a menos que también se pasara `className` — con solo
  `packageName` quedaba como intent implícito genérico, y Android mostraba el selector con
  *todas* las apps instaladas en vez de abrir la app pedida directo. Se armó y probó un parche
  (`intent.setPackage(params.packageName)` cuando no hay `className`) que si se retoma esto en
  el futuro ya está resuelto — pero como todo el experimento se revirtió, el parche no quedó
  aplicado en el proyecto.
- También se confirmó (investigación web, sin proyectos de código abierto encontrados) que no
  existe una librería que conozca el formato propietario de Milesight para *escribir*
  configuración por NFC — solo hay librerías genéricas de Mifare Ultralight (como
  `react-native-nfc-manager`, que ya se usa para leer). Habilitar la escritura real seguiría
  necesitando el mismo trabajo de reverse engineering ya anotado en "Pendiente" (comparar
  volcados para ubicar la página de la App Key) — sigue fuera de alcance por ahora.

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
  reader`, no en `Desktop\nfc-lorawan-reader`.

### Flujo de trabajo PC ↔ celular (para trabajar igual en cualquier PC)

Para que el mismo flujo funcione en cualquier PC nueva (no solo la de oficina), hace falta
tener instalado localmente: Node.js + git, JDK 17, y el Android SDK con `ANDROID_HOME` /
`ANDROID_SDK_ROOT` apuntando a la carpeta real del SDK (confirmado 2026-07-15: en la PC de
`C:\dev` es `C:\Android\sdk` — la carpeta `sdk` adentro de `C:\Android`, no `C:\Android` a
secas). Con eso, hay dos modos de trabajo distintos según qué se haya cambiado:

1. **Cambio de JS/UI** (la gran mayoría de las veces — pantallas, lógica, estilos): con el
   dev-client ya instalado en el celular desde antes, alcanza con correr
   `npx expo start --dev-client` en la PC y tener el celular en la misma red (LAN o
   Tailscale, usando la IP que muestra Metro). Los cambios se ven al instante, sin recompilar
   ni reinstalar nada — así se trabajaba de forma remota en la PC de oficina, y es el mismo
   flujo acá.
2. **Cambio que agrega o toca un módulo NATIVO** (cualquier paquete instalado con
   `npx expo install` que traiga código Android/iOS propio — ej. `expo-document-picker`,
   agregado el 2026-07-15 para importar plantillas): el dev-client instalado NO lo tiene
   embebido todavía. Hace falta recompilar **una sola vez** con `npx expo run:android` (con
   el celular conectado por USB) para que el módulo nuevo quede instalado; después de eso se
   vuelve al modo 1 para seguir iterando JS sin recompilar.

Antes de compilar, conviene chequear con `adb devices -l` que el celular aparezca como
`device` (no `unauthorized` ni vacío) — si no aparece, revisar el cable, que "Depuración USB"
esté activada, y aceptar en el celular el diálogo "Confiar en esta PC".

**Gotcha encontrado 2026-07-15** (al compilar desde un entorno sin terminal interactiva, ej.
un script o un agente automatizado): `npx expo run:android --device <serial-de-adb>` falla
con `CommandError: Could not find device with name: <serial>` — esa bandera espera un
*nombre* de dispositivo y, sin terminal interactiva para mostrar el selector, no hay forma de
resolverlo. Solución: exportar la variable de entorno `ANDROID_SERIAL=<serial>` (el mismo
valor que muestra `adb devices`) y correr `npx expo run:android` **sin** `--device` — así
apunta directo a ese celular sin pedir selección interactiva.

**Más gotchas de build/Metro encontrados 2026-07-16**:
- Si la descarga del NDK se corta a mitad (`Connection reset`), Gradle deja una carpeta
  incompleta en `<SDK>\ndk\<versión>\` (sin `source.properties`) y **no** la vuelve a
  descargar sola en el siguiente intento — falla con
  `[CXX1101] NDK ... did not have a source.properties file`. Hay que borrar esa carpeta a
  mano antes de reintentar.
- Al reinstalar el APK con una firma (keystore de debug) distinta a la ya instalada en el
  celular (típico si el `android/` nativo se regeneró desde cero, ej. con
  `expo prebuild --clean`), falla con `INSTALL_FAILED_UPDATE_INCOMPATIBLE`. Hay que
  desinstalar la versión vieja (`adb uninstall <package>`) antes de instalar la nueva — eso
  borra los datos locales de la app (AsyncStorage) en el celular, así que conviene exportar
  el historial/plantillas antes si hay algo que no se quiera perder.
- Metro se queda con caché vieja de módulos varias veces en esta sesión (después de instalar
  paquetes nuevos mientras Metro ya estaba corriendo, o entre ediciones rápidas de un mismo
  archivo) — el síntoma es un error de bundling que no calza con el contenido real del
  archivo en disco (línea equivocada, `Unable to resolve module` de un archivo que sí
  existe). Solución: parar Metro, matar cualquier proceso que siga escuchando en el puerto
  8081 (`Get-NetTCPConnection -LocalPort 8081` en PowerShell para encontrarlo), y arrancar
  de nuevo con `npx expo start --dev-client --clear`.
- El dev-client necesita el túnel USB activo para conectar a Metro por `localhost`
  (`adb reverse tcp:8081 tcp:8081`) — si se reinstaló el APK o se reconectó el cable, hay que
  rearmarlo. Para forzar que la app abra apuntando a Metro sin navegar el menú del
  dev-launcher a mano: `adb shell am start -a android.intent.action.VIEW -d "exp+<slug>://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081"`
  (`<slug>` es el campo `slug` de `app.json`, no el `scheme`).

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
- [x] ~~Decidir un único directorio de trabajo y comitear/subir a GitHub los cambios de v1.3.0~~
      — **resuelto 2026-07-15**: resultó que sí se había subido desde la PC de oficina (rama
      `main` en GitHub ya tenía v1.3.0 pusheado y taggeado). Esta copia (`C:\dev\nfc-lorawan-
      reader`) había quedado con el git parado en la rama vieja `master` (v1.2.0), con el
      contenido de v1.3.0 ya en disco pero sin commitear — un desajuste de metadata de git,
      no una pérdida de trabajo real. Se realineó esta copia a la rama `main` (mismo
      contenido, sin tocar código). `C:\dev\nfc-lorawan-reader` sigue siendo el directorio de
      trabajo activo.
- [x] ~~Probar en terreno el export/import de plantillas~~ — **confirmado 2026-07-16**: los
      tres métodos (selector de archivos, pegar JSON, recibir por "Compartir" desde Drive)
      probados en el celular real; el de "Compartir" es el recomendado para MIUI (ver
      hallazgo del selector roto, arriba).
- [ ] Probar el login/cambio de credenciales y la personalización de colores con más
      dispositivos/usuarios (solo probado en un celular hasta ahora).
- [ ] Evaluar si conviene ofuscar la contraseña guardada en AsyncStorage (hoy queda en texto
      plano) — por ahora es un gate liviano a nivel de dispositivo, no protección real de
      datos sensibles, así que no se priorizó cifrarla.
- [x] ~~Probar en terreno "Importar CSV → Historial" (agregado 2026-07-20) en un celular real
      sin historial previo~~ — **confirmado 2026-07-20**: probado en el celular MIUI (`surya`)
      con historial vacío, los 3 métodos funcionaron (ver sección de arriba).
- [ ] Probar en más celulares (no solo MIUI) que el selector de archivos arreglado
      (`ACTION_GET_CONTENT`, parche `expo-document-picker`, 2026-07-20) siga andando bien —
      cambia el comportamiento en todos los equipos, no solo en los que tenían el bug de
      MIUI, así que conviene confirmar que no rompió nada en un celular sin ese bug.

### Hallazgo y fix: CSV exportado fallaba al cargarlo al gateway (2026-07-22)
- Síntoma: un CSV exportado desde la app (`sensores_ug67_central_1784757048732.csv`) falló al
  importarlo/descargarlo en el gateway UG67.
- Causa encontrada al comparar contra un CSV real exportado del propio gateway
  (`UG67-20260715-1449-60.0.0.45-devices_example1.csv`): el export de la app envolvía **todos**
  los campos entre comillas dobles (`"1.2.2"`, `"24E1241360564C1C"`, etc.), mientras que el
  gateway exporta sin comillas cuando no hacen falta. Su importador parece no ser un parser CSV
  completo (RFC 4180) — no saca las comillas de más, así que un `deveui` le llegaba con 18
  caracteres (comillas incluidas) en vez de los 16 hex esperados, y rechazaba la fila.
- Fix: en `exportToFile` (`screens/NfcReaderScreen.js`) ahora solo se citan los campos que
  realmente lo necesitan (contienen coma, comilla o salto de línea) — igual que hace el propio
  gateway. La importación (`parseCsvToRows`/`parseCsvLine`) ya soportaba ambos formatos, no
  necesitó cambios.
- **Verificado 2026-07-25**: se comparó `historial_sensores_ug67_1784581720504.csv` (export
  viejo, del 2026-07-20, previo al fix — todos los campos citados) contra
  `UG67-20260710-1609-60.0.0.45-devices_example.csv` (formato real del gateway). Confirma el
  diagnóstico: mismas columnas, mismo orden, mismo largo de `deveui` (16 hex) y `appkey` (32
  hex) — la única diferencia es el exceso de comillas del export viejo. El código actual
  (post `0b090abb`) ya no tiene ese problema.
- [x] ~~Pendiente: probar la carga real al gateway con un CSV exportado desde la versión
      actual de la app (con el fix aplicado)~~ — **confirmado 2026-07-25**: se reinstaló la
      app con el fix (build local, ver "Compilación local del APK sin EAS" más abajo) en el
      celular Xiaomi (`surya`), se exportó de nuevo y la exportación salió sin comillas
      dobles de más. Pendiente solo la carga real al gateway con ese archivo (el formato ya
      quedó verificado; falta la prueba en terreno con el UG67 físico).

### Hallazgo y fix: espacio de más en "application" rompía el import (2026-07-30)
- Síntoma: un CSV exportado desde la app (`sensores_ug67_1785011533210.csv`) falló al cargarlo
  en otro gateway UG67 (mismo modelo, misma configuración declarada de aplicación/perfil).
- Causa encontrada al comparar campo a campo contra `UG67-20260710-1609-60.0.0.45-devices_example.csv`
  (mismas 11 columnas, mismo orden, sin comillas de más — el bug de comillas del 2026-07-22
  seguía resuelto): el campo `application` traía un espacio al final (`"sensores-planta "`).
  Se confirmó comparando contra el export más viejo guardado (`historial_sensores_ug67_1784581720504.csv`,
  del 2026-07-20), que tiene `"sensores-planta"` sin espacio — el espacio se coló en algún
  momento posterior (tecleado una vez en el campo Application de la app) y quedó guardado en
  `AsyncStorage` (`CONFIG_KEY`), arrastrándose en cada sensor/export nuevo desde entonces porque
  nada hacía `.trim()`. El importador del gateway matchea `application` contra el nombre exacto
  ya creado en ese gateway, así que `"sensores-planta "` ≠ `"sensores-planta"` y rechaza la fila
  — mismo patrón que el bug de comillas, pero por espacio en vez de comillas de más.
- Fix: se agregó `.trim()` en tres puntos de `screens/NfcReaderScreen.js` — al armar la fila del
  export (`exportToFile`, defensa en profundidad que también arregla entradas viejas del
  historial que ya tenían el espacio guardado), y en el origen (al guardar cada `entry` nuevo y
  al persistir `applicationName`/`deviceProfile` en `CONFIG_KEY`) para que el espacio fantasma no
  se siga propagando a sensores futuros.
- Se verificó que el gateway 192.168.1.118 (PC de oficina) responde en la red (ping y panel web
  HTTP/HTTPS con status 200), pero no se entró a confirmar el nombre exacto de `application`
  configurado ahí — no había credenciales a mano en esta sesión.
- [ ] Pendiente: probar la carga real de un CSV exportado con este fix en el gateway
      192.168.1.118, y confirmar en su panel web que el nombre de `application` ahí no tiene
      espacios de más (por si el problema es bilateral).

### Compilación local del APK sin EAS (2026-07-25)
- **Motivo**: no se pudo seguir generando builds vía expo.dev/EAS (límite de la cuenta) para
  instalar en el celular. Se armó una vía 100% local con Gradle, sin depender de EAS para
  nada — corre en cualquier PC que tenga el Android SDK.
- Se instaló `Google.AndroidCLI` (`winget install --id Google.AndroidCLI`, comando `android`),
  una herramienta de Google pensada para flujos de agente: `android sdk install <paquete>`
  descarga paquetes del SDK sin necesidad de Android Studio completo. SDK quedó en
  `C:\Users\<usuario>\AppData\Local\Android\Sdk`.
- Paquetes instalados para este proyecto (versiones que pide `android/build.gradle`):
  `platform-tools`, `platforms;android-34`, `build-tools;34.0.0`, `ndk;26.1.10909125`.
- **Ojo con `android/local.properties`**: el `sdk.dir` tiene que ir con barras normales
  (`C:/Users/.../Sdk`), NO con barras invertidas simples — el parser de `.properties` trata
  `\U`, `\A`, etc. como secuencias de escape inválidas y se come las barras, dejando una ruta
  corrupta (`CUsersrubenAppDataLocalAndroidSdk`) que hacía fallar la config de
  `expo-modules-core` con un error de Windows ("nombre de archivo... no son correctos").
- Comando de build: `cd android && ./gradlew.bat assembleRelease --no-daemon` (usa el
  `JAVA_HOME` del JDK 17 de Microsoft ya instalado). El primer build tarda bastante (descarga
  todo Gradle/AGP + compila nativo con CMake para varias arquitecturas); los siguientes son
  mucho más rápidos gracias a la caché de Gradle (tareas `UP-TO-DATE`). APK queda en
  `android/app/build/outputs/apk/release/app-release.apk`.
- **Firma distinta a la de EAS**: el build local firma con el keystore de debug
  (`signingConfig signingConfigs.debug` también para `release` en `android/app/build.gradle`
  — así viene el template, no es algo que se haya tocado). Como la app que ya estaba instalada
  la firmó EAS con otra clave, Android rechaza la actualización
  (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`). La primera vez que se pasa de un build EAS a uno
  local hay que desinstalar la app vieja (`adb uninstall cl.xiriox.nfclorawanreader`) antes de
  instalar la nueva — **esto borra todo lo guardado en AsyncStorage** (historial no exportado,
  plantillas, login, personalización de colores), así que hay que exportar/respaldar antes.
  Builds locales siguientes ya no van a tener este problema entre sí (misma firma de debug).
- Instalación al celular por USB: `adb devices` para confirmar que lo detecta (activar
  "Depuración USB" en Opciones de desarrollador y elegir modo "Transferencia de archivos" al
  conectar), después `adb install -r <ruta al apk>` (o `adb uninstall` + `adb install` la
  primera vez, por el tema de la firma).
- Confirmado en terreno: reinstalado en el celular `surya` (Xiaomi/MIUI) y probado — la
  exportación de CSV ya sale sin comillas de más (ver hallazgo del fix, arriba).

### Hallazgo y fix: espacio de más en `application` rompía la carga al gateway (2026-08-05)
- Síntoma: un CSV exportado desde la app (`sensores_ug67_1785967552065.csv`) volvió a fallar al
  cargarlo al gateway UG67 (`192.168.1.118`), a pesar de que el fix de comillas (2026-07-22) ya
  estaba aplicado.
- Causa encontrada comparando byte a byte contra un CSV real del gateway
  (`UG67-20260715-1449-60.0.0.45-devices_example1.csv`): 17 de 18 filas tenían el campo
  `application` como `sensores-planta ` (con un espacio al final) en vez de `sensores-planta` —
  confirmado con `cat -A` (`sensores-planta ,` vs `sensores-planta,`). El gateway matchea
  `application`/`deviceprofile` contra el nombre exacto ya creado en su interfaz; con el espacio
  de más no matchea ningún Application existente y rechaza la fila. El espacio venía arrastrado
  desde la plantilla activa (un typo al escribirla una vez, heredado por todos los sensores
  leídos con esa plantilla en la misma tanda) — no era un bug del parser CSV ni de las comillas.
- Fix: en `exportToFile` (`screens/NfcReaderScreen.js`), cada valor de campo ahora se recorta
  (`.trim()`) antes de decidir si necesita comillas — así un espacio de más en cualquier campo
  (plantilla, edición manual, import previo) ya no se cuela en el CSV exportado, sin depender de
  corregir la plantilla a mano cada vez.
- [x] ~~Pendiente: probar la carga real al gateway con un CSV exportado desde la versión actual
      (con este fix aplicado).~~ Confirmado en terreno (2026-08-05): CSV exportado
      (`sensores_ug67_1785978092674.csv`, 18 filas, mismo historial de siempre) importado al
      gateway UG67 (`192.168.1.118/#networkserver/device`) vía Bulk Import — `Success: 18`, las
      18 filas quedaron con `Application = sensores-planta` correctamente matcheado (antes solo
      la primera fila pasaba; las otras 17 quedaban sin importar por el espacio de más).
- Nota (no es bug): tras el Bulk Import, el gateway muestra `Device Address`, `Network Session
  Key` y `Application Session Key` vacíos, y `Last Seen: -` / `Activated: ---` en todos los
  sensores. Es esperado en `ClassA-OTAA` — esos campos se completan solos recién cuando el
  sensor físico hace el join real por LoRaWAN; el CSV los deja vacíos a propósito (ver
  "Objetivo del proyecto" / sección Funciona, arriba).

### Nuevo, confirmado en terreno (2026-08-05): selección del historial por Application
- Junto a "Seleccionar todos" (arriba de la lista del historial), nuevo desplegable "Por
  Application (N)" — igual de colapsable que "Plantillas"/"Historial local" — que agrupa el
  historial por el campo `application` ya guardado en cada sensor (no la plantilla activa).
  Cada grupo muestra el nombre y la cantidad de sensores, y al tocarlo tilda/destilda de una
  sola vez todos los sensores de esa Application.
- `Exportar CSV → Drive` ahora respeta la selección igual que ya lo hacía `Generar App Key`: si
  hay algo tildado (a mano o por grupo de Application) exporta solo eso; si no hay nada
  seleccionado, exporta todo el historial como antes. El botón muestra "(N sel.)" cuando aplica.
- Caso de uso: separar en un mismo historial sensores que van a distintas Applications del
  gateway (por ejemplo, dos plantas distintas leídas en la misma sesión) y exportar un CSV por
  cada una sin tener que tildar sensor por sensor.
- Confirmado en terreno: al tocar un grupo se tildan todos sus sensores y el botón de exportar
  refleja la cantidad seleccionada.
- Segunda función agregada junto a la anterior: desplegable "Cambiar Application" (al lado de
  "Por Application") que renombra la Application de los sensores seleccionados (a mano o vía
  "Por Application") a un nombre nuevo, escrito a mano. Requiere selección explícita (no aplica
  a "todos" si no hay nada tildado, a diferencia de Generar App Key/Exportar, para evitar
  renombrar todo el historial sin querer) y pide confirmación antes de aplicar.
- **Ojo al usarlo — confirmado en terreno**: el nombre nuevo de Application solo sirve para
  organizar/filtrar el historial local de la app; el gateway UG67 igual necesita que esa
  Application ya exista, creada a mano, en Network Server → Applications antes del Bulk Import
  (mismo mecanismo del hallazgo "espacio de más" — matchea contra el nombre exacto ya creado, no
  lo crea desde el CSV). Probado: renombrar a `sensores_planta_linea_0`/`_1` sin crear esas dos
  Applications primero dio `Failure: 18`; después de crearlas en el gateway, el mismo CSV dio
  `Success: 18`.
- APK release regenerado con el proceso local sin EAS (ver sección de abajo) e instalado en el
  celular de prueba (`adb install -r`) — misma firma de debug que builds anteriores, no hizo
  falta desinstalar ni se perdió el historial. Confirmado standalone (sin Metro corriendo): abre
  con el historial de 18 sensores intacto y las dos funciones nuevas ("Por Application",
  "Cambiar Application") visibles y funcionando.

## Estructura del proyecto

```
nfc-lorawan-reader/
├── App.js            # decide login vs. pantalla principal según la sesión guardada
├── app.json          # incluye projectId real de EAS, scheme, plugin de expo-share-intent
├── auth.js           # credenciales de login (AsyncStorage) — compartido por login y menú ☰
├── theme.js           # colores personalizables de la pantalla principal (fondo/acentos)
├── package.json
├── .npmrc            # ignore-scripts=true (necesario por un postinstall roto de una dependencia)
├── assets/
│   └── xiriox-logo.png
├── components/
│   ├── HueSlider.js      # selector de color libre (franja arcoíris + arrastre)
│   └── PasswordField.js  # input de contraseña con botón de mostrar/ocultar
├── screens/
│   ├── LoginScreen.js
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
- `v1.4.0` — pantalla de login (usuario/contraseña de fábrica, cambio de credenciales, reset
  a valores de fábrica); exportar/importar plantillas entre celulares (selector de archivos,
  pegar JSON, o recibir por "Compartir" desde Drive — el recomendado en celulares MIUI con el
  selector de archivos roto); identidad visual Xiriox (logo, fondo degradado en login, acento
  de color en la pantalla principal); personalización de colores (presets o selector libre)
  con reset a fábrica; menú ☰ que agrupa colores/credenciales/cerrar sesión; reglas del
  agente agregadas al flujo de desarrollo para mantener sincronización multientorno y
  documentación del progreso.

## Notas técnicas relevantes

- El chip NFC del sensor es Mifare Ultralight, no NDEF — hay que usar
  `NfcTech.MifareUltralight` en vez de `NfcTech.Ndef`.
- El postinstall de una dependencia (relacionado a `react-native-builder-bob`, ejecuta
  `bob build`) falla tanto localmente como en el build de EAS si no se usa
  `--ignore-scripts` / `.npmrc` con `ignore-scripts=true`.
- Expo Go no sirve para esta app — requiere development build (`expo-dev-client`) porque usa
  módulos nativos (NFC).
- `expo-share-intent` está fijado a la versión `2.0.0` a propósito — es la última compatible
  con Expo SDK 51 (según la tabla de versiones del propio paquete); versiones más nuevas
  piden SDK 52+. Su plugin de `expo prebuild` también necesita `ios.bundleIdentifier` definido
  en `app.json` aunque el proyecto sea solo Android (si no, revienta con
  `Cannot read properties of undefined (reading 'bundleIdentifier')`) — se puso un valor
  cualquiera (`cl.xiriox.nfclorawanreader`, igual al package de Android) sin que eso habilite
  ni implique soporte real de iOS.
- El editado de la imagen del logo (subir saturación/contraste) se hizo con `jimp`, instalado
  temporalmente con `npm install --no-save jimp` y desinstalado después (`npm install` sin
  argumentos, que poda lo que no está en `package.json`) — no queda como dependencia del
  proyecto. **Ojo**: no hay respaldo en git de versiones anteriores del logo — si se vuelve a
  editar la imagen, conviene guardar una copia aparte antes (un ajuste de brillo mal calculado
  puede arruinarla sin forma de volver atrás).
- `expo-document-picker` también tiene un parche propio (`patches/expo-document-picker+12.0.2.patch`,
  2026-07-20) que cambia `ACTION_OPEN_DOCUMENT` por `ACTION_GET_CONTENT` en
  `DocumentPickerModule.kt` — ver el hallazgo del selector roto en MIUI, arriba, para el
  detalle completo de por qué.
- **REGLA FIJA — formato del CSV exportado (`exportToFile` en `screens/NfcReaderScreen.js`):
  NUNCA envolver todos los campos entre comillas dobles.** El importador del gateway UG67 no
  es un parser CSV completo (RFC 4180): no saca comillas de más, así que un campo citado sin
  necesidad (ej. `"24E1241360564C1C"`) le llega con 2 caracteres de más y rechaza la fila
  entera. Solo se cita un campo si contiene coma, comilla o salto de línea — igual que hace el
  propio gateway al exportar. Esto ya se rompió una vez (ver hallazgo 2026-07-22 abajo) y
  costó una regresión real: un CSV exportado el 2026-07-20 con la versión rota
  (`historial_sensores_ug67_1784581720504.csv`, guardado en la raíz del repo como caso de
  referencia) tenía todos los campos citados y no cargaba al gateway. Antes de tocar
  `exportToFile`, comparar siempre el resultado contra un CSV real exportado del gateway
  (ej. `UG67-20260710-1609-60.0.0.45-devices_example.csv`, también en la raíz) — mismas
  columnas, mismo orden, comillas solo donde el gateway también las pondría.
