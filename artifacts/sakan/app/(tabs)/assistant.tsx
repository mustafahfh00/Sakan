import { useTranslation } from 'react-i18next';
import { FeaturePreview } from '@/components/FeaturePreview';

export default function AssistantTab() {
  const { t } = useTranslation();
  return (
    <FeaturePreview
      icon="zap"
      phase={t('feature.assistantPhase')}
      title={t('feature.assistantTitle')}
      description={t('feature.assistantBody')}
      detail={t('feature.noListings')}
    />
  );
}
