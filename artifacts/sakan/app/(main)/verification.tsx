import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { getGetMyVerificationQueryKey, resolveApiUrl, useGetMyVerification, useRequestVerification } from '@workspace/api-client-react';
import { RequireAuth } from '@/components/AuthGate';
import { FormField } from '@/components/FormField';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { getErrorMessage } from '@/utils/errors';
import { AuthImage } from '@/components/AuthImage';
import { pickAndUploadImage } from '@/utils/uploadImage';

/**
 * GET VERIFIED: send a photo of your ID (owners: ID or proof of ownership, students: student card).
 * An admin reviews it; once approved, everybody sees a "Verified" badge next to your name.
 * The photo is only used for the review.
 */
function VerificationScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const status = useGetMyVerification({ query: { queryKey: getGetMyVerificationQueryKey() } });
  const send = useRequestVerification();
  const [documentUrl, setDocumentUrl] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = status.data?.request;
  const pending = request?.status === 'pending';

  const pick = async () => {
    setError(null);
    setUploading(true);
    try {
      const url = await pickAndUploadImage('verification');
      if (url) setDocumentUrl(url);
    } catch (err) {
      setError(getErrorMessage(err, t('common.somethingWentWrong')));
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    if (!documentUrl) return;
    setError(null);
    try {
      await send.mutateAsync({ data: { documentUrl, note: note.trim() || undefined } });
      setDocumentUrl(null);
      await queryClient.invalidateQueries({ queryKey: getGetMyVerificationQueryKey() });
    } catch (err) {
      setError(getErrorMessage(err, t('common.somethingWentWrong')));
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: t('verify.title') }} />
      {status.isLoading ? <ActivityIndicator color={colors.primary} /> : null}
      {status.data?.verified ? (
        <View testID="verified-banner" style={[styles.card, { backgroundColor: colors.card, borderColor: '#2F7D5B' }]}>
          <Feather name="check-circle" size={22} color="#2F7D5B" />
          <Text style={[styles.title, { color: colors.cardForeground }]}>{t('verify.done')}</Text>
        </View>
      ) : (
        <>
          <Text style={[styles.body, { color: colors.foreground }]}>
            {user?.role === 'owner' ? t('verify.explainOwner') : t('verify.explainStudent')}
          </Text>
          {request ? (
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.title, { color: colors.cardForeground }]}>{t(`verify.status.${request.status}`)}</Text>
              {request.adminNote ? <Text style={[styles.body, { color: colors.mutedForeground }]}>{request.adminNote}</Text> : null}
            </View>
          ) : null}
          {!pending ? (
            <>
              {documentUrl ? <AuthImage url={documentUrl} style={styles.preview} /> : null}
              <PrimaryButton testID="pick-document" title={documentUrl ? t('verify.change') : t('verify.pick')} icon="image" loading={uploading} onPress={() => void pick()} />
              <FormField testID="verify-note" label={t('verify.note')} value={note} onChangeText={setNote} maxLength={500} />
              <PrimaryButton testID="send-verification" title={t('verify.send')} icon="shield" disabled={!documentUrl} loading={send.isPending} onPress={() => void submit()} />
            </>
          ) : null}
          {error ? <Text style={[styles.body, { color: colors.destructive }]}>{error}</Text> : null}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 14 },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 8, flexDirection: 'row', alignItems: 'center' },
  title: { fontFamily: 'Inter_700Bold', fontSize: 14, flexShrink: 1 },
  body: { fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 19 },
  preview: { width: '100%', height: 200, borderRadius: 14 },
});

export default function VerificationScreenGate() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="shield" title={t('verify.title')} reason={t('gate.reason.account')}>
      <VerificationScreen />
    </RequireAuth>
  );
}
