import {
  EvaluationMemberRecord,
  IndividualSubmissionCheckType,
} from '@/types/evalutation'
import { Member } from '@/types/member'
import { ChevronRightIcon } from '@heroicons/react/20/solid'
import Link from 'next/link'
import React from 'react'
import { evaluationStatus } from '@/utils/evaluation'
import EvaluationBadges from './EvaluationBadges'

export default function CellEvaluationFormListItem({
  seasonName,
  member,
  record,
}: {
  seasonName: string
  member: Member
  record?: EvaluationMemberRecord | null
}) {
  const saved = evaluationStatus(record) === IndividualSubmissionCheckType.SAVED
  return (
    <Link href={`/cell/evaluations/${seasonName}/${member.id}`}>
      <div className="flex justify-between items-center border rounded-md py-3 px-3 gap-2">
        <span className="flex flex-wrap items-center gap-2">
          {member.name}
          <EvaluationBadges isKeep={record?.isKeep} isNew={record?.isNew} />
        </span>
        <span className="flex items-center gap-3 shrink-0">
          <span
            className={`rounded-full px-2 py-1 text-xs font-medium ring-1 ring-inset ${
              saved
                ? 'bg-green-50 text-green-700 ring-green-600/20'
                : 'bg-red-50 text-red-700 ring-red-600/10'
            }`}
          >
            {saved ? '저장됨' : '미작성'}
          </span>
          <ChevronRightIcon className="h-5 w-5" />
        </span>
      </div>
    </Link>
  )
}
