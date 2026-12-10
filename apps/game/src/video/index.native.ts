// Video nell'app Android: react-native-webrtc fornisce le stesse API del browser
// (RTCPeerConnection, MediaStream, navigator.mediaDevices), poi si usa lo stesso codice.
// Serve una build nativa (expo run:android o EAS), non Expo Go.
import { registerGlobals } from 'react-native-webrtc';

registerGlobals();

export { startCall } from './call';
export const videoSupported = true;
