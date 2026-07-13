import React, { useEffect, useState, useCallback } from 'react';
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
  parseFieldsFromPages,
  generateAppKey,
  writePage,
  hexStringToBytes,
} from '../services/nfcService';

const STORAGE_KEY = 'nfc_readings_history';
const CONFIG_KEY = 'nfc_export_config'; // recuerda los últimos valores usados, solo como sugerencia

export default function NfcReaderScreen() {
  const [supported, setSupported] = useState(null);
  const [enabled, setEnabled] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [lastReading, setLastReading] = useState(null);
  const [eui, setEui] = useState('');
  const [sn, setSn] = useState('');
  const [appKey, setAppKey] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [applicationName, setApplicationName] = useState('');
  const [deviceProfile, setDeviceProfile] = useState('');
  const [nota, setNota] = useState('');
  const [history, setHistory] = useState([]);
  const [selected, setSelected] = useState({}); // { [index]: true }
  const [showDump, setShowDump] = useState(false);
  const [autoGenerateKey, setAutoGenerateKey] = useState(false);
  const [testPageNum, setTestPageNum] = useState('30');
  const [testPageHex, setTestPageHex] = useState('AABBCCDD');
  const [writing, setWriting] = useState(false);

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
    })();
    return () => {
      cancelRead();
    };
  }, []);

  const persistHistory = useCallback(async (updated) => {
    setHistory(updated);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  }, []);

  const handleScan = useCallback(async () => {
    setScanning(true);
    try {
      const result = await readTagOnce();
      setLastReading(result);
      const detected = parseFieldsFromPages(result.pages);
      setEui(detected.eui);
      setSn(detected.sn);
      setAppKey(autoGenerateKey ? generateAppKey() : '');
      setDeviceName(detected.sn ? `EM300-DI_${detected.sn}` : '');
      // Application/Profile quedan con lo último usado (sugerencia), editable antes de guardar.
    } catch (e) {
      Alert.alert(
        'No se pudo leer el tag',
        'Acerca el celular al sensor y mantenlo firme unos segundos. Detalle: ' + e.message
      );
    } finally {
      setScanning(false);
    }
  }, [autoGenerateKey]);

  const saveReading = useCallback(async () => {
    if (!lastReading) return;

    // Evita duplicados: un sensor ya guardado (mismo EUI, o mismo SN si no hay EUI) no se
    // vuelve a agregar — solo se avisa, para no ensuciar el historial con el mismo sensor
    // leído dos veces por error.
    const key = (eui || sn || '').trim().toUpperCase();
    if (key) {
      const alreadyExists = history.some(
        (h) => (h.eui || h.sn || '').trim().toUpperCase() === key
      );
      if (alreadyExists) {
        Alert.alert(
          'Sensor ya guardado',
          `Este sensor (EUI/SN: ${key}) ya está en el historial. No se agregó de nuevo.`
        );
        return;
      }
    }

    const entry = {
      ...lastReading,
      eui,
      sn,
      appKey,
      deviceName,
      applicationName,
      deviceProfile,
      nota,
      savedAt: new Date().toISOString(),
    };
    await persistHistory([entry, ...history].slice(0, 500));
    // Guarda estos dos como sugerencia para el próximo sensor, no se fuerza a repetirlos.
    await AsyncStorage.setItem(CONFIG_KEY, JSON.stringify({ applicationName, deviceProfile }));
    setNota('');
    Alert.alert('Guardado', 'Sensor agregado al historial.');
  }, [lastReading, eui, sn, appKey, deviceName, applicationName, deviceProfile, nota, history, persistHistory]);

  const toggleSelected = useCallback((idx) => {
    setSelected((prev) => ({ ...prev, [idx]: !prev[idx] }));
  }, []);

  const selectedCount = Object.values(selected).filter(Boolean).length;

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

  const runTestWrite = useCallback(async () => {
    Alert.alert(
      'Prueba de escritura — modo experimental',
      `Vas a escribir 4 bytes de prueba en la página ${testPageNum}. Úsalo SOLO en un sensor de repuesto que no esté en producción, y solo en una página que hayas visto en 00 00 00 00 (no una que ya tenga datos). Después de escribir, verifica en ToolBox App que el sensor sigue funcionando normal (batería, DI, join status). ¿Continuar?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Sí, escribir prueba',
          style: 'destructive',
          onPress: async () => {
            setWriting(true);
            try {
              const bytes = hexStringToBytes(testPageHex);
              await writePage(parseInt(testPageNum, 10), bytes);
              Alert.alert(
                'Escritura OK',
                'Ahora lee el sensor de nuevo (botón "Acercar y leer sensor") y revisa el volcado crudo para confirmar que la página cambió. Después revisa en ToolBox App que el sensor sigue sano.'
              );
            } catch (e) {
              Alert.alert('Falló la escritura', e.message);
            } finally {
              setWriting(false);
            }
          },
        },
      ]
    );
  }, [testPageNum, testPageHex]);

  const exportToFile = useCallback(async () => {
    if (history.length === 0) {
      Alert.alert('Historial vacío', 'No hay nada que exportar todavía.');
      return;
    }
    const missing = history.filter((h) => !h.deviceName || !h.applicationName || !h.deviceProfile);
    if (missing.length > 0) {
      Alert.alert(
        'Faltan datos',
        `${missing.length} sensor(es) no tienen Device Name, Application o Device Profile asignados. Edítalos antes de exportar (toca el sensor en el historial).`
      );
      return;
    }

    // Formato confirmado contra un CSV real exportado del gateway UG67
    // (UG67-...-devices_example.csv): el orden es deviceprofile antes que application, y
    // hay columnas adicionales (payloadcodec, fport, devaddr, nwkskey, appskey) aunque estén
    // vacías. payloadcodec y fport quedan fijos porque este proyecto solo maneja EM300-DI,
    // valores confirmados contra un sensor real ya registrado en el gateway (Payload Codec
    // "EM300-DI", fPort 85). devaddr/nwkskey/appskey van vacíos: se completan solos al hacer
    // join OTAA.
    const header =
      'name,description,deveui,deviceprofile,application,payloadcodec,fport,appkey,devaddr,nwkskey,appskey\n';
    const rows = history
      .map((h) => {
        const description = h.nota || '';
        return [
          h.deviceName,
          description,
          h.eui || '',
          h.deviceProfile,
          h.applicationName,
          'EM300-DI',
          '85',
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
        style={[styles.button, scanning && styles.buttonDisabled]}
        onPress={handleScan}
        disabled={scanning}
      >
        {scanning ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.buttonText}>Acercar y leer sensor</Text>
        )}
      </TouchableOpacity>

      <View style={styles.switchRow}>
        <Text style={styles.switchLabel}>Generar App Key automáticamente al leer</Text>
        <Switch value={autoGenerateKey} onValueChange={setAutoGenerateKey} />
      </View>

      <View style={styles.dangerCard}>
        <Text style={styles.dangerTitle}>⚠️ Escritura NFC — modo experimental</Text>
        <Text style={styles.dangerText}>
          Aún no confirmamos en qué página va la App Key. Usa esto SOLO en un sensor de
          repuesto (no instalado en producción) para probar, en una página vacía (00 00 00 00).
        </Text>
        <Text style={styles.label}>Página a escribir</Text>
        <TextInput style={styles.input} value={testPageNum} onChangeText={setTestPageNum} keyboardType="number-pad" />
        <Text style={styles.label}>4 bytes en hex (8 caracteres)</Text>
        <TextInput style={styles.input} value={testPageHex} onChangeText={setTestPageHex} autoCapitalize="characters" />
        <TouchableOpacity
          style={[styles.dangerButton, writing && styles.buttonDisabled]}
          onPress={runTestWrite}
          disabled={writing}
        >
          {writing ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Escribir página de prueba</Text>}
        </TouchableOpacity>
      </View>

      {lastReading && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Última lectura</Text>
          <Text style={styles.mono}>ID tag: {lastReading.id || '—'}</Text>
          <Text style={styles.mono}>Páginas leídas: {lastReading.pages.length}</Text>

          <Text style={styles.label}>Dev EUI</Text>
          <TextInput style={styles.input} value={eui} onChangeText={setEui} autoCapitalize="characters" />

          <Text style={styles.label}>SN (Serial Number)</Text>
          <TextInput style={styles.input} value={sn} onChangeText={setSn} autoCapitalize="characters" />

          <Text style={styles.label}>App Key (si es legible; si no, déjalo vacío y usa "Generar" después)</Text>
          <TextInput style={styles.input} value={appKey} onChangeText={setAppKey} autoCapitalize="characters" />

          <Text style={styles.label}>Device Name (nombre para el gateway)</Text>
          <TextInput style={styles.input} value={deviceName} onChangeText={setDeviceName} placeholder="ej: EM300-DI_6136056245F54308" />

          <Text style={styles.label}>Application (creada en el gateway)</Text>
          <TextInput style={styles.input} value={applicationName} onChangeText={setApplicationName} placeholder="ej: Blumar_SV" />

          <Text style={styles.label}>Device Profile (creado en el gateway)</Text>
          <TextInput style={styles.input} value={deviceProfile} onChangeText={setDeviceProfile} placeholder="ej: ClassA-OTAA" />

          <Text style={styles.label}>Nota</Text>
          <TextInput style={styles.input} placeholder="Línea, ubicación, técnico..." value={nota} onChangeText={setNota} />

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
            Toca el ☐ para seleccionar. Sin selección, "Generar App Key" aplica a todos. Puedes
            editar Application/Profile de cada sensor directamente en su tarjeta.
          </Text>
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

      {history.map((h, i) => (
        <View key={i} style={[styles.historyItem, selected[i] && styles.historyItemSelected]}>
          <TouchableOpacity onPress={() => toggleSelected(i)}>
            <Text style={styles.mono}>{selected[i] ? '☑' : '☐'}  {h.savedAt}</Text>
          </TouchableOpacity>
          <Text style={styles.mono}>EUI: {h.eui || '—'}</Text>
          <Text style={styles.mono}>SN: {h.sn || '—'}</Text>
          <Text style={styles.mono}>AppKey: {h.appKey || '—'}</Text>
          <Text style={styles.mono}>Nota: {h.nota || '—'}</Text>

          <Text style={styles.miniLabel}>Device Name</Text>
          <TextInput
            style={styles.miniInput}
            value={h.deviceName || ''}
            onChangeText={(v) => updateHistoryField(i, 'deviceName', v)}
            onBlur={commitHistoryEdit}
            placeholder="ej: EM300-DI_6136056245F54308"
          />
          <Text style={styles.miniLabel}>Application</Text>
          <TextInput
            style={styles.miniInput}
            value={h.applicationName || ''}
            onChangeText={(v) => updateHistoryField(i, 'applicationName', v)}
            onBlur={commitHistoryEdit}
            placeholder="ej: Blumar_SV"
          />
          <Text style={styles.miniLabel}>Device Profile</Text>
          <TextInput
            style={styles.miniInput}
            value={h.deviceProfile || ''}
            onChangeText={(v) => updateHistoryField(i, 'deviceProfile', v)}
            onBlur={commitHistoryEdit}
            placeholder="ej: ClassA-OTAA"
          />
        </View>
      ))}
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
    marginBottom: 16,
    paddingHorizontal: 4,
  },
  switchLabel: { fontSize: 13, color: '#334155', flex: 1, marginRight: 8 },
  dangerCard: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 12,
    padding: 14,
    marginBottom: 20,
  },
  dangerTitle: { fontWeight: '700', color: '#991b1b', marginBottom: 6, fontSize: 14 },
  dangerText: { color: '#991b1b', fontSize: 12, marginBottom: 10 },
  dangerButton: {
    backgroundColor: '#dc2626',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 10,
  },
  pagesBox: { backgroundColor: '#e2e8f0', borderRadius: 8, padding: 8, marginTop: 8 },
  hexLine: { fontFamily: 'monospace', fontSize: 12, color: '#0f172a' },
  hint: { fontSize: 12, color: '#64748b', marginBottom: 8, fontStyle: 'italic' },
  warnText: { color: '#b45309', marginBottom: 10, fontSize: 13 },
  errorText: { color: '#dc2626', fontSize: 15 },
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
});
