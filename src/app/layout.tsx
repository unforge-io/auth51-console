import type { Metadata } from 'next'
import localFont from 'next/font/local'
import { ClerkProvider } from '@clerk/nextjs'
import { LayoutShell } from '@/components/layout/LayoutShell'
import './globals.css'

/**
 * Inter — primary typeface. Variable font, self-hosted (src/app/fonts) so the build
 * never depends on fetching fonts from Google. Same family Linear, Stripe Docs, and
 * Vercel use.
 */
const inter = localFont({
  src: './fonts/inter-latin-var.woff2',
  weight: '400 700',
  style: 'normal',
  variable: '--font-sans',
  display: 'swap',
  fallback: ['system-ui', 'sans-serif'],
})

/**
 * JetBrains Mono — used in code blocks, inline code, mono eyebrows. Self-hosted.
 */
const jetbrainsMono = localFont({
  src: './fonts/jetbrains-mono-latin-var.woff2',
  weight: '400 600',
  style: 'normal',
  variable: '--font-mono',
  display: 'swap',
  fallback: ['ui-monospace', 'SFMono-Regular', 'monospace'],
})

export const metadata: Metadata = {
  metadataBase: new URL('https://auth51.com'),
  title: {
    default: 'Auth51 — Identity, authorization, and audit for AI agents',
    template: '%s · Auth51',
  },
  description:
    'Auth51 is the control plane that lets your enterprise deploy AI agents safely — registered, scope-bound, and provably tied to approved code.',
  applicationName: 'Auth51',
  keywords: [
    'agent identity',
    'agentic JWT',
    'AI agent security',
    'OAuth for agents',
    'agent authorization',
    'IETF',
    'draft-goswami-agentic-jwt',
  ],
  authors: [{ name: 'Unforge' }],
  creator: 'Unforge',
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: 'https://auth51.com',
    siteName: 'Auth51',
    title: 'Auth51 — Identity, authorization, and audit for AI agents',
    description:
      'The control plane that lets your enterprise deploy AI agents safely.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Auth51 — Identity, authorization, and audit for AI agents',
    description:
      'The control plane that lets your enterprise deploy AI agents safely.',
  },
  robots: {
    index: true,
    follow: true,
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <ClerkProvider>
      <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable} dark`}>
        <body className="min-h-screen flex flex-col">
          <LayoutShell>{children}</LayoutShell>
        </body>
      </html>
    </ClerkProvider>
  )
}
