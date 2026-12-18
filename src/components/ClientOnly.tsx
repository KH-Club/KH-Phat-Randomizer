'use client';
/**
 * The app keeps its data in the browser (localStorage) and runs the solver in a Web Worker,
 * so it is rendered only on the client.
 */
import dynamic from 'next/dynamic';

const CampApp = dynamic(() => import('./CampApp'), {
  ssr: false,
  loading: () => <div className="p-10 text-center text-sm text-ink-soft">กำลังโหลด…</div>,
});

export default function ClientOnly() {
  return <CampApp />;
}
