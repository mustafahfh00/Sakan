import { useTranslation } from 'react-i18next';
import { FeaturePreview } from '@/components/FeaturePreview';

export default function ListingsTab() {
  const { t } = useTranslation();
  return (
    <FeaturePreview
      icon="home"
      phase={t('feature.listingsPhase')}
      title={t('feature.listingsTitle')}
      description={t('feature.listingsBody')}
      detail={t('feature.noListings')}
    />
  );
}
