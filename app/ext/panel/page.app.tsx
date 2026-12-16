import type { Metadata } from 'next';
import { PanelChat } from '@/components/desk/panel-chat';

export const metadata: Metadata = { title: 'DeskAuto · Chrome panel', robots: { index: false } };

/** Shown inside the DeskAuto Chrome extension's side panel (an iframe). Public: it has no data until the extension signs it in. */
export default function ExtensionPanelPage() {
  return <PanelChat />;
}
