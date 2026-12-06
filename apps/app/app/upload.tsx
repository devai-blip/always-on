import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { pickVideo, uploadVideo, watchMedia, type PickedVideo, type UploadHandle } from '@/lib/video';
import { supabase, friendlyError } from '@/lib/supabase';
import { pickImages, uploadImage } from '@/lib/images';
import { useT } from '@/lib/i18n';
import { radius, space, useColors } from '@/lib/theme';
import { Body, Button, ChoiceRow, ErrorText, Input, Notice, Screen, ToggleRow } from '@/components/ui';
import type { Media } from '@/lib/types';

type Phase = 'pick' | 'uploading' | 'processing' | 'ready' | 'failed';
type Vis = 'public' | 'followers' | 'unlisted' | 'private';

export default function Upload() {
  const t = useT();
  const c = useColors();
  const params = useLocalSearchParams<{ purpose?: string }>();
  const [asset, setAsset] = useState<PickedVideo | null>(null);
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [trim, setTrim] = useState('');
  const [overlay, setOverlay] = useState('');
  const [cover, setCover] = useState('');
  const [thumb, setThumb] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [vis, setVis] = useState<Vis>('public');
  const [schedule, setSchedule] = useState('');
  const [sensitive, setSensitive] = useState(false);
  const [comments, setComments] = useState(true);
  const [phase, setPhase] = useState<Phase>('pick');
  const [progress, setProgress] = useState(0);
  const [media, setMedia] = useState<Media | null>(null);
  const [postId, setPostId] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handle = useRef<UploadHandle | null>(null);
  const vertical = asset ? (asset.height ?? 0) > (asset.width ?? 0) : params.purpose === 'short';
  const short = params.purpose === 'short' || (vertical && (asset?.duration ?? 0) <= 180_000);

  useEffect(() => {
    if (!media || phase !== 'processing') return;
    return watchMedia(media.id, (m) => {
      setMedia(m);
      if (m.status === 'ready') setPhase('ready');
      if (m.status === 'failed') { setPhase('failed'); setError(m.error ?? t('feed.failed')); }
    });
  }, [media?.id, phase]);

  const start = async () => {
    if (!asset) return;
    setError(null); setPhase('uploading');
    const [a, b] = trim.split(/[-–]/).map((x) => Number(x.trim()));
    const publishedAt = schedule.trim() ? new Date(schedule.trim().replace(' ', 'T')).toISOString() : undefined;
    try {
      const h = await uploadVideo(asset, short ? 'short' : 'long', {
        trimStartMs: Number.isFinite(a) ? a * 1000 : undefined, trimEndMs: Number.isFinite(b) ? b * 1000 : undefined,
        muted, posterMs: cover ? Number(cover) * 1000 : undefined,
        texts: overlay.trim() ? [{ text: overlay.trim(), y: 0.85 }] : undefined,
      }, setProgress);
      handle.current = h;
      const queued = await h.done;
      if (thumb) await supabase.from('media').update({ custom_poster_path: thumb }).eq('id', queued.id).then(() => {}, () => {});
      setMedia(queued);
      setPhase('processing');
      const { data, error: pErr } = await supabase.from('posts').insert({
        kind: short ? 'short_video' : 'long_video', title: title.trim() || null, body: caption.trim() || null, media_id: queued.id,
        visibility: vis, is_sensitive: sensitive, comments_enabled: comments, ...(publishedAt ? { published_at: publishedAt } : {}),
      }).select('id').single();
      if (pErr) throw pErr;
      setPostId(data.id);
    } catch (e) { setPhase('failed'); setError(friendlyError(e)); }
  };

  return (
    <Screen scroll>
      {phase === 'pick' ? (
        <>
          <Button title={asset ? t('upload.change') : t('upload.pick')} variant="secondary" onPress={async () => setAsset(await pickVideo())} />
          {asset ? <Body muted>{asset.fileName ?? 'video'} · {asset.width}×{asset.height} · {Math.round((asset.duration ?? 0) / 1000)} s
            {asset.fileSize ? ` · ${(asset.fileSize / 1e6).toFixed(1)} MB` : ''} · {short ? t('profile.shorts') : t('profile.videos')}</Body> : null}
          {!short ? <Input label={t('compose.titleField')} value={title} onChangeText={setTitle} maxLength={120} /> : null}
          <Input label={t('upload.caption')} value={caption} onChangeText={setCaption} multiline maxLength={2200} />
          <Input label={t('upload.trim')} value={trim} onChangeText={setTrim} placeholder="0 - 30" keyboardType="numbers-and-punctuation" />
          <Input label={t('upload.text')} value={overlay} onChangeText={setOverlay} maxLength={120} />
          <Input label={t('upload.cover')} value={cover} onChangeText={setCover} placeholder="1" keyboardType="numeric" />
          <Button small variant="secondary" title={thumb ? '✓ Thumbnail' : 'Thumbnail kustom'} onPress={async () => {
            const [img] = await pickImages(false);
            if (img) setThumb((await uploadImage(img)).path);
          }} />
          <ToggleRow label={t('upload.mute')} value={muted} onChange={setMuted} />
          <ChoiceRow label={t('compose.visibility')} value={vis} onChange={setVis} options={[
            { value: 'public', label: t('compose.public') }, { value: 'followers', label: t('compose.followers') },
            { value: 'unlisted', label: t('compose.unlisted') }, { value: 'private', label: t('compose.private') }]} />
          <Input label={t('compose.schedule')} value={schedule} onChangeText={setSchedule} placeholder="2026-12-24 19:00" />
          <ToggleRow label={t('compose.sensitive')} value={sensitive} onChange={setSensitive} />
          <ToggleRow label={t('compose.allowComments')} value={comments} onChange={setComments} />
          <Button title={t('upload.start')} onPress={start} disabled={!asset} />
          <Body muted>{t('upload.ladder')}</Body>
        </>
      ) : null}
      {phase === 'uploading' ? (
        <View style={{ gap: space.sm }}>
          <Body>{t('upload.progress', { n: Math.round(progress * 100) })}</Body>
          <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: c.surfaceRaised, overflow: 'hidden' }}>
            <View style={{ height: 8, width: `${Math.round(progress * 100)}%`, backgroundColor: c.accent }} />
          </View>
          <Button variant="secondary" title={paused ? t('upload.resume') : t('upload.pause')} onPress={() => {
            if (paused) handle.current?.resume(); else handle.current?.pause();
            setPaused(!paused);
          }} />
          <Body muted>{t('upload.resumeNote')}</Body>
        </View>
      ) : null}
      {phase === 'processing' ? <Body>{t('upload.processing')}</Body> : null}
      {phase === 'ready' && postId ? (
        <>
          <Notice>{t('upload.ready')}</Notice>
          <Button title={t('upload.watch')} onPress={() => router.replace(short ? `/post/${postId}` : `/watch/${postId}`)} />
        </>
      ) : null}
      <ErrorText>{error}</ErrorText>
      {phase === 'failed' ? <Button title={t('common.retry')} variant="secondary" onPress={() => { setPhase('pick'); setProgress(0); }} /> : null}
    </Screen>
  );
}
