// Video in the browser: the browser's WebRTC APIs.
export { startCall } from './call';
export { LocalMedia, MediaDenied } from './media';

export const videoSupported = typeof window !== 'undefined' && typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
