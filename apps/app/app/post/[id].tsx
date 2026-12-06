import { useCallback, useEffect, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { postsByIds, type FullPost } from '@/lib/social';
import { useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { PostCard } from '@/components/PostCard';
import { Body, Button, Empty, ErrorText, Input, Loading } from '@/components/ui';

export default function PostDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const c = useColors();
  const [post, setPost] = useState<FullPost | null | undefined>(undefined);
  const [comments, setComments] = useState<FullPost[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [p] = await postsByIds([id]);
    setPost(p ?? null);
    const { data } = await supabase.from('posts').select('id').eq('reply_to_id', id).order('created_at').limit(200);
    setComments(await postsByIds((data ?? []).map((x) => x.id)));
  }, [id]);
  useEffect(() => { load(); supabase.rpc('count_view', { p_post: id }); }, [load]);

  if (post === undefined) return <Loading />;
  if (!post) return <Empty title={t('post.deleted')} />;
  const send = async () => {
    setBusy(true); setError(null);
    const { error: e } = await supabase.from('posts').insert({ kind: 'text', body: text.trim(), reply_to_id: id });
    setBusy(false);
    if (e) setError(friendlyError(e)); else { setText(''); load(); }
  };
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <FlatList
        data={comments}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ padding: space.lg, gap: space.sm, maxWidth: 720, width: '100%', alignSelf: 'center' }}
        ListHeaderComponent={<View style={{ gap: space.md }}><PostCard post={post} onChanged={load} /><Body bold>{t('post.comments')} · {post.comment_count}</Body></View>}
        renderItem={({ item }) => <PostCard post={item} compact onChanged={load} />}
      />
      <View style={{ padding: space.md, gap: space.sm, borderTopWidth: 1, borderTopColor: c.border, maxWidth: 720, width: '100%', alignSelf: 'center' }}>
        {post.comments_enabled ? (
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <View style={{ flex: 1 }}><Input value={text} onChangeText={setText} placeholder={t('post.writeComment')} maxLength={2000} onSubmitEditing={send} /></View>
            <Button title={t('common.send')} onPress={send} loading={busy} disabled={!text.trim()} />
          </View>
        ) : <Body muted>{t('post.commentsOff')}</Body>}
        <ErrorText>{error}</ErrorText>
      </View>
    </KeyboardAvoidingView>
  );
}
