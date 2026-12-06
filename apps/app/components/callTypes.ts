export interface CallViewProps {
  serverUrl: string;
  token: string;
  /** Shared media key from the E2E chat; null = not encrypted end-to-end (live streams). */
  e2eeKey: string | null;
  /** 'call': everyone talks. 'host': publishes to viewers. 'viewer': watch only. */
  mode: 'call' | 'host' | 'viewer';
  video: boolean;
  onLeave: () => void;
}
