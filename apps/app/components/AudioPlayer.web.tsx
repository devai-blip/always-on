export function AudioPlayer({ src }: { src: string; durationMs?: number }) {
  return <audio src={src} controls style={{ width: 240, height: 40 }} />;
}
