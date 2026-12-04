import { ChevronLeft } from 'lucide-react'
import Link from 'next/link'

interface PageHeaderProps {
  title: string
  cellName?: string
}

const PageHeader = ({ title, cellName }: PageHeaderProps) => (
  <header className="border-b border-gray-100 bg-white px-4 py-3 md:px-6 lg:px-8 lg:py-5">
    <div className="grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2">
      <Link
        href="/home"
        aria-label="홈으로 돌아가기"
        className="flex h-11 w-11 items-center justify-center rounded-full text-gray-900 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <ChevronLeft className="h-6 w-6" aria-hidden="true" />
      </Link>
      <div className="min-w-0 text-center">
        <h1 className="break-words text-xl font-bold text-gray-900">{title}</h1>
        {cellName && (
          <p className="mt-1 break-words text-sm text-gray-500">{cellName}</p>
        )}
      </div>
      <div aria-hidden="true" />
    </div>
  </header>
)

export default PageHeader
