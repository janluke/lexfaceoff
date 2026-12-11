// Video in the Android app: react-native-webrtc provides the same APIs as the browser
// (RTCPeerConnection, MediaStream, navigator.mediaDevices), then the same code is used.
// Needs a native build (expo run:android or EAS), not Expo Go.
import { registerGlobals } from 'react-native-webrtc';

registerGlobals();

export { startCall } from './call';
export { LocalMedia, MediaDenied } from './media';
export const videoSupported = true;
