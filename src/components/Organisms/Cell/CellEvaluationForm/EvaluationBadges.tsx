import { Bookmark, Sprout } from 'lucide-react'
import React from 'react'

export default function EvaluationBadges({
  isKeep,
  isNew,
}: {
  isKeep?: boolean
  isNew?: boolean
}) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {isKeep && (
        <span className="inline-flex items-center gap-1 rounded bg-purple-50 px-2 py-0.5 text-xs font-medium text-purple-700">
          <Bookmark className="h-3 w-3" aria-hidden="true" />킵
        </span>
      )}
      {isNew && (
        <span className="inline-flex items-center gap-1 rounded bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
          <Sprout className="h-3 w-3" aria-hidden="true" />
          새가족
        </span>
      )}
    </span>
  )
}
