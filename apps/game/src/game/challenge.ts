import { Platform } from 'react-native';

/**
 * Base address of the web app, for invite links. Links carry only an opaque code (room, challenge,
 * friend): never the words of a game or their ids.
 */
export function webBaseUrl(): string {
  if (Platform.OS === 'web' && typeof location !== 'undefined') return location.origin + location.pathname;
  return process.env.EXPO_PUBLIC_WEB_URL ?? 'https://lexfaceoff.pages.dev/';
}
