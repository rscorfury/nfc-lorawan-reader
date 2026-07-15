import React, { useEffect, useState, useCallback, useRef } from 'react';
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
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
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

export default function NfcReaderScreen() {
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
  const [showLastReading, setShowLastReading] = useState(true);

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
      applicationName,
      deviceProfile,
      payloadCodec,
      fPort,
      savedAt: new Date().toISOString(),
    };
    await persistHistory([entry, ...history].slice(0, 500));
    // Guarda estos dos como sugerencia para el próximo sensor cuando no hay plantilla activa.
    await AsyncStorage.setItem(CONFIG_KEY, JSON.stringify({ applicationName, deviceProfile }));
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

  const exportToFile = useCallback(async () => {
    if (history.length === 0) {
      Alert.alert('Historial vacío', 'No hay nada que exportar todavía.');
      return;
    }
    const missing = history.filter((h) => !h.deviceName || !h.applicationName || !h.deviceProfile || !h.eui);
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
    const rows = history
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
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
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
  }, [history]);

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
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Lector NFC — EM300-DI-915M</Text>

      {enabled === false && (
        <Text style={styles.warnText}>
          NFC está desactivado en el celular. Actívalo en Ajustes → Conexiones → NFC.
        </Text>
      )}

      <TouchableOpacity
        style={[styles.button, scanning && !continuousScan && styles.buttonDisabled]}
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

      <View style={styles.card}>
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
              <TouchableOpacity style={styles.saveButton} onPress={startNewTemplate}>
                <Text style={styles.buttonText}>+ Nueva plantilla</Text>
              </TouchableOpacity>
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
                  <TouchableOpacity style={styles.exportButton} onPress={saveTemplateForm}>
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
        <Text style={styles.cardTitle}>Historial local ({history.length})</Text>
        {history.length > 0 && (
          <TouchableOpacity onPress={clearHistory}>
            <Text style={styles.clearText}>Borrar todo</Text>
          </TouchableOpacity>
        )}
      </View>

      {history.length > 0 && (
        <>
          <Text style={styles.hint}>
            Toca el ☐ de cada sensor para seleccionar, o usa "Seleccionar todos". Sin
            selección, "Generar App Key" aplica a todos igual. Puedes editar los datos de
            cada sensor directamente en su tarjeta.
          </Text>
          <TouchableOpacity onPress={toggleSelectAll} style={{ marginBottom: 10 }}>
            <Text style={styles.mono}>{allSelected ? '☑' : '☐'} Seleccionar todos</Text>
          </TouchableOpacity>
          <View style={{ flexDirection: 'row', gap: 10, marginBottom: 16 }}>
            <TouchableOpacity style={styles.secondaryButton} onPress={generateKeys}>
              <Text style={styles.secondaryButtonText}>
                {selectedCount === 0 ? 'Generar App Key (todos)' : `Generar App Key (${selectedCount} sel.)`}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.exportButton} onPress={exportToFile}>
              <Text style={styles.secondaryButtonText}>Exportar CSV → Drive</Text>
            </TouchableOpacity>
          </View>
        </>
      )}

      {history.map((h, i) => {
        const expanded = !!expandedHistory[i];
        return (
          <View key={i} style={[styles.historyItem, selected[i] && styles.historyItemSelected]}>
            <View style={styles.historyCompactRow}>
              <TouchableOpacity onPress={() => toggleSelected(i)}>
                <Text style={styles.mono}>{selected[i] ? '☑' : '☐'}</Text>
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
  container: { padding: 20, paddingBottom: 60 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  title: { fontSize: 20, fontWeight: '700', marginBottom: 16, color: '#0f172a' },
  button: {
    backgroundColor: '#0f172a',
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
  hint: { fontSize: 12, color: '#64748b', marginBottom: 8, fontStyle: 'italic' },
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
});
