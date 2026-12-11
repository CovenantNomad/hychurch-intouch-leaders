import { db } from '@/client/firebaseConfig'
import graphlqlRequestClient from '@/client/graphqlRequestClient'
import { EVALUATIONFORM_COLLCTION as C } from '@/constants/constants'
import {
  FindUserCellTransferResultDocument,
  FindUserCellTransferResultQuery,
} from '@/graphql/generated'
import {
  EvaluationMemberRecord,
  EvaluationSettingType,
  EvaluationSubmissionStatus,
  IndividualSubmissionCheckType,
} from '@/types/evalutation'
import {
  detectNewMember,
  isExcludedEvaluationCell,
  excludedEvaluationMessage,
  evaluationCutoff,
  evaluationStatus,
  hasEvaluationFlags,
} from '@/utils/evaluation'
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore'

export const memberRef = (season: string, id: string) =>
  doc(db, C.EVALUATIONFORM, season, C.MEMBERLIST, id)
export const cellRef = (season: string, id: string) =>
  doc(db, C.EVALUATIONFORM, season, C.SUBMISSION, id)
export const settingsRef = () => doc(db, C.EVALUATIONFORM, C.SETTINGS)

export function assertEvaluationOpen(
  settings: EvaluationSettingType,
  expectedSeason: string
) {
  const now = Date.now()
  const from = settings.entryPeriod?.from?.toMillis()
  const to = settings.entryPeriod?.to?.toMillis()
  if (
    !settings.isActive ||
    settings.seasonName !== expectedSeason ||
    from === undefined ||
    to === undefined ||
    now < from ||
    now >= to
  )
    throw new Error(
      '작성 기간 또는 시즌이 변경되었습니다. 목록에서 다시 확인해주세요'
    )
}

export async function getEvaluationRoster(seasonName: string, ids: string[]) {
  const snapshots = await Promise.all(
    ids.map((id) => getDoc(memberRef(seasonName, id)))
  )
  return Object.fromEntries(
    snapshots.map((snap, index) => [
      ids[index],
      snap.exists() ? (snap.data() as EvaluationMemberRecord) : null,
    ])
  ) as Record<string, EvaluationMemberRecord | null>
}

export async function initializeEvaluation({
  seasonName,
  cellId,
  cellName,
  members,
}: {
  seasonName: string
  cellId: string
  cellName: string
  members: { id: string; name: string }[]
}) {
  if (isExcludedEvaluationCell(cellId))
    throw new Error(excludedEvaluationMessage)
  if (
    !members.length ||
    new Set(members.map((m) => m.id)).size !== members.length
  )
    throw new Error('셀원 명단을 확인해주세요')
  const settings = await getDoc(settingsRef())
  if (!settings.exists()) throw new Error('세팅이 설정되지 않았습니다')
  const setting = settings.data() as EvaluationSettingType
  assertEvaluationOpen(setting, seasonName)
  const cutoff = evaluationCutoff(seasonName, setting.newMemberCutoffDate)
  // A failed transfer query must never be treated as an empty transfer list.
  const result =
    await graphlqlRequestClient.request<FindUserCellTransferResultQuery>(
      FindUserCellTransferResultDocument,
      { id: Number(cellId) }
    )
  if (!result.findCell || !Array.isArray(result.findCell.transfersIn))
    throw new Error('셀 이동정보를 읽어오지 못했습니다')
  const detected = Object.fromEntries(
    members.map((m) => [
      m.id,
      detectNewMember(result.findCell.transfersIn, m.id, cellId, cutoff),
    ])
  )
  await runTransaction(db, async (tx) => {
    const freshSettings = await tx.get(settingsRef())
    if (!freshSettings.exists()) throw new Error('세팅이 설정되지 않았습니다')
    const fresh = freshSettings.data() as EvaluationSettingType
    assertEvaluationOpen(fresh, seasonName)
    if (evaluationCutoff(seasonName, fresh.newMemberCutoffDate) !== cutoff)
      throw new Error('새가족 기준일이 변경되었습니다. 다시 시도해주세요')
    const cell = await tx.get(cellRef(seasonName, cellId))
    if (cell.data()?.submissionStatus === EvaluationSubmissionStatus.COMPLETE)
      throw new Error('이미 최종제출되었습니다')
    const snapshots = await Promise.all(
      members.map((m) => tx.get(memberRef(seasonName, m.id)))
    )
    // Read every document before any writes, and preserve existing false values on retries.
    snapshots.forEach((snapshot, index) => {
      const old = snapshot.data() as EvaluationMemberRecord | undefined
      const member = members[index]
      if (old?.previousCellId && old.previousCellId !== cellId)
        throw new Error(
          '다른 셀에서 작성한 평가가 있습니다. 관리자에게 문의해주세요'
        )
      const patch: EvaluationMemberRecord = {}
      if (!snapshot.exists())
        Object.assign(patch, {
          userId: member.id,
          userName: member.name,
          previousCellId: cellId,
          previousCellName: cellName,
          evaluationStatus: IndividualSubmissionCheckType.NOT_SUBMITTED,
        })
      if (typeof old?.isKeep !== 'boolean') patch.isKeep = false
      if (typeof old?.isNew !== 'boolean') patch.isNew = detected[member.id]
      if (Object.keys(patch).length)
        tx.set(memberRef(seasonName, member.id), patch, { merge: true })
    })
    if (!cell.data()?.initializedAt)
      tx.set(
        cellRef(seasonName, cellId),
        {
          cellId,
          cellName,
          initializedAt: serverTimestamp(),
          newMemberCutoffDate: cutoff,
          submissionStatus: EvaluationSubmissionStatus.INPROGRESS,
        },
        { merge: true }
      )
  })
}

export async function finalizeEvaluation({
  seasonName,
  cellId,
  memberIds,
}: {
  seasonName: string
  cellId: string
  memberIds: string[]
}) {
  if (!memberIds.length || new Set(memberIds).size !== memberIds.length)
    throw new Error('셀원 명단을 확인해주세요')
  await runTransaction(db, async (tx) => {
    const settings = await tx.get(settingsRef())
    if (!settings.exists()) throw new Error('세팅이 설정되지 않았습니다')
    assertEvaluationOpen(settings.data() as EvaluationSettingType, seasonName)
    const cell = await tx.get(cellRef(seasonName, cellId))
    if (!cell.data()?.initializedAt)
      throw new Error('셀평가서 작성을 먼저 시작해주세요')
    if (cell.data()?.submissionStatus === EvaluationSubmissionStatus.COMPLETE)
      throw new Error('이미 최종제출되었습니다')
    const records = await Promise.all(
      memberIds.map((id) => tx.get(memberRef(seasonName, id)))
    )
    if (
      records.some(
        (snap) =>
          snap.data()?.previousCellId !== cellId ||
          !hasEvaluationFlags(snap.data()) ||
          evaluationStatus(snap.data()) !== IndividualSubmissionCheckType.SAVED
      )
    )
      throw new Error('모든 셀원의 평가를 저장한 뒤 최종제출해주세요')
    tx.update(cellRef(seasonName, cellId), {
      submissionStatus: EvaluationSubmissionStatus.COMPLETE,
      submissionDate: serverTimestamp(),
    })
  })
}
