// Native-only globals: URL for supabase-js, WebRTC for LiveKit.
import 'react-native-url-polyfill/auto';
import { registerGlobals } from '@livekit/react-native';

registerGlobals();
