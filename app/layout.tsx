import type { Metadata } from 'next';
import { Bricolage_Grotesque, Inconsolata, Inter } from 'next/font/google';
import { Providers } from '@/components/desk/providers';
import './globals.css';

// Google Fonts through next/font: downloaded at build time and served by the app itself.
const display = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-bricolage', display: 'swap' });
const sans = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const mono = Inconsolata({ subsets: ['latin'], variable: '--font-inconsolata', display: 'swap' });

export const metadata: Metadata = {
  title: 'Desk auto',
  description: 'Agents with their own computers',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body><Providers>{children}</Providers></body>
    </html>
  );
}
