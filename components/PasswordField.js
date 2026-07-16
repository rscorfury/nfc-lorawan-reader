import React, { useState } from 'react';
import { View, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

// Campo de contraseña con botón de "ojo" para mostrar/ocultar el texto mientras se escribe.
// Compartido entre LoginScreen (login + cambio de credenciales) y NfcReaderScreen (cambio de
// credenciales dentro de la app ya logueada).
export default function PasswordField({ value, onChangeText, placeholder }) {
  const [visible, setVisible] = useState(false);
  return (
    <View style={styles.passwordRow}>
      <TextInput
        style={styles.passwordInput}
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={!visible}
        placeholder={placeholder}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <TouchableOpacity style={styles.eyeButton} onPress={() => setVisible((v) => !v)}>
        <Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={20} color="#64748b" />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    backgroundColor: '#fff',
  },
  passwordInput: { flex: 1, paddingVertical: 10, paddingHorizontal: 10 },
  eyeButton: { paddingHorizontal: 10, paddingVertical: 10 },
});
