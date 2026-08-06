import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  TextInput,
  ActivityIndicator,
  Switch,
  Image,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { useShareIntentContext } from 'expo-share-intent';
import { Ionicons } from '@expo/vector-icons';
import HueSlider from '../components/HueSlider';
import PasswordField from '../components/PasswordField';
import { CREDENTIALS_KEY, loadCredentials } from '../auth';
import { FACTORY_THEME, PRESET_THEMES, backgroundFromHue, accentFromHue, hexToHue } from '../theme';
import {
  initNfc,
  isNfcSupported,
  isNfcEnabled,
  readTagOnce,
  cancelRead,
  startNfcSession,
  stopNfcSession,
  parseFieldsFromPages,
  generateAppKey,
  DEFAULT_APP_KEY,
} from '../services/nfcService';

const STORAGE_KEY = 'nfc_readings_history';
const CONFIG_KEY = 'nfc_export_config'; // recuerda los últimos valores usados, solo como sugerencia (sin plantilla activa)
const TEMPLATES_KEY = 'nfc_templates';
const ACTIVE_TEMPLATE_KEY = 'nfc_active_template_id';
const THEME_KEY = 'nfc_theme_colors';

// Mismas opciones que muestra la web del gateway UG67 en sus desplegables. Se ofrecen como
// atajo, pero el campo sigue siendo texto libre por si hace falta escribir una nueva.
const DEVICE_PROFILE_OPTIONS = ['ClassA-ABP', 'ClassA-OTAA', 'ClassB-ABP', 'ClassB-OTAA', 'ClassC-ABP', 'ClassC-OTAA'];
const PAYLOAD_CODEC_OPTIONS = ['None', 'EM300-CL', 'EM300-DI', 'EM300-DI-Hall', 'EM300-MCS'];

const EMPTY_TEMPLATE_FORM = {
  name: '',
  deviceNamePrefix: '',
  nextIndex: '0',
  description: '',
  deviceProfile: 'ClassA-OTAA',
  application: '',
  payloadCodec: 'EM300-DI',
  fPort: '85',
  appKey: DEFAULT_APP_KEY,
};

// Parser CSV mínimo (RFC 4180): soporta campos entre comillas con comas y comillas escapadas
// (""), que es como esta misma app y el gateway UG67 exportan cada celda.
function parseCsvLine(line) {
  const values = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuotes) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      values.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  values.push(cur);
  return values;
}

function parseCsvToRows(text) {
  return text
    .split(/\r\n|\n|\r/)
    .filter((l) => l.trim().length > 0)
    .map(parseCsvLine);
}

