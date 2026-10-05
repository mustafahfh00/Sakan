import { useTranslation } from 'react-i18next';
import { FeaturePreview } from '@/components/FeaturePreview';

export default function RoommatesTab() {
  const { t } = useTranslation();
  return (
    <FeaturePreview
      icon="users"
      phase={t('feature.roommatesPhase')}
      title={t('feature.roommatesTitle')}
      description={t('feature.roommatesBody')}
      detail={t('feature.noListings')}
    />
  );
}
