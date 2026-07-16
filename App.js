import React, { useEffect, useState, useCallback } from 'react';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ShareIntentProvider } from 'expo-share-intent';
import NfcReaderScreen from './screens/NfcReaderScreen';
import LoginScreen from './screens/LoginScreen';

const SESSION_KEY = 'nfc_auth_session';

export default function App() {
  const [loggedIn, setLoggedIn] = useState(null); // null mientras carga la sesión guardada

  useEffect(() => {
    (async () => {
      const session = await AsyncStorage.getItem(SESSION_KEY);
      setLoggedIn(session === 'true');
    })();
  }, []);

  const handleLoginSuccess = useCallback(async () => {
    await AsyncStorage.setItem(SESSION_KEY, 'true');
    setLoggedIn(true);
  }, []);

  const handleLogout = useCallback(async () => {
    await AsyncStorage.removeItem(SESSION_KEY);
    setLoggedIn(false);
  }, []);

  return (
    <ShareIntentProvider>
      <SafeAreaProvider>
        <SafeAreaView style={{ flex: 1, backgroundColor: loggedIn ? '#faf5fc' : '#000' }}>
          <StatusBar style={loggedIn ? 'dark' : 'light'} />
          {loggedIn === null ? null : loggedIn ? (
            <NfcReaderScreen onLogout={handleLogout} />
          ) : (
            <LoginScreen onLoginSuccess={handleLoginSuccess} />
          )}
        </SafeAreaView>
      </SafeAreaProvider>
    </ShareIntentProvider>
  );
}
