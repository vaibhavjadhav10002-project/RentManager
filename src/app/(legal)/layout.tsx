import Link from 'next/link'
import { LEGAL } from '@/lib/legal'

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#fafafa] text-neutral-900">
      <header className="border-b border-neutral-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-5 py-4">
          <Link href="/" className="text-lg font-extrabold text-[#F15A24]">{LEGAL.appName}</Link>
          <nav className="flex gap-4 text-sm font-medium text-neutral-600">
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/delete-account">Delete account</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-8 pb-16 text-[15px] leading-relaxed [&_h1]:mb-2 [&_h1]:text-3xl [&_h1]:font-extrabold [&_h2]:mb-2 [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-bold [&_p]:mb-3 [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-6 [&_li]:mb-1 [&_a]:text-[#F15A24] [&_a]:underline">
        {children}
      </main>
    </div>
  )
}
