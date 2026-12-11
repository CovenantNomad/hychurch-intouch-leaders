import React, { useState } from 'react'
import { RoleType } from '@/graphql/generated'
import { useFindCellMembers } from '@/hooks/useFindCellMembers'
import { useAuth } from '@/hooks/useAuth'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getCellSubmissionStatus } from '@/firebase/evaluation/evaluation'
import {
  finalizeEvaluation,
  getEvaluationRoster,
  initializeEvaluation,
} from '@/firebase/evaluation/lifecycle'
import {
  EvaluationSubmissionStatus,
  IndividualSubmissionCheckType,
} from '@/types/evalutation'
import {
  evaluationCutoff,
  isExcludedEvaluationCell,
  excludedEvaluationMessage,
  evaluationStatus,
  formatEvaluationSeason,
  hasEvaluationFlags,
} from '@/utils/evaluation'
import CellEvaluationFormListItem from './CellEvaluationFormListItem'
import CellEvaluationFormSubmissionModal from './CellEvaluationFormSubmissionModal'
import toast from 'react-hot-toast'
import dayjs from 'dayjs'

export default function CellEvaluationFormList({
  seasonName,
  newMemberCutoffDate,
}: {
  seasonName: string
  newMemberCutoffDate?: string
}) {
  const queryClient = useQueryClient()
  const { userInfo } = useAuth()
  const cellId = userInfo?.cell?.id
  const excluded = isExcludedEvaluationCell(cellId)
  const roster = useFindCellMembers()
  const members = (roster.data?.myCellMembers ?? [])
    .filter((m) => !m.roles.includes(RoleType.CellLeader))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const ids = members.map((m) => m.id)
  const [open, setOpen] = useState(false)
  const status = useQuery({
    queryKey: ['getCellSubmissionStatus', seasonName, cellId],
    queryFn: () => getCellSubmissionStatus({ seasonName, cellId: cellId! }),
    enabled: !!cellId && !excluded,
  })
  const records = useQuery({
    queryKey: ['evaluationRoster', seasonName, cellId, ids],
    queryFn: () => getEvaluationRoster(seasonName, ids),
    enabled: !!cellId && !excluded && !!roster.data,
  })
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ['evaluationRoster', seasonName],
      }),
      queryClient.invalidateQueries({
        queryKey: ['getCellSubmissionStatus', seasonName, cellId],
      }),
      queryClient.invalidateQueries({
        queryKey: ['getIndividaulEvaluationSubmission', seasonName],
      }),
    ])
  }
  const initialize = useMutation({
    mutationFn: initializeEvaluation,
    onSuccess: refresh,
    onError: (error: Error) => toast.error(error.message),
  })
  const submit = useMutation({
    mutationFn: finalizeEvaluation,
    onSuccess: async () => {
      setOpen(false)
      await refresh()
      toast.success('최종제출 되었습니다')
    },
    onError: (error: Error) => toast.error(error.message),
  })
  if (excluded)
    return (
      <section
        role="status"
        className="mt-7 rounded-lg bg-gray-50 p-6 text-sm text-gray-600"
      >
        {excludedEvaluationMessage}
      </section>
    )
  if (!cellId || roster.isLoading || status.isLoading || records.isLoading)
    return <p role="status">셀원정보를 불러오는 중입니다.</p>
  if (
    roster.isError ||
    status.isError ||
    records.isError ||
    !status.data ||
    !records.data
  )
    return (
      <div role="alert">
        셀원정보를 불러오지 못했습니다.{' '}
        <button
          onClick={() => {
            roster.refetch()
            status.refetch()
            records.refetch()
          }}
          className="text-blue-600"
        >
          다시 시도
        </button>
      </div>
    )
  if (status.data.submissionStatus === EvaluationSubmissionStatus.COMPLETE)
    return (
      <div className="rounded-lg border p-6 text-center">
        <p className="font-semibold">최종제출 완료</p>
        <p className="mt-2">
          모든 정보가 제출되었습니다
          <br />
          셀원정보 작성하시느라 수고하셨습니다
        </p>
        {status.data.submissionDate && (
          <p className="text-sm mt-1">
            (제출시각:{' '}
            {dayjs(status.data.submissionDate.seconds * 1000).format(
              'YYYY-MM-DD HH:mm:ss'
            )}
            )
          </p>
        )}
      </div>
    )
  const ready =
    !!status.data.initializedAt &&
    members.length > 0 &&
    ids.every((id) => hasEvaluationFlags(records.data[id]))
  const saved =
    ready &&
    ids.every(
      (id) =>
        evaluationStatus(records.data[id]) ===
        IndividualSubmissionCheckType.SAVED
    )
  let cutoffLabel = '기준일 설정 필요'
  try {
    cutoffLabel =
      evaluationCutoff(seasonName, newMemberCutoffDate).replace(/-/g, '.') +
      '부터'
  } catch {
    /* Initialization explains invalid settings. */
  }
  if (!ready)
    return (
      <section className="pt-7 pb-4">
        <h3 className="text-lg font-semibold">
          우리 셀의 평가 작성을 시작해요
        </h3>
        <p className="mt-3 text-sm text-gray-500">
          셀 이동정보를 기준으로 새가족을 자동 표시합니다.
          <br />
          작성하면서 직접 수정할 수 있어요.
        </p>
        <dl className="my-6 space-y-3 rounded-lg bg-gray-50 p-4 text-sm">
          <div className="flex justify-between">
            <dt>작성 시즌</dt>
            <dd className="font-medium">
              {formatEvaluationSeason(seasonName)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt>우리 셀원</dt>
            <dd>{members.length}명</dd>
          </div>
          <div className="flex justify-between">
            <dt>새가족 자동 표시 기준</dt>
            <dd>{cutoffLabel}</dd>
          </div>
        </dl>
        <button
          disabled={
            !members.length ||
            initialize.isLoading ||
            roster.isFetching ||
            records.isFetching
          }
          onClick={() =>
            initialize.mutate({
              seasonName,
              cellId,
              cellName: userInfo!.cell!.name,
              members,
            })
          }
          className="w-full rounded-lg bg-blue-600 py-3 text-white disabled:bg-gray-400"
        >
          {initialize.isLoading ? '셀원정보 준비 중…' : '셀평가서 작성하기'}
        </button>
        <p className="mt-3 text-xs text-gray-500">
          이미 저장한 평가와 킵·새가족 선택은 유지됩니다.
        </p>
      </section>
    )
  return (
    <div>
      <h3 className="text-base font-medium leading-7">셀원명단</h3>
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-3 mt-2">
        {members.map((member) => (
          <CellEvaluationFormListItem
            key={member.id}
            seasonName={seasonName}
            member={member}
            record={records.data[member.id]}
          />
        ))}
      </div>
      <div className="mt-4 flex gap-4 text-sm">
        <span className="text-purple-700">
          킵셀원 {ids.filter((id) => records.data[id]?.isKeep).length}명
        </span>
        <span className="text-green-700">
          새가족 {ids.filter((id) => records.data[id]?.isNew).length}명
        </span>
      </div>
      <button
        disabled={
          !saved ||
          submit.isLoading ||
          roster.isFetching ||
          records.isFetching ||
          status.isFetching
        }
        onClick={() => setOpen(true)}
        className="mt-12 w-full py-3 bg-blue-600 text-white disabled:bg-gray-600"
      >
        최종제출
      </button>
      <CellEvaluationFormSubmissionModal
        open={open}
        setOpen={setOpen}
        actionHandler={() => {
          if (!submit.isLoading && saved)
            submit.mutate({ seasonName, cellId, memberIds: ids })
        }}
      />
    </div>
  )
}
