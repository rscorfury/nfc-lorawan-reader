import NfcManager, { NfcTech } from 'react-native-nfc-manager';

// Inicializa el manager una sola vez (llamar en el arranque de la app)
export async function initNfc() {
  await NfcManager.start();
}

export async function isNfcSupported() {
  return NfcManager.isSupported();
}

export async function isNfcEnabled() {
  return NfcManager.isEnabled();
}

// requestTechnology(), si no hay una sesión de tag ya registrada, se auto-registra una y la
// da de baja ~1 segundo después de cada cancelTechnologyRequest(). En escaneo continuo eso
// es un problema: ese apagado retrasado puede llegar justo mientras ya estamos esperando el
// SIGUIENTE sensor, y le entrega el control a Android (aparece el selector de apps en vez de
// leerlo esta app). Por eso registramos la sesión una sola vez, de forma manual, y no la
// soltamos hasta terminar la tanda de lecturas.
//
// isReaderModeEnabled:true (modo lector exclusivo) se probó y quedó descartado: en este
// equipo el propio Android tira "Reader mode Binder was never registered" (error interno
// del NfcService, no de esta app) y termina fallando peor que sin él. Se usa el modo
// "foreground dispatch" normal (el mismo que ya funcionaba para la primera lectura).
export async function startNfcSession() {
  try {
    await NfcManager.registerTagEvent({ isReaderModeEnabled: false });
  } catch (e) {
    // ya podría estar registrada (ej. sesión anterior no cerrada bien) — no es bloqueante.
  }
}

export async function stopNfcSession() {
  await NfcManager.unregisterTagEvent().catch(() => {});
}

function bytesToHex(bytes) {
  return bytes.map((b) => b.toString(16).padStart(2, '0')).join(' ');
}

// Los chips Mifare Ultralight tienen páginas de 4 bytes. Los sensores Milesight suelen
// usar entre 16 y 64 páginas (varía según el modelo exacto de chip). Leemos hasta que
// falle una lectura, así cubrimos el rango real sin asumir un número fijo.
const MAX_PAGES_TO_TRY = 64;

/**
 * Lee un tag Mifare Ultralight página por página. Devuelve:
 * - id: el UID del tag
 * - pages: array de { page, hex } con el volcado crudo de cada página de 4 bytes
 * - fullHex: todo el volcado concatenado, útil para pegar en un comparador de texto
 */
export async function readTagOnce(onProgress) {
  try {
    await NfcManager.requestTechnology(NfcTech.MifareUltralight);
    const tag = await NfcManager.getTag();

    const pages = [];
    for (let page = 0; page < MAX_PAGES_TO_TRY; page += 4) {
      try {
        // mifareUltralightReadPages lee 4 páginas (16 bytes) por llamada en Mifare Ultralight
        const chunk = await NfcManager.mifareUltralightHandlerAndroid.mifareUltralightReadPages(page);
        for (let i = 0; i < 4; i++) {
          const pageBytes = chunk.slice(i * 4, i * 4 + 4);
          if (pageBytes.length < 4) break;
          pages.push({ page: page + i, hex: bytesToHex(pageBytes) });
        }
        onProgress?.(Math.min(100, Math.round(((page + 4) / MAX_PAGES_TO_TRY) * 100)));
      } catch (e) {
        // Llegamos al final de la memoria legible (o una página protegida) — cortamos ahí.
        onProgress?.(100);
        break;
      }
    }

    return {
      id: tag?.id || null,
      techTypes: tag?.techTypes || [],
      pages,
      fullHex: pages.map((p) => `[${String(p.page).padStart(2, '0')}] ${p.hex}`).join('\n'),
      readAt: new Date().toISOString(),
    };
  } finally {
    NfcManager.cancelTechnologyRequest().catch(() => {});
  }
}

export function cancelRead() {
  return NfcManager.cancelTechnologyRequest().catch(() => {});
}

// --- Parseo best-effort de campos legibles desde el volcado de páginas ---

function extractAsciiString(pages) {
  return pages
    .map((p) =>
      p.hex
        .split(' ')
        .map((h) => {
          const v = parseInt(h, 16);
          return v >= 0x20 && v <= 0x7e ? String.fromCharCode(v) : '.';
        })
        .join('')
    )
    .join('');
}

// Intenta ubicar SN y EUI dentro del volcado. El EUI de Milesight suele empezar con el
// prefijo de fábrica 24E124. Esto es best-effort: si no encuentra nada, deja los campos
// vacíos para que el técnico los complete a mano.
function pagesToByteArray(pages) {
  const bytes = [];
  for (const p of pages) {
    for (const h of p.hex.split(' ')) {
      bytes.push(parseInt(h, 16));
    }
  }
  return bytes;
}

// Busca el EUI como bytes binarios crudos (no texto), ya que Milesight suele guardarlo así
// en el tag NFC. Escanea el volcado completo buscando el prefijo de fábrica 24 E1 24 y toma
// los 8 bytes desde ahí.
function findEuiInBytes(bytes) {
  const prefix = [0x24, 0xe1, 0x24];
  for (let i = 0; i <= bytes.length - 8; i++) {
    if (bytes[i] === prefix[0] && bytes[i + 1] === prefix[1] && bytes[i + 2] === prefix[2]) {
      return bytes
        .slice(i, i + 8)
        .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
        .join('');
    }
  }
  return '';
}

// Derivación de respaldo: en el/los sensor(es) probados, el EUI no está guardado en texto
// plano ni en binario crudo dentro del tag (las páginas altas contienen datos protegidos/
// aleatorios). Sí se pudo confirmar empíricamente que Milesight arma el EUI como:
//   "24E124" (prefijo de fábrica) + caracteres 2-11 del SN
// Ej: SN 6136056245F54308 -> EUI 24E124136056245F. Confirmado contra 1 sensor real —
// conviene verificar con 2-3 sensores más antes de confiar en esto al 100%.
function deriveEuiFromSn(sn) {
  if (!sn || sn.length < 11) return '';
  return '24E124' + sn.slice(1, 11).toUpperCase();
}

export function parseFieldsFromPages(pages) {
  const ascii = extractAsciiString(pages);
  const asciiMatches = ascii.match(/[0-9A-F]{16}/g) || [];

  const bytes = pagesToByteArray(pages);
  const euiFromBytes = findEuiInBytes(bytes);

  const sn = asciiMatches.find((m) => !m.startsWith('24E124')) || '';
  const eui =
    euiFromBytes ||
    asciiMatches.find((m) => m.startsWith('24E124')) ||
    deriveEuiFromSn(sn) ||
    '';
  return { eui, sn };
}

// Confirmado en el manual oficial "EM300 Series User Guide" (sección 3.1, NFC
// Configuration) y en una plantilla real exportada de Milesight ToolBox
// (Sensores-blumar-planta-frio.json, campo applicationKey): la App Key de fábrica para modo
// OTAA es esta constante. Milesight ToolBox no la muestra en su UI, pero es un valor fijo
// documentado, no algo que haya que extraer del volcado NFC.
export const DEFAULT_APP_KEY = '5572404C696E6B4C6F52613230313823';

export function generateAppKey() {
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
}
