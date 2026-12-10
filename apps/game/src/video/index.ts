// Video nel browser: API WebRTC del browser.
export { startCall } from './call';

export const videoSupported = typeof window !== 'undefined' && typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