function OptionChips({ options, value, onSelect }) {
  return (
    <View style={styles.chipsRow}>
      {options.map((opt) => {
        const active = (value || '').trim().toLowerCase() === opt.toLowerCase();
        return (
          <TouchableOpacity
            key={opt}
            style={[styles.chip, active && styles.chipActive]}
            onPress={() => onSelect(opt)}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>{opt}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export default function NfcReaderScreen({ onLogout }) {
  const [supported, setSupported] = useState(null);
  const [enabled, setEnabled] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [lastReading, setLastReading] = useState(null);
  const [eui, setEui] = useState('');
  const [sn, setSn] = useState('');
  const [appKey, setAppKey] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [description, setDescription] = useState('');
  const [applicationName, setApplicationName] = useState('');
  const [deviceProfile, setDeviceProfile] = useState('');
  const [payloadCodec, setPayloadCodec] = useState('EM300-DI');
  const [fPort, setFPort] = useState('85');
  const [history, setHistory] = useState([]);
  const [selected, setSelected] = useState({}); // { [index]: true }
  const [expandedHistory, setExpandedHistory] = useState({}); // { [index]: true }
  const [showDump, setShowDump] = useState(false);
  const [autoGenerateKey, setAutoGenerateKey] = useState(false);
  const [autoSaveOnRead, setAutoSaveOnRead] = useState(false);
  const [continuousScan, setContinuousScan] = useState(false);
  const [loopRunning, setLoopRunning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [scanNotice, setScanNotice] = useState(null); // { type: 'duplicate' | 'success', text }
  const loopRunningRef = useRef(false);
  const userStoppedRef = useRef(false);

  const [templates, setTemplates] = useState([]);
  const [activeTemplateId, setActiveTemplateId] = useState(null);
  const [templateForm, setTemplateForm] = useState(EMPTY_TEMPLATE_FORM);
  const [editingTemplateId, setEditingTemplateId] = useState(null); // null | 'new' | id
  const [showTemplates, setShowTemplates] = useState(false);
  const [showHistoryActions, setShowHistoryActions] = useState(false);
  const [showAppGroups, setShowAppGroups] = useState(false);
  const [showRenameApp, setShowRenameApp] = useState(false);
  const [renameAppText, setRenameAppText] = useState('');
  const [showLastReading, setShowLastReading] = useState(true);
  const [showPasteImport, setShowPasteImport] = useState(false);
  const [pasteJsonText, setPasteJsonText] = useState('');

  const [theme, setTheme] = useState(FACTORY_THEME);
  const [showThemeSettings, setShowThemeSettings] = useState(false);
  const [useFreePicker, setUseFreePicker] = useState(false);

  const [showMenu, setShowMenu] = useState(false);
  const [showChangeCredentials, setShowChangeCredentials] = useState(false);
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const activeTemplate = templates.find((t) => t.id === activeTemplateId) || null;

  useEffect(() => {
    (async () => {
      await initNfc();
      setSupported(await isNfcSupported());
      setEnabled(await isNfcEnabled());
      const saved = await AsyncStorage.getItem(STORAGE_KEY);
      if (saved) setHistory(JSON.parse(saved));
      const cfg = await AsyncStorage.getItem(CONFIG_KEY);
      if (cfg) {
        const parsed = JSON.parse(cfg);
        setApplicationName(parsed.applicationName || '');
        setDeviceProfile(parsed.deviceProfile || '');
      }
      const savedTemplates = await AsyncStorage.getItem(TEMPLATES_KEY);
      if (savedTemplates) setTemplates(JSON.parse(savedTemplates));
      const savedActiveId = await AsyncStorage.getItem(ACTIVE_TEMPLATE_KEY);
      if (savedActiveId) setActiveTemplateId(savedActiveId);
      const savedTheme = await AsyncStorage.getItem(THEME_KEY);
      if (savedTheme) setTheme(JSON.parse(savedTheme));
    })();
    return () => {
      cancelRead();
      stopNfcSession();
    };
  }, []);

  const persistHistory = useCallback(async (updated) => {
    setHistory(updated);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  }, []);

  const persistTemplates = useCallback(async (updated) => {
    setTemplates(updated);
    await AsyncStorage.setItem(TEMPLATES_KEY, JSON.stringify(updated));
  }, []);

  const persistTheme = useCallback(async (updated) => {
    setTheme(updated);
    await AsyncStorage.setItem(THEME_KEY, JSON.stringify(updated));
  }, []);

  const resetThemeToFactory = useCallback(() => {
    persistTheme(FACTORY_THEME);
  }, [persistTheme]);

  // Misma lógica que en LoginScreen (pide la contraseña actual como confirmación) — así el
  // dueño del celular puede cambiar las credenciales sin tener que cerrar sesión primero.
  const handleChangeCredentialsInApp = useCallback(async () => {
    const creds = await loadCredentials();
    if (currentPasswordInput !== creds.password) {
      Alert.alert('Contraseña actual incorrecta', 'Ingresá la contraseña actual para poder cambiarla.');
      return;
    }
    if (!newPassword.trim()) {
      Alert.alert('Falta la contraseña nueva', 'Escribí la nueva contraseña.');
      return;
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('No coinciden', 'La nueva contraseña y su confirmación no coinciden.');
      return;
    }
    const updated = { username: newUsername.trim() || creds.username, password: newPassword };
    await AsyncStorage.setItem(CREDENTIALS_KEY, JSON.stringify(updated));
    Alert.alert('Listo', 'Usuario y contraseña actualizados.');
    setShowChangeCredentials(false);
    setCurrentPasswordInput('');
    setNewUsername('');
    setNewPassword('');
    setConfirmPassword('');
  }, [currentPasswordInput, newUsername, newPassword, confirmPassword]);

  const bumpTemplateIndex = useCallback(async (templateId) => {
    setTemplates((prev) => {
      const updated = prev.map((t) => (t.id === templateId ? { ...t, nextIndex: t.nextIndex + 1 } : t));
      AsyncStorage.setItem(TEMPLATES_KEY, JSON.stringify(updated));
      return updated;
    });
  }, []);

  // --- Plantillas ---

  const startNewTemplate = useCallback(() => {
    setTemplateForm(EMPTY_TEMPLATE_FORM);
    setEditingTemplateId('new');
    setShowTemplates(true);
  }, []);

  const startEditTemplate = useCallback((t) => {
    setTemplateForm({ ...t, nextIndex: String(t.nextIndex) });
    setEditingTemplateId(t.id);
    setShowTemplates(true);
  }, []);

  const cancelTemplateForm = useCallback(() => {
    setEditingTemplateId(null);
  }, []);

  const saveTemplateForm = useCallback(async () => {
    if (!templateForm.name.trim() || !templateForm.deviceNamePrefix.trim()) {
      Alert.alert('Faltan datos', 'La plantilla necesita al menos un nombre y un prefijo de Device Name.');
      return;
    }
    const isNew = editingTemplateId === 'new';
    const id = isNew ? Date.now().toString() : editingTemplateId;
    const saved = {
      id,
      name: templateForm.name.trim(),
      deviceNamePrefix: templateForm.deviceNamePrefix.trim(),
      nextIndex: parseInt(templateForm.nextIndex, 10) || 0,
      description: templateForm.description,
      deviceProfile: templateForm.deviceProfile,
      application: templateForm.application,
      payloadCodec: templateForm.payloadCodec,
      fPort: templateForm.fPort,
      appKey: templateForm.appKey || DEFAULT_APP_KEY,
    };
    const updated = isNew ? [...templates, saved] : templates.map((t) => (t.id === id ? saved : t));
    await persistTemplates(updated);
    if (isNew && !activeTemplateId) {
      setActiveTemplateId(id);
      await AsyncStorage.setItem(ACTIVE_TEMPLATE_KEY, id);
    }
    setEditingTemplateId(null);
  }, [templateForm, editingTemplateId, templates, persistTemplates, activeTemplateId]);

  const deleteTemplateById = useCallback(
    (id) => {
      Alert.alert('Eliminar plantilla', '¿Seguro? Esto no se puede deshacer.', [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            const updated = templates.filter((t) => t.id !== id);
            await persistTemplates(updated);
            if (activeTemplateId === id) {
              setActiveTemplateId(null);
              await AsyncStorage.removeItem(ACTIVE_TEMPLATE_KEY);
            }
          },
        },
      ]);
    },
    [templates, persistTemplates, activeTemplateId]
  );

  const activateTemplate = useCallback(async (id) => {
    setActiveTemplateId(id);
    await AsyncStorage.setItem(ACTIVE_TEMPLATE_KEY, id);
  }, []);

  // Exporta todas las plantillas a un JSON compartible (Drive, etc.) para llevarlas a otro
  // celular sin tener que volver a escribir cada campo a mano.
  const exportTemplates = useCallback(async () => {
    if (templates.length === 0) {
      Alert.alert('No hay plantillas', 'Primero crea al menos una plantilla.');
      return;
    }
    try {
      const payload = JSON.stringify({ exportedAt: new Date().toISOString(), templates }, null, 2);
      const fileUri = FileSystem.documentDirectory + `plantillas_nfc_${Date.now()}.json`;
      await FileSystem.writeAsStringAsync(fileUri, payload, { encoding: FileSystem.EncodingType.UTF8 });

      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'application/json',
          dialogTitle: 'Guardar plantillas (elige Drive u otra app)',
        });
      } else {
        Alert.alert('Archivo generado', 'Guardado en: ' + fileUri);
      }
    } catch (e) {
      Alert.alert('No se pudo exportar', e.message);
    }
  }, [templates]);

  // Interpreta el texto JSON exportado por esta misma app (en este u otro celular) y agrega
  // las plantillas encontradas al historial de plantillas actual. Compartida entre el import
  // por selector de archivos y el import por texto pegado (ver más abajo).
  const applyImportedTemplatesJson = useCallback(
    async (rawText) => {
      const parsed = JSON.parse(rawText);
      const incoming = Array.isArray(parsed) ? parsed : parsed.templates;
      if (!Array.isArray(incoming) || incoming.length === 0) {
        Alert.alert('Archivo inválido', 'Este contenido no tiene plantillas reconocibles.');
        return;
      }

      // Se generan IDs nuevos para no pisar una plantilla existente con el mismo id (ej. si
      // se importa el mismo archivo dos veces). nextIndex SÍ se conserva tal cual viene en el
      // archivo, para que la numeración de Device Name siga donde había quedado en el otro
      // celular en vez de reiniciar en 0 y repetir nombres ya usados en terreno.
      const imported = incoming.map((t, idx) => ({
        id: `${Date.now()}_${idx}`,
        name: t.name || 'Plantilla importada',
        deviceNamePrefix: t.deviceNamePrefix || '',
        nextIndex: Number.isFinite(t.nextIndex) ? t.nextIndex : parseInt(t.nextIndex, 10) || 0,
        description: t.description || '',
        deviceProfile: t.deviceProfile || 'ClassA-OTAA',
        application: t.application || '',
        payloadCodec: t.payloadCodec || 'EM300-DI',
        fPort: t.fPort || '85',
        appKey: t.appKey || DEFAULT_APP_KEY,
      }));
      await persistTemplates([...templates, ...imported]);
      Alert.alert('Listo', `Se importaron ${imported.length} plantilla(s).`);
    },
    [templates, persistTemplates]
  );

  const importTemplates = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const fileUri = result.assets?.[0]?.uri;
      if (!fileUri) return;

      const content = await FileSystem.readAsStringAsync(fileUri);
      await applyImportedTemplatesJson(content);
    } catch (e) {
      Alert.alert('No se pudo importar', e.message);
    }
  }, [applyImportedTemplatesJson]);

  // Alternativa al selector de archivos: algunos celulares (ej. MIUI con el selector de
  // Android roto/limitado) no dejan navegar ni buscar archivos correctamente. Pegar el JSON
  // como texto (copiado desde Drive, un mail, WhatsApp, etc.) evita depender por completo del
  // selector nativo, que está fuera de nuestro control.
  const importTemplatesFromPastedText = useCallback(async () => {
    if (!pasteJsonText.trim()) {
      Alert.alert('Vacío', 'Pegá el contenido del archivo JSON de plantillas primero.');
      return;
    }
    try {
      await applyImportedTemplatesJson(pasteJsonText);
      setPasteJsonText('');
      setShowPasteImport(false);
    } catch (e) {
      Alert.alert('No se pudo importar', 'El texto pegado no es un JSON válido. Detalle: ' + e.message);
    }
  }, [pasteJsonText, applyImportedTemplatesJson]);

  // Interpreta un CSV con el mismo formato que exporta esta app (o el propio gateway UG67:
  // name,description,deveui,deviceprofile,application,payloadcodec,fport,appkey,...) y agrega
  // los sensores encontrados al historial local. Pensado para retomar en un celular nuevo que
  // no tiene historial propio, pero sí un CSV ya exportado desde otro celular (o descargado
  // del gateway). No trae el SN (esa columna no existe en el CSV del gateway) — queda vacío,
  // igual que ya se muestra "—" para sensores sin SN en el historial.
  const applyImportedHistoryCsv = useCallback(
    async (rawText) => {
      const rows = parseCsvToRows(rawText);
      if (rows.length < 2) {
        Alert.alert('Archivo vacío', 'Este CSV no tiene filas de sensores.');
        return;
      }
      const header = rows[0].map((h) => h.trim().toLowerCase());
      const euiIdx = header.indexOf('deveui');
      if (euiIdx === -1) {
        Alert.alert('Archivo inválido', 'Este CSV no tiene columna "deveui" — no parece un export de sensores.');
        return;
      }
      const idx = {
        name: header.indexOf('name'),
        description: header.indexOf('description'),
        deviceprofile: header.indexOf('deviceprofile'),
        application: header.indexOf('application'),
        payloadcodec: header.indexOf('payloadcodec'),
        fport: header.indexOf('fport'),
        appkey: header.indexOf('appkey'),
      };

      // Mismo criterio de duplicado que usa la lectura NFC: por Dev EUI, sin importar
      // mayúsculas/minúsculas. Evita repetir un sensor ya presente en este celular y también
      // filas repetidas dentro del propio archivo.
      const existingEuis = new Set(history.map((h) => (h.eui || '').trim().toUpperCase()));
      const importedEuis = new Set();
      const imported = [];
      let skipped = 0;

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const rawEui = euiIdx >= 0 ? row[euiIdx] : '';
        const eui = (rawEui || '').trim().toUpperCase();
        if (!eui || existingEuis.has(eui) || importedEuis.has(eui)) {
          if (eui) skipped++;
          continue;
        }
        importedEuis.add(eui);
        imported.push({
          eui,
          sn: '',
          deviceName: idx.name >= 0 ? row[idx.name] || '' : '',
          description: idx.description >= 0 ? row[idx.description] || '' : '',
          deviceProfile: idx.deviceprofile >= 0 ? row[idx.deviceprofile] || '' : '',
          applicationName: idx.application >= 0 ? row[idx.application] || '' : '',
          payloadCodec: (idx.payloadcodec >= 0 && row[idx.payloadcodec]) || 'EM300-DI',
          fPort: (idx.fport >= 0 && row[idx.fport]) || '85',
          appKey: idx.appkey >= 0 ? row[idx.appkey] || '' : '',
          savedAt: new Date().toISOString(),
        });
      }

      if (imported.length === 0) {
        Alert.alert(
          'Nada nuevo',
          skipped > 0
            ? `Los ${skipped} sensor(es) del archivo ya estaban en el historial.`
            : 'No se encontraron sensores válidos (con Dev EUI) en el archivo.'
        );
        return;
      }

      await persistHistory([...imported, ...history].slice(0, 500));
      Alert.alert(
        'Listo',
        `Se importaron ${imported.length} sensor(es).` +
          (skipped > 0 ? ` ${skipped} ya estaban en el historial y se omitieron.` : '')
      );
    },
    [history, persistHistory]
  );

  const importHistoryCsv = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const fileUri = result.assets?.[0]?.uri;
      if (!fileUri) return;

      const content = await FileSystem.readAsStringAsync(fileUri);
      await applyImportedHistoryCsv(content);
    } catch (e) {
      Alert.alert('No se pudo importar', e.message);
    }
  }, [applyImportedHistoryCsv]);

  // Apps como Drive comparten el archivo como URI "content://" en vez de una ruta local
  // "file://" — expo-file-system no puede leer ese esquema directo con readAsStringAsync
  // ("Unsupported scheme"), y el fetch() de RN tampoco lo resuelve bien en Android (rompe al
  // construir la Response). Sí sabe copiarlo con copyAsync (usa el ContentResolver de
  // Android por dentro) — se copia al caché local y de ahí se lee normal.
  const readSharedFileAsText = useCallback(async (uri) => {
    if (!uri.startsWith('content://')) return FileSystem.readAsStringAsync(uri);
    const dest = `${FileSystem.cacheDirectory}shared_import_${Date.now()}.json`;
    await FileSystem.copyAsync({ from: uri, to: dest });
    return FileSystem.readAsStringAsync(dest);
  }, []);

  // Recibe plantillas compartidas desde otra app (Drive, Gmail, WhatsApp, etc. → botón
  // "Compartir" → esta app), igual de directo que exportar comparte hacia afuera. Evita
  // depender del selector de archivos del sistema, que en algunos celulares (MIUI) no deja
  // navegar más allá de "Recientes" (ver importTemplatesFromPastedText arriba).
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  // Al volver de la app de origen (ej. Drive) tras compartir, el cambio de estado de la app
  // (background → active) dispara un refresco interno de expo-share-intent que puede volver
  // a emitir el MISMO contenido ya procesado — sin esta guarda, la plantilla se importaba dos
  // veces (una por el evento original, otra por ese refresco).
  const lastProcessedShareRef = useRef(null);
  useEffect(() => {
    if (!hasShareIntent) return;
    const signature = JSON.stringify(shareIntent);
    if (lastProcessedShareRef.current === signature) return;
    lastProcessedShareRef.current = signature;
    (async () => {
      try {
        const sharedFile = shareIntent?.files?.[0];
        const rawText = sharedFile ? await readSharedFileAsText(sharedFile.path) : shareIntent?.text;
        if (!rawText) {
          Alert.alert('Nada para importar', 'No se encontró texto ni archivo en lo compartido.');
          return;
        }
        // Lo compartido puede ser un JSON de plantillas o un CSV de historial (ej. exportado
        // desde otro celular) — se distingue por forma de contenido en vez de por mimeType,
        // que no siempre llega confiable desde otras apps (Drive, WhatsApp, etc.).
        const trimmed = rawText.trim();
        const looksLikeJson = trimmed.startsWith('{') || trimmed.startsWith('[');
        const firstLine = (trimmed.split(/\r\n|\n|\r/)[0] || '').toLowerCase();
        if (looksLikeJson) {
          await applyImportedTemplatesJson(rawText);
        } else if (firstLine.includes('deveui')) {
          await applyImportedHistoryCsv(rawText);
        } else {
          Alert.alert('Contenido no reconocido', 'Lo compartido no es ni un JSON de plantillas ni un CSV de sensores.');
        }
      } catch (e) {
        Alert.alert('No se pudo importar', 'Lo compartido no es válido. Detalle: ' + e.message);
      } finally {
        resetShareIntent();
      }
    })();
  }, [
    hasShareIntent,
    shareIntent,
    resetShareIntent,
    applyImportedTemplatesJson,
    applyImportedHistoryCsv,
    readSharedFileAsText,
  ]);

  // --- Lectura NFC ---

  // El escaneo continuo mantiene UNA sola llamada a performOneScan corriendo en loop durante
  // toda la sesión. Si performOneScan leyera los interruptores/plantilla directo de los
  // closures de React, quedaría "congelado" con los valores de cuando arrancó el loop, sin
  // enterarse de cambios hechos mientras ya está escaneando (ej. prender "Auto-guardar" a
  // mitad de una tanda de sensores). Por eso lee todo desde esta ref, que se actualiza en
  // cada render con los valores más recientes.
  const liveRef = useRef({});
  useEffect(() => {
    liveRef.current = {
      autoGenerateKey,
      autoSaveOnRead,
      activeTemplate,
      history,
      description,
      applicationName,
      deviceProfile,
      payloadCodec,
      fPort,
    };
  });

  // Procesa el resultado de una lectura (parseo, chequeo de duplicado, auto-guardado). Se
  // llama SIN esperar su resultado desde el loop de escaneo continuo — así el siguiente
  // requestTechnology() se vuelve a armar apenas se termina de leer el tag físico, sin
  // esperar a que además se guarde en AsyncStorage. Ese hueco (por chico que sea) es lo que
  // permitía que Android le ganara la mano a nuestra app con el selector nativo de NFC si el
  // usuario acercaba el siguiente sensor muy rápido.
  const processScanResult = useCallback(
    async (result) => {
      setLastReading(result);
      const detected = parseFieldsFromPages(result.pages);
      setEui(detected.eui);
      setSn(detected.sn);

      // Una lectura sin Dev EUI es una lectura fallida/incompleta (tag retirado muy rápido,
      // etc.) — no se puede confirmar si es un sensor nuevo o uno que ya está, así que no se
      // guarda de ninguna forma (ni auto ni por duplicado real). Antes esto se colaba: al no
      // haber EUI, el chequeo de duplicado quedaba en falso y lo guardaba igual, sin poder
      // identificarlo después.
      if (!detected.eui) {
        setScanNotice({
          type: 'duplicate',
          text: 'No se pudo leer el Dev EUI en esta lectura — no se guardó. Volvé a acercar el sensor.',
        });
        return;
      }

      const live = liveRef.current;
      const duplicate = live.history.some(
        (h) => (h.eui || '').trim().toUpperCase() === detected.eui.trim().toUpperCase()
      );

      const template = live.activeTemplate;
      const nextDeviceName = template
        ? `${template.deviceNamePrefix}${template.nextIndex}`
        : detected.sn
        ? `EM300-DI_${detected.sn}`
        : '';
      const nextDescription = template ? template.description : live.description;
      const nextApplication = template ? template.application : live.applicationName;
      const nextProfile = template ? template.deviceProfile : live.deviceProfile;
      const nextPayloadCodec = template ? template.payloadCodec : live.payloadCodec;
      const nextFPort = template ? template.fPort : live.fPort;
      const nextAppKey = live.autoGenerateKey ? generateAppKey() : (template ? template.appKey : DEFAULT_APP_KEY);

      setDeviceName(nextDeviceName);
      setDescription(nextDescription);
      setApplicationName(nextApplication);
      setDeviceProfile(nextProfile);
      setPayloadCodec(nextPayloadCodec);
      setFPort(nextFPort);
      setAppKey(nextAppKey);

      if (duplicate) {
        setScanNotice({
          type: 'duplicate',
          text: `Sensor ya en el historial (EUI ${detected.eui}) — no se agregó de nuevo.`,
        });
      } else if (live.autoSaveOnRead) {
        const entry = {
          ...result,
          eui: detected.eui,
          sn: detected.sn,
          appKey: nextAppKey,
          deviceName: nextDeviceName,
          description: nextDescription,
          applicationName: nextApplication,
          deviceProfile: nextProfile,
          payloadCodec: nextPayloadCodec,
          fPort: nextFPort,
          savedAt: new Date().toISOString(),
        };
        await persistHistory([entry, ...live.history].slice(0, 500));
        if (template) await bumpTemplateIndex(template.id);
        setScanNotice({ type: 'success', text: `Guardado automáticamente como "${nextDeviceName}". Listo para el siguiente sensor.` });
      }
    },
    [persistHistory, bumpTemplateIndex]
  );

  // Lee un solo tag. En modo escaneo continuo, esto se llama en loop sin que el usuario
  // tenga que tocar el botón entre un sensor y el siguiente.
  const performOneScan = useCallback(async () => {
    setScanProgress(0);
    setScanNotice(null);
    try {
      const result = await readTagOnce((pct) => setScanProgress(pct));
      // Ojo: no lleva "await" — el procesamiento (guardar, chequear duplicado) sigue en
      // paralelo mientras el loop ya vuelve a pedir la próxima tecnología NFC.
      processScanResult(result);
    } catch (e) {
      // Si el usuario detuvo el escaneo continuo a propósito, cancelTechnologyRequest()
      // hace que esta misma lectura falle — no hay que mostrar una alerta de error en ese caso.
      if (!userStoppedRef.current) {
        Alert.alert(
          'No se pudo leer el tag',
          'Acerca el celular al sensor y mantenlo firme unos segundos. Detalle: ' + e.message
        );
      }
    } finally {
      setScanProgress(0);
    }
  }, [processScanResult]);

  const stopContinuousScan = useCallback(() => {
    userStoppedRef.current = true;
    loopRunningRef.current = false;
    setLoopRunning(false);
    cancelRead();
    stopNfcSession();
  }, []);

  // Botón "Acercar y leer sensor": en modo normal hace una sola lectura. En modo escaneo
  // continuo, la primera pulsación arranca un loop de lecturas (uno detrás de otro sin
  // volver a tocar el botón) y una segunda pulsación lo detiene.
  //
  // startNfcSession() se llama UNA sola vez al arrancar (no en cada lectura individual):
  // deja el modo lector NFC prendido de forma continua durante toda la tanda, evitando el
  // hueco que le daba pie a Android a mostrar su selector de apps entre un sensor y el
  // siguiente.
  const handleScanButtonPress = useCallback(async () => {
    if (!continuousScan) {
      setScanning(true);
      await startNfcSession();
      await performOneScan();
      await stopNfcSession();
      setScanning(false);
      return;
    }

    if (loopRunningRef.current) {
      stopContinuousScan();
      return;
    }

    userStoppedRef.current = false;
    loopRunningRef.current = true;
    setLoopRunning(true);
    setScanning(true);
    await startNfcSession();
    while (loopRunningRef.current) {
      await performOneScan();
    }
    setScanning(false);
  }, [continuousScan, performOneScan, stopContinuousScan]);

  // Si el usuario apaga el interruptor de escaneo continuo mientras hay un loop corriendo,
  // lo detenemos para no dejarlo armado esperando un tag de forma invisible.
  useEffect(() => {
    if (!continuousScan && loopRunningRef.current) {
      stopContinuousScan();
    }
  }, [continuousScan, stopContinuousScan]);

  const saveReading = useCallback(async () => {
    if (!lastReading) return;

    // Sin Dev EUI no hay forma confiable de identificar el sensor (ni de detectar si ya
    // está guardado) — se rechaza en vez de guardar una entrada sin forma de reconocerla.
    if (!eui) {
      setScanNotice({ type: 'duplicate', text: 'Falta el Dev EUI — no se guardó. Volvé a leer el sensor.' });
      return;
    }

    // Evita duplicados: un sensor ya guardado (mismo EUI) no se vuelve a agregar. El aviso es
    // solo texto, no invasivo — no requiere aceptar nada.
    const key = eui.trim().toUpperCase();
    const alreadyExists = history.some((h) => (h.eui || '').trim().toUpperCase() === key);
    if (alreadyExists) {
      setScanNotice({ type: 'duplicate', text: `Sensor ya en el historial (EUI ${key}) — no se agregó de nuevo.` });
      return;
    }

    const entry = {
      ...lastReading,
      eui,
      sn,
      appKey,
      deviceName,
      description,
      applicationName: applicationName.trim(),
      deviceProfile: deviceProfile.trim(),
      payloadCodec,
      fPort,
      savedAt: new Date().toISOString(),
    };
    await persistHistory([entry, ...history].slice(0, 500));
    // Guarda estos dos como sugerencia para el próximo sensor cuando no hay plantilla activa.
    // Trim: un espacio de más acá se propaga a todo sensor nuevo hasta que alguien lo note.
    await AsyncStorage.setItem(
      CONFIG_KEY,
      JSON.stringify({ applicationName: applicationName.trim(), deviceProfile: deviceProfile.trim() })
    );
    if (activeTemplate) await bumpTemplateIndex(activeTemplate.id);
    setScanNotice({ type: 'success', text: 'Sensor agregado al historial.' });
  }, [
    lastReading,
    eui,
    sn,
    appKey,
    deviceName,
    description,
    applicationName,
    deviceProfile,
    payloadCodec,
    fPort,
    history,
    persistHistory,
    activeTemplate,
    bumpTemplateIndex,
  ]);

  const toggleSelected = useCallback((idx) => {
    setSelected((prev) => ({ ...prev, [idx]: !prev[idx] }));
  }, []);

  const selectedCount = Object.values(selected).filter(Boolean).length;
  const allSelected = history.length > 0 && selectedCount === history.length;

  const toggleSelectAll = useCallback(() => {
    if (allSelected) {
      setSelected({});
    } else {
      const all = {};
      history.forEach((_, idx) => {
        all[idx] = true;
      });
      setSelected(all);
    }
  }, [allSelected, history]);

  // Agrupa el historial por Application (nombre ya ingresado en cada sensor, no la plantilla
  // actual) para poder seleccionar de una vez todos los sensores de una misma Application y
  // exportar solo esos, sin tener que tildarlos uno por uno.
  const applicationGroups = useMemo(() => {
    const byName = new Map();
    history.forEach((h, idx) => {
      const name = (h.applicationName || '').trim() || '(sin application)';
      if (!byName.has(name)) byName.set(name, []);
      byName.get(name).push(idx);
    });
    return Array.from(byName.entries())
      .map(([name, indices]) => ({ name, indices }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [history]);

  const toggleSelectByApplication = useCallback((indices) => {
    const allGroupSelected = indices.every((idx) => selected[idx]);
    setSelected((prev) => {
      const next = { ...prev };
      indices.forEach((idx) => {
        if (allGroupSelected) delete next[idx];
        else next[idx] = true;
      });
      return next;
    });
  }, [selected]);

  const generateKeys = useCallback(async () => {
    if (history.length === 0) {
      Alert.alert('Historial vacío', 'Primero guarda al menos un sensor.');
      return;
    }
    const targetAll = selectedCount === 0;
    const scopeLabel = targetAll ? `los ${history.length} sensores` : `${selectedCount} sensor(es) seleccionado(s)`;

    Alert.alert(
      'Generar nueva App Key',
      `Se va a generar una clave nueva (distinta para cada sensor) para ${scopeLabel}. ¿Confirmar?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Confirmar',
          onPress: async () => {
            const updated = history.map((h, idx) => {
              const applies = targetAll || selected[idx];
              return applies ? { ...h, appKey: generateAppKey() } : h;
            });
            await persistHistory(updated);
            setSelected({});
            Alert.alert('Listo', 'App Key(s) generada(s).');
          },
        },
      ]
    );
  }, [history, selected, selectedCount, persistHistory]);

  const renameApplication = useCallback(async () => {
    if (selectedCount === 0) {
      Alert.alert('Nada seleccionado', 'Marca al menos un sensor del historial (a mano o con "Por Application") antes de cambiar la Application.');
      return;
    }
    const newName = renameAppText.trim();
    if (!newName) {
      Alert.alert('Falta el nombre', 'Escribe el nuevo nombre de Application.');
      return;
    }

    Alert.alert(
      'Cambiar Application',
      `Se va a cambiar la Application de ${selectedCount} sensor(es) seleccionado(s) a "${newName}". ¿Confirmar?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Confirmar',
          onPress: async () => {
            const updated = history.map((h, idx) => (selected[idx] ? { ...h, applicationName: newName } : h));
            await persistHistory(updated);
            setSelected({});
            setRenameAppText('');
            Alert.alert('Listo', 'Application actualizada.');
          },
        },
      ]
    );
  }, [history, selected, selectedCount, renameAppText, persistHistory]);

  const exportToFile = useCallback(async () => {
    if (history.length === 0) {
      Alert.alert('Historial vacío', 'No hay nada que exportar todavía.');
      return;
    }
    const targetAll = selectedCount === 0;
    const toExport = targetAll ? history : history.filter((_, idx) => selected[idx]);
    const missing = toExport.filter((h) => !h.deviceName || !h.applicationName || !h.deviceProfile || !h.eui);
    if (missing.length > 0) {
      Alert.alert(
        'Faltan datos',
        `${missing.length} sensor(es) no tienen Dev EUI, Device Name, Application o Device Profile asignados. Edítalos antes de exportar (toca el sensor en el historial).`
      );
      return;
    }

    // Formato confirmado contra un CSV real exportado del gateway UG67
    // (UG67-...-devices_example.csv): el orden es deviceprofile antes que application, y
    // hay columnas adicionales (payloadcodec, fport, devaddr, nwkskey, appskey) aunque estén
    // vacías. payloadcodec y fport ahora vienen de la plantilla (o del campo editable), con
    // "EM300-DI"/"85" como respaldo. devaddr/nwkskey/appskey van vacíos: se completan solos
    // al hacer join OTAA.
    const header =
      'name,description,deveui,deviceprofile,application,payloadcodec,fport,appkey,devaddr,nwkskey,appskey\n';
    const rows = toExport
      .map((h) => {
        // h.nota es el nombre legado del campo Description, de antes de que existiera la
        // plantilla — se sigue leyendo para no perder historiales guardados previamente.
        const desc = h.description ?? h.nota ?? '';
        return [
          h.deviceName,
          desc,
          h.eui || '',
          h.deviceProfile,
          h.applicationName,
          h.payloadCodec || 'EM300-DI',
          h.fPort || '85',
          h.appKey || '',
          '',
          '',
          '',
        ]
          .map((v) => {
            // Trim: un espacio de más al final (ej. "sensores-planta ", típico de un typo en
            // la plantilla) hace que el valor ya no matchee ningún Application/Device Profile
            // existente en el gateway y rechaza la fila — ver hallazgo 2026-08-05.
            const s = String(v).trim();
            // Comillas solo si el campo las necesita (coma, comilla o salto de línea) — el
            // propio gateway UG67 exporta sin comillas cuando no hacen falta, y su importador
            // no parece sacarlas si están de más: un deveui `"24E1...C1C"` le llega con las
            // comillas incluidas y falla la validación de largo/formato, rechazando la fila.
            return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
          })
          .join(',');
      })
      .join('\n');
    const csv = header + rows;

    try {
      const fileUri = FileSystem.documentDirectory + `sensores_ug67_${Date.now()}.csv`;
      await FileSystem.writeAsStringAsync(fileUri, csv, { encoding: FileSystem.EncodingType.UTF8 });

      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'text/csv',
          dialogTitle: 'Guardar archivo de sensores (elige Drive u otra app)',
        });
      } else {
        Alert.alert('Archivo generado', 'Guardado en: ' + fileUri);
      }
    } catch (e) {
      Alert.alert('No se pudo exportar', e.message);
    }
  }, [history, selected, selectedCount]);

  const updateHistoryField = useCallback(
    (idx, field, value) => {
      const updated = history.map((h, i) => (i === idx ? { ...h, [field]: value } : h));
      setHistory(updated);
    },
    [history]
  );

  const commitHistoryEdit = useCallback(async () => {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(history));
  }, [history]);

  const clearHistory = useCallback(async () => {
    Alert.alert('Borrar historial', '¿Seguro? Esto no se puede deshacer.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          await AsyncStorage.removeItem(STORAGE_KEY);
          setHistory([]);
          setSelected({});
        },
      },
    ]);
  }, []);

  const deleteHistoryItem = useCallback(
    (idx) => {
      const item = history[idx];
      Alert.alert(
        'Eliminar sensor',
        `¿Eliminar "${item?.deviceName || item?.eui || '(sin nombre)'}" del historial? Esto no se puede deshacer.`,
        [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Eliminar',
            style: 'destructive',
            onPress: async () => {
              const updated = history.filter((_, i) => i !== idx);
              await persistHistory(updated);
              setSelected({});
              setExpandedHistory({});
            },
          },
        ]
      );
    },
    [history, persistHistory]
  );

  if (supported === false) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>Este celular no tiene hardware NFC.</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={[styles.container, { backgroundColor: theme.background }]}>
      <View style={styles.headerTopRow}>
        <Image source={require('../assets/xiriox-logo.png')} style={styles.headerLogo} resizeMode="contain" />
        <View style={styles.headerMenuWrap}>
          <TouchableOpacity onPress={() => setShowMenu((v) => !v)} style={{ padding: 6 }}>
            <Ionicons name="menu-outline" size={28} color={theme.primary} />
          </TouchableOpacity>
          {showMenu && (
            <View style={styles.menuDropdown}>
              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => {
                  setShowThemeSettings(true);
                  setShowMenu(false);
                }}
              >
                <Text style={styles.menuItemText}>🎨 Personalizar colores</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => {
                  setShowChangeCredentials(true);
                  setShowMenu(false);
                }}
              >
                <Text style={styles.menuItemText}>🔑 Cambiar usuario/contraseña</Text>
              </TouchableOpacity>
              {onLogout && (
                <TouchableOpacity
                  style={[styles.menuItem, { borderBottomWidth: 0 }]}
                  onPress={() => {
                    setShowMenu(false);
                    onLogout();
                  }}
                >
                  <Text style={styles.menuItemText}>🚪 Cerrar sesión</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      </View>
      <Text style={[styles.title, { color: theme.primary }]}>Lector NFC LoRaWAN</Text>

      {showChangeCredentials && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>🔑 Cambiar usuario/contraseña</Text>
          <Text style={styles.label}>Contraseña actual</Text>
          <PasswordField
            value={currentPasswordInput}
            onChangeText={setCurrentPasswordInput}
            placeholder="Contraseña actual"
          />
          <Text style={styles.label}>Nuevo usuario (opcional)</Text>
          <TextInput
            style={styles.input}
            value={newUsername}
            onChangeText={setNewUsername}
            autoCapitalize="none"
            placeholder="Dejar vacío para no cambiarlo"
          />
          <Text style={styles.label}>Nueva contraseña</Text>
          <PasswordField value={newPassword} onChangeText={setNewPassword} placeholder="Nueva contraseña" />
          <Text style={styles.label}>Confirmar nueva contraseña</Text>
          <PasswordField
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            placeholder="Repetir nueva contraseña"
          />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <TouchableOpacity
              style={[styles.secondaryButton, { backgroundColor: '#94a3b8' }]}
              onPress={() => setShowChangeCredentials(false)}
            >
              <Text style={styles.secondaryButtonText}>Cancelar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.exportButton, { backgroundColor: theme.primary }]}
              onPress={handleChangeCredentialsInApp}
            >
              <Text style={styles.secondaryButtonText}>Guardar cambios</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {showThemeSettings && (
      <View style={styles.card}>
        <TouchableOpacity onPress={() => setShowThemeSettings((v) => !v)}>
          <Text style={styles.cardTitle}>🎨 Personalizar colores ▲</Text>
        </TouchableOpacity>

        {showThemeSettings && (
          <>
            <Text style={styles.label}>Combinaciones rápidas</Text>
            <View style={styles.presetsRow}>
              {PRESET_THEMES.map((preset) => (
                <TouchableOpacity
                  key={preset.name}
                  style={[styles.presetSwatch, { backgroundColor: preset.primary }]}
                  onPress={() => persistTheme({ background: preset.background, primary: preset.primary, secondary: preset.secondary })}
                >
                  {theme.primary === preset.primary && theme.background === preset.background && (
                    <Text style={styles.presetCheck}>✓</Text>
                  )}
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity onPress={() => setUseFreePicker((v) => !v)} style={{ marginTop: 8 }}>
              <Text style={styles.linkText}>{useFreePicker ? 'Ocultar selector libre' : 'Elegir color libre'}</Text>
            </TouchableOpacity>

            {useFreePicker && (
              <View style={{ marginTop: 10 }}>
                <Text style={styles.miniLabel}>Fondo</Text>
                <HueSlider
                  hue={hexToHue(theme.background)}
                  onChange={(hue) => persistTheme({ ...theme, background: backgroundFromHue(hue) })}
                />
                <Text style={styles.miniLabel}>Acento principal (título, botón, tarjetas)</Text>
                <HueSlider
                  hue={hexToHue(theme.primary)}
                  onChange={(hue) => persistTheme({ ...theme, primary: accentFromHue(hue) })}
                />
                <Text style={styles.miniLabel}>Botones secundarios</Text>
                <HueSlider
                  hue={hexToHue(theme.secondary)}
                  onChange={(hue) => persistTheme({ ...theme, secondary: accentFromHue(hue) })}
                />
              </View>
            )}

            <TouchableOpacity onPress={resetThemeToFactory} style={{ marginTop: 14 }}>
              <Text style={styles.resetLinkText}>Restablecer a valores de fábrica</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
      )}

      {enabled === false && (
        <Text style={styles.warnText}>
          NFC está desactivado en el celular. Actívalo en Ajustes → Conexiones → NFC.
        </Text>
      )}

      <TouchableOpacity
        style={[styles.button, { backgroundColor: theme.primary }, scanning && !continuousScan && styles.buttonDisabled]}
        onPress={handleScanButtonPress}
        disabled={scanning && !continuousScan}
      >
        {scanning && !continuousScan ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.buttonText}>
            {continuousScan
              ? loopRunning
                ? 'Detener escaneo continuo'
                : 'Iniciar escaneo continuo'
              : 'Acercar y leer sensor'}
          </Text>
        )}
      </TouchableOpacity>

      {scanning && (
        <>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${scanProgress}%` }]} />
          </View>
          <Text style={styles.progressText}>Leyendo… {scanProgress}%</Text>
        </>
      )}

      {scanNotice && (
        <Text style={scanNotice.type === 'duplicate' ? styles.noticeDuplicate : styles.noticeSuccess}>
          {scanNotice.type === 'duplicate' ? '⚠️ ' : '✅ '}
          {scanNotice.text}
        </Text>
      )}

      <Text style={styles.compactInfoText}>
        Plantilla activa: {activeTemplate ? activeTemplate.name : 'ninguna (modo manual)'}
      </Text>

      <View style={styles.compactSwitchRow}>
        <Text style={styles.compactSwitchLabel}>Escaneo continuo</Text>
        <Switch
          style={styles.compactSwitch}
          value={continuousScan}
          onValueChange={setContinuousScan}
          disabled={loopRunning}
        />
      </View>

      <View style={styles.compactSwitchRow}>
        <Text style={styles.compactSwitchLabel}>Auto-guardar al leer</Text>
        <Switch style={styles.compactSwitch} value={autoSaveOnRead} onValueChange={setAutoSaveOnRead} />
      </View>

      <View style={styles.compactSwitchRow}>
        <Text style={styles.compactSwitchLabel}>App Key aleatoria (no la de plantilla)</Text>
        <Switch style={styles.compactSwitch} value={autoGenerateKey} onValueChange={setAutoGenerateKey} />
      </View>

      <View style={[styles.card, { marginBottom: 0 }]}>
        <TouchableOpacity onPress={() => setShowTemplates((v) => !v)}>
          <Text style={styles.cardTitle}>
            Plantillas ({templates.length}) {showTemplates ? '▲' : '▼'}
          </Text>
        </TouchableOpacity>

        {showTemplates && (
          <>
            {templates.map((t) => (
              <View key={t.id} style={[styles.templateRow, t.id === activeTemplateId && styles.templateRowActive]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.templateName}>
                    {t.id === activeTemplateId ? '● ' : '○ '}
                    {t.name}
                  </Text>
                  <Text style={styles.mono}>
                    Próximo nombre: {t.deviceNamePrefix}
                    {t.nextIndex} · {t.deviceProfile} · {t.payloadCodec}
                  </Text>
                </View>
                <TouchableOpacity style={styles.smallButton} onPress={() => activateTemplate(t.id)}>
                  <Text style={styles.smallButtonText}>Usar</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.smallButton} onPress={() => startEditTemplate(t)}>
                  <Text style={styles.smallButtonText}>Editar</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.smallButton, styles.smallButtonDanger]} onPress={() => deleteTemplateById(t.id)}>
                  <Text style={styles.smallButtonText}>Eliminar</Text>
                </TouchableOpacity>
              </View>
            ))}

            {editingTemplateId === null ? (
              <>
                <TouchableOpacity style={styles.saveButton} onPress={startNewTemplate}>
                  <Text style={styles.buttonText}>+ Nueva plantilla</Text>
                </TouchableOpacity>
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                  <TouchableOpacity style={[styles.secondaryButton, { backgroundColor: theme.secondary }]} onPress={exportTemplates}>
                    <Text style={styles.secondaryButtonText}>Exportar plantillas</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.exportButton, { backgroundColor: theme.primary }]} onPress={importTemplates}>
                    <Text style={styles.secondaryButtonText}>Importar plantillas</Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity onPress={() => setShowPasteImport((v) => !v)} style={{ marginTop: 10 }}>
                  <Text style={styles.linkText}>
                    {showPasteImport ? 'Ocultar' : '¿No funciona el selector de archivos? Pegar JSON a mano'}
                  </Text>
                </TouchableOpacity>

                {showPasteImport && (
                  <View style={{ marginTop: 8 }}>
                    <Text style={styles.label}>
                      Pegá acá el contenido del archivo .json exportado (copialo desde Drive, un
                      mail, WhatsApp, etc.)
                    </Text>
                    <TextInput
                      style={[styles.input, { minHeight: 100, textAlignVertical: 'top' }]}
                      value={pasteJsonText}
                      onChangeText={setPasteJsonText}
                      placeholder='{"templates": [...]}'
                      multiline
                      autoCapitalize="none"
                    />
                    <TouchableOpacity style={styles.saveButton} onPress={importTemplatesFromPastedText}>
                      <Text style={styles.buttonText}>Importar JSON pegado</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </>
            ) : (
              <View style={styles.templateForm}>
                <Text style={styles.label}>Nombre de la plantilla</Text>
                <TextInput
                  style={styles.input}
                  value={templateForm.name}
                  onChangeText={(v) => setTemplateForm((f) => ({ ...f, name: v }))}
                  placeholder="ej: Sensores planta frío"
                />

                <Text style={styles.label}>Prefijo de Device Name (se le agrega un número que nunca se repite)</Text>
                <TextInput
                  style={styles.input}
                  value={templateForm.deviceNamePrefix}
                  onChangeText={(v) => setTemplateForm((f) => ({ ...f, deviceNamePrefix: v }))}
                  placeholder="ej: EM300-DI-915M"
                />

                <Text style={styles.label}>Próximo número a usar</Text>
                <TextInput
                  style={styles.input}
                  value={templateForm.nextIndex}
                  onChangeText={(v) => setTemplateForm((f) => ({ ...f, nextIndex: v.replace(/[^0-9]/g, '') }))}
                  keyboardType="number-pad"
                />

                <Text style={styles.label}>Description</Text>
                <TextInput
                  style={styles.input}
                  value={templateForm.description}
                  onChangeText={(v) => setTemplateForm((f) => ({ ...f, description: v }))}
                  placeholder="ej: Sensores LoRaWAN EM300-DI"
                />

                <Text style={styles.label}>Device-Profile</Text>
                <OptionChips
                  options={DEVICE_PROFILE_OPTIONS}
                  value={templateForm.deviceProfile}
                  onSelect={(v) => setTemplateForm((f) => ({ ...f, deviceProfile: v }))}
                />
                <TextInput
                  style={styles.input}
                  value={templateForm.deviceProfile}
                  onChangeText={(v) => setTemplateForm((f) => ({ ...f, deviceProfile: v }))}
                />

                <Text style={styles.label}>Application (creada en el gateway)</Text>
                <TextInput
                  style={styles.input}
                  value={templateForm.application}
                  onChangeText={(v) => setTemplateForm((f) => ({ ...f, application: v }))}
                  placeholder="ej: sensores-planta"
                />

                <Text style={styles.label}>Payload Codec</Text>
                <OptionChips
                  options={PAYLOAD_CODEC_OPTIONS}
                  value={templateForm.payloadCodec}
                  onSelect={(v) => setTemplateForm((f) => ({ ...f, payloadCodec: v }))}
                />
                <TextInput
                  style={styles.input}
                  value={templateForm.payloadCodec}
                  onChangeText={(v) => setTemplateForm((f) => ({ ...f, payloadCodec: v }))}
                />

                <Text style={styles.label}>fPort</Text>
                <TextInput
                  style={styles.input}
                  value={templateForm.fPort}
                  onChangeText={(v) => setTemplateForm((f) => ({ ...f, fPort: v.replace(/[^0-9]/g, '') }))}
                  keyboardType="number-pad"
                />

                <Text style={styles.label}>Application Key (misma que el template de ToolBox usado para grabar)</Text>
                <TextInput
                  style={styles.input}
                  value={templateForm.appKey}
                  onChangeText={(v) => setTemplateForm((f) => ({ ...f, appKey: v }))}
                  autoCapitalize="characters"
                />

                <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                  <TouchableOpacity style={[styles.secondaryButton, { backgroundColor: '#94a3b8' }]} onPress={cancelTemplateForm}>
                    <Text style={styles.secondaryButtonText}>Cancelar</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.exportButton, { backgroundColor: theme.primary }]} onPress={saveTemplateForm}>
                    <Text style={styles.secondaryButtonText}>Guardar plantilla</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </>
        )}
      </View>

      {lastReading && (
        <View style={styles.card}>
          <TouchableOpacity onPress={() => setShowLastReading((v) => !v)}>
            <Text style={styles.cardTitle}>
              Última lectura {showLastReading ? '▲' : '▼'}
            </Text>
          </TouchableOpacity>

          {!showLastReading && (
            <Text style={styles.mono}>{deviceName || eui || '—'} (tocá para expandir)</Text>
          )}

          {showLastReading && (
            <>
          <Text style={styles.mono}>ID tag: {lastReading.id || '—'}</Text>
          <Text style={styles.mono}>Páginas leídas: {lastReading.pages.length}</Text>

          <Text style={styles.label}>Dev EUI (leído del sensor)</Text>
          <TextInput style={styles.input} value={eui} onChangeText={setEui} autoCapitalize="characters" />

          <Text style={styles.label}>SN (Serial Number)</Text>
          <TextInput style={styles.input} value={sn} onChangeText={setSn} autoCapitalize="characters" />

          <Text style={styles.label}>Device Name (nunca se repite)</Text>
          <TextInput style={styles.input} value={deviceName} onChangeText={setDeviceName} placeholder="ej: EM300-DI-915M0" />

          <Text style={styles.label}>Description</Text>
          <TextInput style={styles.input} value={description} onChangeText={setDescription} placeholder="ej: Sensores LoRaWAN EM300-DI" />

          <Text style={styles.label}>Device-Profile</Text>
          <OptionChips options={DEVICE_PROFILE_OPTIONS} value={deviceProfile} onSelect={setDeviceProfile} />
          <TextInput style={styles.input} value={deviceProfile} onChangeText={setDeviceProfile} placeholder="ej: ClassA-OTAA" />

          <Text style={styles.label}>Application (creada en el gateway)</Text>
          <TextInput style={styles.input} value={applicationName} onChangeText={setApplicationName} placeholder="ej: sensores-planta" />

          <Text style={styles.label}>Payload Codec</Text>
          <OptionChips options={PAYLOAD_CODEC_OPTIONS} value={payloadCodec} onSelect={setPayloadCodec} />
          <TextInput style={styles.input} value={payloadCodec} onChangeText={setPayloadCodec} />

          <Text style={styles.label}>fPort</Text>
          <TextInput style={styles.input} value={fPort} onChangeText={(v) => setFPort(v.replace(/[^0-9]/g, ''))} keyboardType="number-pad" />

          <Text style={styles.label}>App Key (de la plantilla activa; edítala si hace falta)</Text>
          <TextInput style={styles.input} value={appKey} onChangeText={setAppKey} autoCapitalize="characters" />

          <TouchableOpacity onPress={() => setShowDump((v) => !v)} style={{ marginTop: 10 }}>
            <Text style={styles.linkText}>{showDump ? 'Ocultar volcado crudo' : 'Ver volcado crudo (64 páginas)'}</Text>
          </TouchableOpacity>

          {showDump && (
            <View style={styles.pagesBox}>
              {lastReading.pages.map((p) => (
                <Text key={p.page} style={styles.hexLine}>
                  [{String(p.page).padStart(2, '0')}] {p.hex}
                </Text>
              ))}
            </View>
          )}

          <TouchableOpacity style={styles.saveButton} onPress={saveReading}>
            <Text style={styles.buttonText}>Guardar en historial</Text>
          </TouchableOpacity>
            </>
          )}
        </View>
      )}

      <View style={styles.historyHeader}>
        <TouchableOpacity onPress={() => setShowHistoryActions((v) => !v)}>
          <Text style={styles.cardTitle}>
            Historial local ({history.length}) {showHistoryActions ? '▲' : '▼'}
          </Text>
        </TouchableOpacity>
        {history.length > 0 && (
          <TouchableOpacity onPress={clearHistory}>
            <Text style={styles.clearText}>Borrar todo</Text>
          </TouchableOpacity>
        )}
      </View>

      {showHistoryActions && (
        <>
          <View style={{ flexDirection: 'row', gap: 10, marginBottom: 10 }}>
            <TouchableOpacity style={[styles.exportButton, { backgroundColor: theme.primary }]} onPress={importHistoryCsv}>
              <Text style={styles.secondaryButtonText}>Importar CSV → Historial</Text>
            </TouchableOpacity>
          </View>
          {history.length > 0 && (
            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 16 }}>
              <TouchableOpacity style={[styles.secondaryButton, { backgroundColor: theme.secondary }]} onPress={generateKeys}>
                <Text style={styles.secondaryButtonText}>
                  {selectedCount === 0 ? 'Generar App Key (todos)' : `Generar App Key (${selectedCount} sel.)`}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.exportButton, { backgroundColor: theme.primary }]} onPress={exportToFile}>
                <Text style={styles.secondaryButtonText}>
                  {selectedCount === 0 ? 'Exportar CSV → Drive (todos)' : `Exportar CSV → Drive (${selectedCount} sel.)`}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </>
      )}

      {history.length > 0 && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
          <TouchableOpacity onPress={toggleSelectAll}>
            <Text>
              <Text style={styles.checkboxGlyph}>{allSelected ? '☑' : '☐'}</Text>
              <Text style={styles.mono}> Seleccionar todos</Text>
            </Text>
          </TouchableOpacity>
          <View style={{ flexDirection: 'row', gap: 14 }}>
            <TouchableOpacity onPress={() => setShowAppGroups((v) => !v)}>
              <Text style={styles.linkText}>
                Por Application ({applicationGroups.length}) {showAppGroups ? '▲' : '▼'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setShowRenameApp((v) => !v)}>
              <Text style={styles.linkText}>
                Cambiar Application {showRenameApp ? '▲' : '▼'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {showAppGroups && history.length > 0 && (
        <View style={{ marginBottom: 10 }}>
          {applicationGroups.map(({ name, indices }) => {
            const groupSelected = indices.every((idx) => selected[idx]);
            return (
              <TouchableOpacity key={name} onPress={() => toggleSelectByApplication(indices)} style={{ marginBottom: 6 }}>
                <Text>
                  <Text style={styles.checkboxGlyph}>{groupSelected ? '☑' : '☐'}</Text>
                  <Text style={styles.mono}>
                    {' '}
                    {name} ({indices.length})
                  </Text>
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {showRenameApp && history.length > 0 && (
        <View style={{ marginBottom: 14 }}>
          <Text style={styles.miniLabel}>
            Nuevo nombre de Application para {selectedCount === 0 ? 'los sensores que selecciones' : `${selectedCount} sensor(es) seleccionado(s)`}
          </Text>
          <TextInput
            style={styles.miniInput}
            value={renameAppText}
            onChangeText={setRenameAppText}
            placeholder="ej. sensores-planta"
            autoCapitalize="none"
          />
          <TouchableOpacity style={[styles.secondaryButton, { backgroundColor: theme.secondary, marginTop: 8 }]} onPress={renameApplication}>
            <Text style={styles.secondaryButtonText}>Aplicar a seleccionados</Text>
          </TouchableOpacity>
        </View>
      )}

      {history.map((h, i) => {
        const expanded = !!expandedHistory[i];
        return (
          <View key={i} style={[styles.historyItem, selected[i] && styles.historyItemSelected]}>
            <View style={styles.historyCompactRow}>
              <TouchableOpacity onPress={() => toggleSelected(i)} style={{ padding: 4 }}>
                <Text style={styles.checkboxGlyph}>{selected[i] ? '☑' : '☐'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{ flex: 1 }}
                onPress={() => setExpandedHistory((prev) => ({ ...prev, [i]: !prev[i] }))}
              >
                <Text style={styles.historyCompactName}>{h.deviceName || '(sin nombre)'}</Text>
                <Text style={styles.mono}>EUI: {h.eui || '—'}</Text>
              </TouchableOpacity>
              <Text style={styles.mono}>{expanded ? '▲' : '▼'}</Text>
            </View>

            {expanded && (
              <>
                <Text style={styles.mono}>SN: {h.sn || '—'}</Text>
                <Text style={styles.mono}>AppKey: {h.appKey || '—'}</Text>
                <Text style={styles.mono}>{h.savedAt}</Text>

                <Text style={styles.miniLabel}>Device Name</Text>
                <TextInput
                  style={styles.miniInput}
                  value={h.deviceName || ''}
                  onChangeText={(v) => updateHistoryField(i, 'deviceName', v)}
                  onBlur={commitHistoryEdit}
                  placeholder="ej: EM300-DI-915M0"
                />
                <Text style={styles.miniLabel}>Description</Text>
                <TextInput
                  style={styles.miniInput}
                  value={h.description ?? h.nota ?? ''}
                  onChangeText={(v) => updateHistoryField(i, 'description', v)}
                  onBlur={commitHistoryEdit}
                  placeholder="ej: Sensores LoRaWAN EM300-DI"
                />
                <Text style={styles.miniLabel}>Application</Text>
                <TextInput
                  style={styles.miniInput}
                  value={h.applicationName || ''}
                  onChangeText={(v) => updateHistoryField(i, 'applicationName', v)}
                  onBlur={commitHistoryEdit}
                  placeholder="ej: sensores-planta"
                />
                <Text style={styles.miniLabel}>Device Profile</Text>
                <TextInput
                  style={styles.miniInput}
                  value={h.deviceProfile || ''}
                  onChangeText={(v) => updateHistoryField(i, 'deviceProfile', v)}
                  onBlur={commitHistoryEdit}
                  placeholder="ej: ClassA-OTAA"
                />
                <Text style={styles.miniLabel}>Payload Codec</Text>
                <TextInput
                  style={styles.miniInput}
                  value={h.payloadCodec || ''}
                  onChangeText={(v) => updateHistoryField(i, 'payloadCodec', v)}
                  onBlur={commitHistoryEdit}
                  placeholder="ej: EM300-DI"
                />
                <Text style={styles.miniLabel}>fPort</Text>
                <TextInput
                  style={styles.miniInput}
                  value={h.fPort || ''}
                  onChangeText={(v) => updateHistoryField(i, 'fPort', v.replace(/[^0-9]/g, ''))}
                  onBlur={commitHistoryEdit}
                  placeholder="85"
                  keyboardType="number-pad"
                />

                <TouchableOpacity
                  style={[styles.smallButton, styles.smallButtonDanger, { alignSelf: 'flex-start', marginTop: 10 }]}
                  onPress={() => deleteHistoryItem(i)}
                >
                  <Text style={styles.smallButtonText}>Eliminar este sensor</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 60, backgroundColor: '#faf5fc' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  headerTopRow: { position: 'relative', alignItems: 'center', marginBottom: 4 },
  headerMenuWrap: { position: 'absolute', top: 0, right: 0 },
  headerLogo: { width: '55%', height: 34, marginBottom: 4 },
  title: { fontSize: 20, fontWeight: '700', marginBottom: 16, color: '#6b1b8f' },
  button: {
    backgroundColor: '#6b1b8f',
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 16,
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  saveButton: {
    backgroundColor: '#16a34a',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 10,
  },
  secondaryButton: {
    flex: 1,
    backgroundColor: '#334155',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  exportButton: {
    flex: 1,
    backgroundColor: '#2563eb',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  secondaryButtonText: { color: '#fff', fontWeight: '600', fontSize: 12, textAlign: 'center' },
  card: {
    backgroundColor: '#f1f5f9',
    borderRadius: 12,
    padding: 14,
    marginBottom: 20,
  },
  cardTitle: { fontWeight: '700', marginBottom: 8, fontSize: 15, color: '#0f172a' },
  mono: { fontFamily: 'monospace', fontSize: 12, color: '#334155', marginBottom: 2 },
  checkboxGlyph: { fontSize: 20, color: '#334155' },
  label: { fontSize: 12, color: '#64748b', marginTop: 10, marginBottom: 4 },
  miniLabel: { fontSize: 11, color: '#64748b', marginTop: 6, marginBottom: 2 },
  linkText: { color: '#2563eb', fontSize: 13, fontWeight: '600' },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  switchLabel: { fontSize: 13, color: '#334155', flex: 1, marginRight: 8 },
  compactInfoText: { fontSize: 12, color: '#334155', marginBottom: 4, paddingHorizontal: 4 },
  compactSwitchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
    paddingHorizontal: 4,
  },
  compactSwitchLabel: { fontSize: 12, color: '#334155', flex: 1, marginRight: 8 },
  compactSwitch: { transform: [{ scaleX: 0.8 }, { scaleY: 0.8 }] },
  progressTrack: {
    backgroundColor: '#e2e8f0',
    borderRadius: 4,
    height: 5,
    overflow: 'hidden',
    marginBottom: 4,
  },
  progressFill: { backgroundColor: '#2563eb', height: '100%' },
  progressText: { fontSize: 11, color: '#64748b', marginBottom: 16 },
  pagesBox: { backgroundColor: '#e2e8f0', borderRadius: 8, padding: 8, marginTop: 8 },
  hexLine: { fontFamily: 'monospace', fontSize: 12, color: '#0f172a' },
  warnText: { color: '#b45309', marginBottom: 10, fontSize: 13 },
  errorText: { color: '#dc2626', fontSize: 15 },
  noticeDuplicate: { color: '#b45309', fontSize: 12, marginBottom: 12 },
  noticeSuccess: { color: '#15803d', fontSize: 12, marginBottom: 12 },
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    padding: 10,
    backgroundColor: '#fff',
  },
  miniInput: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 6,
    padding: 6,
    backgroundColor: '#fff',
    fontSize: 12,
  },
  historyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: -6,
    marginBottom: 8,
  },
  clearText: { color: '#dc2626', fontSize: 13 },
  historyItem: {
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingVertical: 8,
  },
  historyItemSelected: {
    backgroundColor: '#dbeafe',
  },
  historyCompactRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  historyCompactName: { fontSize: 13, fontWeight: '600', color: '#0f172a' },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  chip: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 16,
    paddingVertical: 4,
    paddingHorizontal: 10,
    backgroundColor: '#fff',
  },
  chipActive: { backgroundColor: '#0f172a', borderColor: '#0f172a' },
  chipText: { fontSize: 11, color: '#334155' },
  chipTextActive: { color: '#fff', fontWeight: '600' },
  templateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingVertical: 8,
  },
  templateRowActive: { backgroundColor: '#dcfce7' },
  templateName: { fontWeight: '600', fontSize: 13, color: '#0f172a', marginBottom: 2 },
  templateForm: { marginTop: 10, borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 10 },
  smallButton: {
    backgroundColor: '#334155',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  smallButtonDanger: { backgroundColor: '#dc2626' },
  smallButtonText: { color: '#fff', fontSize: 11, fontWeight: '600' },
  menuDropdown: {
    position: 'absolute',
    top: 40,
    right: 0,
    backgroundColor: '#fff',
    borderRadius: 10,
    paddingVertical: 4,
    minWidth: 220,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 6,
    zIndex: 10,
  },
  menuItem: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  menuItemText: { fontSize: 14, color: '#0f172a' },
  resetLinkText: { color: '#94a3b8', fontSize: 12 },
  presetsRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  presetSwatch: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.15)',
  },
  presetCheck: { color: '#fff', fontWeight: '700' },
});
