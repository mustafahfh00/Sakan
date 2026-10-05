import { useTranslation } from 'react-i18next';
import { FeaturePreview } from '@/components/FeaturePreview';

export default function ChatTab() {
  const { t } = useTranslation();
  return (
    <FeaturePreview
      icon="message-circle"
      phase={t('feature.chatPhase')}
      title={t('feature.chatTitle')}
      description={t('feature.chatBody')}
      detail={t('feature.noListings')}
    />
  );
}
