import { PageSkeleton } from '@/components/PageSkeleton';

/**
 * Переходы между вкладками зала: общий layout зала остаётся, меняется страница
 * под ним, и скелет нужен свой — внешний `(app)/loading.tsx` стоит выше
 * провайдера зала и на смене вкладки не показывается.
 */
export default function Loading() {
  return <PageSkeleton ns="gym" />;
}
