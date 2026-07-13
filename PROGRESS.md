# Avances — NFC LoRaWAN Reader (Milesight EM300-DI-915M)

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
- Historial local persistente (AsyncStorage) con: EUI, SN, App Key, Application, Device
  Profile, nota.
- Detección de sensores duplicados al guardar (por EUI o SN) — avisa en vez de duplicar.
- Generación de App Key aleatoria (16 bytes), aplicable a todos los sensores del historial
  o solo a los seleccionados.
- Interruptor para auto-generar App Key inmediatamente al leer cada sensor (sin paso extra
  después).
- Exportación a CSV con el formato oficial de Milesight para bulk import OTAA:
  `name,description,deveui,application,deviceprofile,appkey` — comprobado contra la
  documentación oficial del gateway (Embedded Network Server, que es el que usa este
  proyecto).
- El CSV se comparte vía el selector nativo de Android (compatible con guardar directo en
  Google Drive).
- Escritura de páginas NFC crudas implementada a nivel de servicio (`writePage` en
  `services/nfcService.js`) con un modo de prueba controlada en la UI — **experimental**,
  no confirmado en qué página vive la App Key real dentro del sensor. No usar en sensores
  de producción sin probar antes en uno de repuesto.

### Pendiente / próximos pasos
- [ ] Confirmar la fórmula EUI = "24E124" + SN[1:11] con 2-3 sensores más.
- [ ] Confirmar en terreno el nombre exacto de "Application" y "Device Profile" ya creados
      en el gateway (`Sensores-lorawan-linea0` / revisar si es `ClassA-OTAA` o `ClassA-OTTA`
      — hay una posible errata a verificar).
- [ ] Probar la importación real del CSV exportado contra el gateway UG67 y ajustar el
      formato si hace falta.
- [ ] Investigar (con prueba controlada en sensor de repuesto) en qué página vive
      realmente la App Key, para poder escribirla directo desde la app en vez de depender
      de Milesight ToolBox App.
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

## Notas técnicas relevantes

- El chip NFC del sensor es Mifare Ultralight, no NDEF — hay que usar
  `NfcTech.MifareUltralight` en vez de `NfcTech.Ndef`.
- El postinstall de una dependencia (relacionado a `react-native-builder-bob`, ejecuta
  `bob build`) falla tanto localmente como en el build de EAS si no se usa
  `--ignore-scripts` / `.npmrc` con `ignore-scripts=true`.
- Expo Go no sirve para esta app — requiere development build (`expo-dev-client`) porque usa
  módulos nativos (NFC).
