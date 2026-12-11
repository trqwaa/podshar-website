import { PageSkeleton } from '@/components/PageSkeleton';

/** Пока страница за логином рисуется на сервере — см. `PageSkeleton.tsx`. */
export default function Loading() {
  return <PageSkeleton ns="nav" />;
}
