import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAskAssistant, type AssistantReply } from '@workspace/api-client-react';
import { useAuthPrompt } from '@/components/AuthGate';
import { ListingCard } from '@/components/ListingCard';
import { useColors } from '@/hooks/useColors';
import { getErrorMessage } from '@/utils/errors';

/**
 * AI ASSISTANT TAB: the student types what they want in their own words
 * ("furnished room near AUIS"), and the assistant answers with a sentence + matching listings.
 * The conversation is shown like a chat (question → answer). The work is done by the server:
 * POST /api/assistant/search (api-server/app/routers/assistant.py).
 */

// One question + its answer (or error) in the conversation.
type Exchange = { id: number; question: string; reply?: AssistantReply; error?: string };

export default function AssistantTab() {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const ask = useAskAssistant();
  const auth = useAuthPrompt();
  const [text, setText] = useState('');
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const scroll = useRef<ScrollView>(null);
  const examples = t('assistant.examples', { returnObjects: true }) as string[];

  // Send a question: show it immediately, call the server, then put the answer (or error) under it.
  // Guests are invited to make an account first (the assistant uses a paid AI service).
  const submit = (question: string) => auth.require(t('gate.reason.assistant'), () => void send(question));
  const send = async (question: string) => {
    const message = question.trim();
    if (message.length < 2 || ask.isPending) return;
    const id = Date.now();
    setText('');
    setExchanges((list) => [...list, { id, question: message }]);
    try {
      const reply = await ask.mutateAsync({ data: { message } });
      setExchanges((list) => list.map((e) => (e.id === id ? { ...e, reply } : e)));
    } catch (error) {
      setExchanges((list) => list.map((e) => (e.id === id ? { ...e, error: getErrorMessage(error, t('assistant.error')) } : e)));
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-sand" edges={['top', 'left', 'right']}>
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView
          ref={scroll}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
        >
          <View style={styles.header}>
            <Pressable testID="assistant-back" accessibilityRole="button" accessibilityLabel={t('find.back')} hitSlop={10}
              onPress={() => (router.canGoBack() ? router.back() : router.navigate('/(tabs)'))}
              style={[styles.back, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Feather name="chevron-left" size={20} color={colors.foreground} />
            </Pressable>
            <Text style={[styles.eyebrow, { color: colors.mutedForeground }]}>SAKAN · AI</Text>
            <Text style={[styles.title, { color: colors.foreground }]}>{t('assistant.title')}</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{t('assistant.subtitle')}</Text>
          </View>

          {auth.isGuest ? (
            <View testID="assistant-guest-note" style={[styles.guestNote, { backgroundColor: colors.secondary }]}>
              <Feather name="info" size={14} color={colors.primary} />
              <Text style={[styles.guestNoteText, { color: colors.secondaryForeground }]}>{t('assistant.guestNote')}</Text>
            </View>
          ) : null}

          {exchanges.length === 0 ? (
            <View style={styles.examples}>
              {examples.map((example) => (
                <Pressable
                  key={example}
                  accessibilityRole="button"
                  onPress={() => void submit(example)}
                  style={[styles.example, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <Feather name="zap" size={14} color={colors.accent} />
                  <Text style={[styles.exampleText, { color: colors.cardForeground }]}>{example}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          {exchanges.map((exchange) => (
            <View key={exchange.id} style={styles.exchange}>
              <View style={[styles.question, { backgroundColor: colors.primary }]}>
                <Text style={[styles.questionText, { color: colors.primaryForeground }]}>{exchange.question}</Text>
              </View>
              {exchange.reply ? (
                <View style={styles.answer}>
                  <View style={[styles.replyBubble, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <Text style={[styles.replyText, { color: colors.cardForeground }]}>{exchange.reply.reply}</Text>
                    <Text style={[styles.source, { color: colors.mutedForeground }]}>
                      {t(`assistant.poweredBy.${exchange.reply.source}`)}
                    </Text>
                  </View>
                  {exchange.reply.listings.map((listing) => (
                    <ListingCard key={listing.id} listing={listing} onPress={(id) => router.push(`/listings/${id}`)} />
                  ))}
                </View>
              ) : exchange.error ? (
                <Text style={[styles.error, { color: colors.destructive }]}>{exchange.error}</Text>
              ) : (
                <View style={styles.thinking}>
                  <ActivityIndicator color={colors.primary} />
                  <Text style={[styles.source, { color: colors.mutedForeground }]}>{t('assistant.thinking')}</Text>
                </View>
              )}
            </View>
          ))}
        </ScrollView>

        <View style={[styles.composer, { backgroundColor: colors.card, borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, 10) + 64 }]}>
          <TextInput
            testID="assistant-input"
            value={text}
            onChangeText={setText}
            placeholder={t('assistant.placeholder')}
            placeholderTextColor={colors.mutedForeground}
            maxLength={500}
            returnKeyType="search"
            onSubmitEditing={() => void submit(text)}
            style={[styles.input, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.input }]}
          />
          <Pressable
            testID="assistant-send"
            accessibilityRole="button"
            accessibilityLabel={t('assistant.send')}
            disabled={text.trim().length < 2 || ask.isPending}
            onPress={() => void submit(text)}
            style={[styles.send, { backgroundColor: text.trim().length >= 2 ? colors.primary : colors.mutedForeground }]}
          >
            <Feather name="search" size={17} color={colors.primaryForeground} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
      {auth.sheet}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 20, gap: 18 },
  header: { gap: 6 },
  eyebrow: { fontFamily: 'Inter_600SemiBold', fontSize: 10, letterSpacing: 1.2 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 28, letterSpacing: -0.7 },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 13 },
  back: { width: 40, height: 40, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  guestNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, borderRadius: 14, padding: 12 },
  guestNoteText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 12.5, lineHeight: 18 },
  examples: { gap: 9 },
  example: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 14, padding: 13 },
  exampleText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13 },
  exchange: { gap: 10 },
  question: { alignSelf: 'flex-end', maxWidth: '85%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  questionText: { fontFamily: 'Inter_500Medium', fontSize: 14 },
  answer: { gap: 12 },
  replyBubble: { alignSelf: 'flex-start', maxWidth: '92%', borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, gap: 6 },
  replyText: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 20 },
  source: { fontFamily: 'Inter_500Medium', fontSize: 11 },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  error: { fontFamily: 'Inter_500Medium', fontSize: 13 },
  composer: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 22, paddingHorizontal: 15, fontFamily: 'Inter_400Regular', fontSize: 14 },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
