import { UserGrade } from '@/graphql/generated'
import {
  EvaluationMemberRecord,
  IndividualSubmissionCheckType,
  MEETING_GRADE,
  WORSHIP_TYPE,
} from '@/types/evalutation'

// 새가족셀 39·60, 블레싱셀 47, 새싹셀 44는 일반 셀평가 대상이 아닙니다.
const excludedEvaluationCellIds = new Set(['39', '60', '47', '44'])
export const isExcludedEvaluationCell = (
  cellId: string | number | null | undefined
) => excludedEvaluationCellIds.has(String(cellId ?? '').trim())
export const excludedEvaluationMessage =
  '새가족셀·블레싱셀·새싹셀은 셀평가서 작성 대상이 아닙니다.'

export const formatEvaluationSeason = (season: string) =>
  season
    .replace(/^(\d{4})FIRST(?:HALF)?$/, '$1 상반기')
    .replace(/^(\d{4})SECOND(?:HALF)?$/, '$1 하반기')

export function evaluationStatus(record?: EvaluationMemberRecord | null) {
  const valid =
    !!record &&
    Object.values(WORSHIP_TYPE).includes(record.worship as WORSHIP_TYPE) &&
    Object.values(MEETING_GRADE).includes(record.meeting as MEETING_GRADE) &&
    typeof record.description === 'string' &&
    record.description.trim().length > 0
  return valid &&
    record?.evaluationStatus !== IndividualSubmissionCheckType.NOT_SUBMITTED
    ? IndividualSubmissionCheckType.SAVED
    : IndividualSubmissionCheckType.NOT_SUBMITTED
}

export const hasEvaluationFlags = (record?: EvaluationMemberRecord | null) =>
  typeof record?.isKeep === 'boolean' && typeof record?.isNew === 'boolean'

// The cutoff is fixed for the season; it must not move as the current date changes.
export function evaluationCutoff(season: string, configured?: string) {
  const first = /^(\d{4})FIRST(?:HALF)?$/.exec(season)
  const value = configured ?? (first ? `${Number(first[1]) - 1}-10-01` : '')
  const date = new Date(`${value}T00:00:00Z`)
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  )
    throw new Error('새가족 기준일 설정을 확인해주세요')
  return value
}

type Transfer = {
  status: string
  completeDate?: string | null
  toCell: { id: string }
  user: { id: string }
}
export function detectNewMember(
  transfers: Transfer[],
  userId: string,
  cellId: string,
  cutoff: string,
  now = Date.now()
) {
  const start = Date.parse(`${cutoff}T00:00:00+09:00`)
  const dates = transfers
    .filter(
      (t) =>
        t.status === 'CONFIRMED' &&
        t.toCell.id === cellId &&
        t.user.id === userId
    )
    .map((t) =>
      t.completeDate
        ? Date.parse(
            /^\d{4}-\d{2}-\d{2}$/.test(t.completeDate)
              ? `${t.completeDate}T00:00:00+09:00`
              : t.completeDate
          )
        : NaN
    )
    .filter((date) => Number.isFinite(date) && date <= now)
  return dates.length > 0 && Math.max(...dates) >= start
}

// A/B/C/D values are kept identical to the existing evaluation rules.
export function evaluationGrade(worship: string, meeting: string) {
  if (worship === WORSHIP_TYPE.ABSENT) return UserGrade.D
  if (worship === WORSHIP_TYPE.OTHERS_SERVICES) return UserGrade.C
  return meeting === MEETING_GRADE.THIRD ? UserGrade.B : UserGrade.A
}
