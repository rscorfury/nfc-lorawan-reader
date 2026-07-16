import AsyncStorage from '@react-native-async-storage/async-storage';

export const CREDENTIALS_KEY = 'nfc_auth_credentials';
export const DEFAULT_CREDENTIALS = { username: 'admin', password: 'xiriox3000' };

export async function loadCredentials() {
  const saved = await AsyncStorage.getItem(CREDENTIALS_KEY);
  return saved ? JSON.parse(saved) : DEFAULT_CREDENTIALS;
}
