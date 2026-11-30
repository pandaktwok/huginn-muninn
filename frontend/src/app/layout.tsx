import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Huginn & Muninn',
  description: 'Registro em campo e gestão dos colaboradores',
  manifest: '/manifest.json',
  themeColor: '#020613',
  icons: {
    icon: [
      { url: '/brand/muninn/favicon.ico' },
      { url: '/brand/muninn/favicon.svg', type: 'image/svg+xml' },
    ],
    apple: '/brand/muninn/apple-touch-icon.png',
  },
  viewport: 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-BR" data-brand="muninn" suppressHydrationWarning>
      <body className="bg-bgLight text-charcoal antialiased selection:bg-accentPeach/30">
        {children}
      </body>
    </html>
  );
}
