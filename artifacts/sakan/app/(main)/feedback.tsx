import { RequireAuth } from '@/components/AuthGate';
import { Feather } from '@expo/vector-icons';
import { Stack, router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSendFeedback } from '@workspace/api-client-react';
import { FormField } from '@/components/FormField';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { PrimaryButton } from '@/components/PrimaryButton';
import { useColors } from '@/hooks/useColors';
import { notify } from '@/utils/dialogs';
import { getErrorMessage } from '@/utils/errors';

/** FEEDBACK SCREEN: rate the app 1-5 stars + write what to improve → POST /api/feedback. */
function FeedbackScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const [rating, setRating] = useState(0);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const send = useSendFeedback();

  // SEND button: send the rating + text, then thank the user and go back.
  const submit = async () => {
    setError(null);
    try {
      await send.mutateAsync({ data: { rating, text: text.trim() } });
      notify(t('feedback.thanks'));
      router.back();
    } catch (err) {
      setError(getErrorMessage(err, t('common.somethingWentWrong')));
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: t('feedback.title') }} />
      <KeyboardAwareScrollViewCompat contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{t('feedback.subtitle')}</Text>
        <Text style={[styles.label, { color: colors.foreground }]}>{t('feedback.rating')}</Text>
        <View style={styles.stars}>
          {[1, 2, 3, 4, 5].map((value) => (
            <Pressable key={value} testID={`feedback-star-${value}`} accessibilityRole="button"
              accessibilityLabel={`${value} / 5`} accessibilityState={{ selected: rating >= value }}
              onPress={() => setRating(value)} hitSlop={6}>
              <Feather name="star" size={34} color={rating >= value ? colors.accent : colors.border} />
            </Pressable>
          ))}
        </View>
        <FormField
          testID="feedback-text"
          label={t('feedback.text')}
          value={text}
          onChangeText={setText}
          placeholder={t('feedback.placeholder')}
          multiline
          maxLength={2000}
          textAlignVertical="top"
          inputStyle={{ minHeight: 130, paddingTop: 12 }}
        />
        {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
        <PrimaryButton testID="feedback-submit" title={t('feedback.submit')} icon="send" loading={send.isPending}
          disabled={rating === 0 || text.trim().length < 3} onPress={() => void submit()} />
      </KeyboardAwareScrollViewCompat>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 16 },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 14 },
  label: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  stars: { flexDirection: 'row', gap: 10 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 13 },
});

// Needs an account: guests see why (components/AuthGate.tsx) instead of this screen.
export default function FeedbackScreenGate() {
  const { t } = useTranslation();
  return (
    <RequireAuth icon="message-square" title={t('profile.feedback')} reason={t('gate.reason.account')}>
      <FeedbackScreen />
    </RequireAuth>
  );
}
