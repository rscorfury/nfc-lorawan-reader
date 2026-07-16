import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Image,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import PasswordField from '../components/PasswordField';
import { CREDENTIALS_KEY, DEFAULT_CREDENTIALS, loadCredentials } from '../auth';

export default function LoginScreen({ onLoginSuccess }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showChangeForm, setShowChangeForm] = useState(false);

  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const handleLogin = useCallback(async () => {
    const creds = await loadCredentials();
    if (username.trim() === creds.username && password === creds.password) {
      onLoginSuccess();
    } else {
      Alert.alert('Datos incorrectos', 'Usuario o contraseña incorrectos.');
    }
  }, [username, password, onLoginSuccess]);

  // Pide la contraseña actual como confirmación antes de guardar la nueva — evita que
  // cualquiera que abra la app le cambie las credenciales al dueño del celular.
  const handleChangeCredentials = useCallback(async () => {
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
    const updated = {
      username: newUsername.trim() || creds.username,
      password: newPassword,
    };
    await AsyncStorage.setItem(CREDENTIALS_KEY, JSON.stringify(updated));
    Alert.alert('Listo', 'Usuario y contraseña actualizados. Iniciá sesión con los datos nuevos.');
    setShowChangeForm(false);
    setCurrentPasswordInput('');
    setNewUsername('');
    setNewPassword('');
    setConfirmPassword('');
    setUsername(updated.username);
    setPassword('');
  }, [currentPasswordInput, newUsername, newPassword, confirmPassword]);

  // Recupera el acceso si se olvidó una contraseña personalizada — vuelve a admin/xiriox3000.
  const handleResetToDefaults = useCallback(() => {
    Alert.alert(
      'Restablecer a valores de fábrica',
      'El usuario y la contraseña van a volver a los valores de fábrica. ¿Continuar?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Restablecer',
          style: 'destructive',
          onPress: async () => {
            await AsyncStorage.removeItem(CREDENTIALS_KEY);
            setUsername(DEFAULT_CREDENTIALS.username);
            setPassword('');
            Alert.alert('Listo', 'Se restableció a los valores de fábrica.');
          },
        },
      ]
    );
  }, []);

  return (
    <LinearGradient colors={['#c800c8', '#3a0a5c', '#000000']} locations={[0, 0.45, 1]} style={{ flex: 1 }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.container}>
          <Image source={require('../assets/xiriox-logo.png')} style={styles.logo} resizeMode="contain" />
          <Text style={styles.title}>Lector NFC LoRaWAN</Text>
          <Text style={styles.subtitle}>Iniciar sesión</Text>

          <Text style={styles.label}>Usuario</Text>
          <TextInput
            style={styles.input}
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            placeholder="admin"
          />

          <Text style={styles.label}>Contraseña</Text>
          <PasswordField value={password} onChangeText={setPassword} placeholder="••••••••" />

          <TouchableOpacity style={styles.button} onPress={handleLogin}>
            <Text style={styles.buttonText}>Ingresar</Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={() => setShowChangeForm((v) => !v)} style={{ marginTop: 20 }}>
            <Text style={styles.linkText}>{showChangeForm ? 'Cancelar' : 'Cambiar usuario/contraseña'}</Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={handleResetToDefaults} style={{ marginTop: 12 }}>
            <Text style={styles.resetLinkText}>¿Olvidaste la contraseña? Restablecer a valores de fábrica</Text>
          </TouchableOpacity>

          {showChangeForm && (
            <View style={styles.changeBox}>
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

              <TouchableOpacity style={styles.saveButton} onPress={handleChangeCredentials}>
                <Text style={styles.buttonText}>Guardar cambios</Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  logo: { width: '60%', height: 44, alignSelf: 'center', marginBottom: 24 },
  title: { fontSize: 18, fontWeight: '700', color: '#fff', textAlign: 'center', marginBottom: 4 },
  subtitle: { fontSize: 14, color: '#e5d4f0', textAlign: 'center', marginBottom: 24 },
  label: { fontSize: 12, color: '#e5d4f0', marginTop: 12, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, padding: 10, backgroundColor: '#fff' },
  button: { backgroundColor: '#0f172a', paddingVertical: 14, borderRadius: 10, alignItems: 'center', marginTop: 20 },
  saveButton: { backgroundColor: '#16a34a', paddingVertical: 12, borderRadius: 8, alignItems: 'center', marginTop: 16 },
  buttonText: { color: '#fff', fontWeight: '600', fontSize: 15 },
  linkText: { color: '#f0abfc', fontSize: 13, fontWeight: '600', textAlign: 'center' },
  resetLinkText: { color: '#d8b4d9', fontSize: 12, textAlign: 'center' },
  changeBox: { marginTop: 16, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.2)', paddingTop: 16 },
});
