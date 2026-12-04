import graphlqlRequestClient from '@/client/graphqlRequestClient'
import Container from '@/components/Atoms/Container/Container'
import DescriptionTextArea from '@/components/Blocks/EvaluationForm/DescriptionTextArea'
import MeetingRadioGroup from '@/components/Blocks/EvaluationForm/MeetingRadioGroup'
import WorshipRadioGroup from '@/components/Blocks/EvaluationForm/WorshipRadioGroup'
import EvaluationBadges from '@/components/Organisms/Cell/CellEvaluationForm/EvaluationBadges'
import {
  createIndividaulEvaluation,
  getIndividaulEvaluationSubmission,
  getCellSubmissionStatus,
} from '@/firebase/evaluation/evaluation'
import {
  RoleType,
  useFindMyCellMemberQuery,
  useUpdateUserMutation,
} from '@/graphql/generated'
import {
  EvaluationFormInputType,
  EvaluationSubmissionStatus,
  MEETING_GRADE,
  WORSHIP_TYPE,
} from '@/types/evalutation'
import { textForFirebase, textViewForFirebaseText } from '@/utils/utils'
import { evaluationGrade, hasEvaluationFlags } from '@/utils/evaluation'
import { useFindCellMembers } from '@/hooks/useFindCellMembers'
import { useAuth } from '@/hooks/useAuth'
import { ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/20/solid'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/router'
import React, { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import toast from 'react-hot-toast'
import { useSetRecoilState } from 'recoil'
import { stateSetting } from '@/stores/stateSetting'

type Drafts = Record<string, EvaluationFormInputType>

export default function CellEvaluationDetailScreen() {
  const router = useRouter()
  const setSetting = useSetRecoilState(stateSetting)
  const { userInfo } = useAuth()
  const seasonName =
    typeof router.query.seasonName === 'string' ? router.query.seasonName : ''
  const id = typeof router.query.id === 'string' ? router.query.id : ''
  const cellId = userInfo?.cell?.id
  const drafts = useRef<Drafts>({})
  const roster = useFindCellMembers()
  const members = (roster.data?.myCellMembers ?? [])
    .filter((m) => !m.roles.includes(RoleType.CellLeader))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const index = members.findIndex((m) => m.id === id)
  const record = useQuery({
    queryKey: ['getIndividaulEvaluationSubmission', seasonName, id],
    queryFn: () =>
      getIndividaulEvaluationSubmission({ seasonName, userId: id }),
    enabled: !!seasonName && !!id,
  })
  const status = useQuery({
    queryKey: ['getCellSubmissionStatus', seasonName, cellId],
    queryFn: () => getCellSubmissionStatus({ seasonName, cellId: cellId! }),
    enabled: !!seasonName && !!cellId,
  })
  const back = () => {
    if (
      Object.keys(drafts.current).length &&
      !window.confirm(
        '다른 셀원에게 저장하지 않은 입력이 있습니다. 목록으로 돌아갈까요?'
      )
    )
      return
    setSetting((old) => ({ ...old, cellSelectedCategoryId: 3 }))
    router.push('/cell')
  }
  const heading = (
    <div className="relative flex h-14 items-center justify-center border-b">
      <button
        type="button"
        aria-label="셀원명단으로 돌아가기"
        onClick={back}
        className="absolute left-0 p-3"
      >
        <ChevronLeftIcon className="h-5 w-5" />
      </button>
      <h1 className="font-medium">셀원정보 입력</h1>
    </div>
  )
  if (record.isLoading || status.isLoading || roster.isLoading)
    return (
      <Container>
        {heading}
        <p className="py-8" role="status">
          셀원정보를 불러오는 중입니다.
        </p>
      </Container>
    )
  if (record.isError || status.isError || roster.isError)
    return (
      <Container>
        {heading}
        <p className="py-8" role="alert">
          셀원정보를 불러오지 못했습니다. 목록으로 돌아가 다시 시도해주세요.
        </p>
      </Container>
    )
  if (
    index < 0 ||
    !cellId ||
    record.data?.previousCellId !== cellId ||
    !hasEvaluationFlags(record.data) ||
    !status.data?.initializedAt ||
    status.data.submissionStatus === EvaluationSubmissionStatus.COMPLETE
  )
    return (
      <Container>
        {heading}
        <p className="py-8">목록에서 작성 상태를 확인해주세요.</p>
      </Container>
    )
  const draftKey = `${seasonName}:${cellId}:${id}`
  const initial = drafts.current[draftKey] ?? {
    worship: record.data?.worship || WORSHIP_TYPE.INTOUCH_OFFLINE,
    meeting: record.data?.meeting || MEETING_GRADE.FIRST,
    description: textViewForFirebaseText(record.data?.description || ''),
    isKeep: record.data?.isKeep === true,
    isNew: record.data?.isNew === true,
  }
  return (
    <EvaluationEditor
      key={draftKey}
      seasonName={seasonName}
      id={id}
      cellId={cellId}
      cellName={userInfo!.cell!.name}
      name={members[index].name}
      index={index}
      count={members.length}
      initial={initial}
      remember={(values) => {
        drafts.current[draftKey] = values
      }}
      saved={() => {
        delete drafts.current[draftKey]
      }}
      navigate={(offset) =>
        router.push(
          `/cell/evaluations/${seasonName}/${members[index + offset].id}`
        )
      }
      back={back}
    />
  )
}

function EvaluationEditor({
  seasonName,
  id,
  cellId,
  cellName,
  name,
  index,
  count,
  initial,
  remember,
  saved,
  navigate,
  back,
}: {
  seasonName: string
  id: string
  cellId: string
  cellName: string
  name: string
  index: number
  count: number
  initial: EvaluationFormInputType
  remember: (v: EvaluationFormInputType) => void
  saved: () => void
  navigate: (offset: number) => void
  back: () => void
}) {
  const queryClient = useQueryClient()
  const {
    handleSubmit,
    control,
    register,
    watch,
    getValues,
    setValue,
    reset,
    formState: { errors, isDirty },
  } = useForm<EvaluationFormInputType>({ defaultValues: initial })
  const [saving, setSaving] = useState(false)
  const lock = useRef(false)
  const member = useFindMyCellMemberQuery(graphlqlRequestClient, { id })
  const grade = useUpdateUserMutation(graphlqlRequestClient)
  const mutation = useMutation({ mutationFn: createIndividaulEvaluation })
  const isKeep = watch('isKeep')
  const isNew = watch('isNew')
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (isDirty || saving) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [isDirty, saving])
  const leave = () => {
    if (saving) return
    if (
      isDirty &&
      !window.confirm('저장하지 않은 변경사항이 있습니다. 목록으로 돌아갈까요?')
    )
      return
    back()
  }
  const move = (offset: number) => {
    if (saving || index + offset < 0 || index + offset >= count) return
    if (isDirty) remember(getValues())
    navigate(offset)
  }
  const submit = async (values: EvaluationFormInputType) => {
    if (lock.current || !member.data || member.data.user.cell?.id !== cellId)
      return
    lock.current = true
    setSaving(true)
    try {
      await mutation.mutateAsync({
        seasonName,
        userId: id,
        userName: name,
        previousCellId: cellId,
        previousCellName: cellName,
        ...values,
        description: textForFirebase(values.description),
      })
      // Keep the established grade rules, but only update after the evaluation is saved.
      const user = member.data.user
      try {
        await grade.mutateAsync({
          input: {
            id: user.id,
            name: user.name,
            gender: user.gender!,
            grade: evaluationGrade(values.worship, values.meeting),
            isActive: user.isActive,
            phone: user.phone,
            birthday: user.birthday!,
            address: user.address,
            description: user.description,
            registrationDate: user.registrationDate,
          },
        })
      } catch {
        toast.error(
          '평가는 저장되었지만 셀원 등급 반영에 실패했습니다. 다시 저장해주세요'
        )
        return
      }
      saved()
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['getIndividaulEvaluationSubmission', seasonName, id],
        }),
        queryClient.invalidateQueries({
          queryKey: ['getIndividaulSubmissionStatus', seasonName, id],
        }),
        queryClient.invalidateQueries({
          queryKey: ['evaluationRoster', seasonName],
        }),
        queryClient.invalidateQueries({
          queryKey: ['findMyCellMember', { id }],
        }),
      ])
      reset(values)
      toast.success('셀원정보가 저장되었습니다')
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : '저장에 실패했습니다. 다시 시도해주세요'
      )
    } finally {
      lock.current = false
      setSaving(false)
    }
  }
  return (
    <div className="lg:pt-8">
      <Container>
        <div className="relative flex h-14 items-center justify-center border-b">
          <button
            type="button"
            disabled={saving}
            aria-label="셀원명단으로 돌아가기"
            onClick={leave}
            className="absolute left-0 p-3"
          >
            <ChevronLeftIcon className="h-5 w-5" />
          </button>
          <h1 className="font-medium">셀원정보 입력</h1>
        </div>
        <div className="flex items-center justify-between py-6">
          <button
            type="button"
            aria-label="이전 셀원"
            disabled={index === 0 || saving}
            onClick={() => move(-1)}
            className="rounded-lg bg-gray-50 p-3 disabled:opacity-30"
          >
            <ChevronLeftIcon className="h-4 w-4" />
          </button>
          <div className="text-center">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <h2 className="text-lg font-semibold">{name}</h2>
              <EvaluationBadges isKeep={isKeep} isNew={isNew} />
            </div>
            <p className="mt-1 text-xs text-gray-500">
              {index + 1} / {count}명
            </p>
          </div>
          <button
            type="button"
            aria-label="다음 셀원"
            disabled={index === count - 1 || saving}
            onClick={() => move(1)}
            className="rounded-lg bg-gray-50 p-3 disabled:opacity-30"
          >
            <ChevronRightIcon className="h-4 w-4" />
          </button>
        </div>
        {member.isError && (
          <p role="alert" className="text-red-600">
            셀원정보를 읽어오지 못했습니다.{' '}
            <button onClick={() => member.refetch()}>다시 시도</button>
          </p>
        )}
        <form className="relative" onSubmit={handleSubmit(submit)}>
          <fieldset disabled={saving}>
            <div className="rounded-lg border bg-gray-50 px-3 mb-5">
              {(['isKeep', 'isNew'] as const).map((field) => (
                <div
                  key={field}
                  className="flex min-h-[58px] items-center justify-between gap-3 border-b last:border-b-0"
                >
                  <span className="text-sm font-medium">
                    {field === 'isKeep' ? '킵셀원' : '새가족'}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="text-xs text-gray-500">
                      {field === 'isKeep'
                        ? watch(field)
                          ? '선택'
                          : '미선택'
                        : watch(field)
                        ? '해당'
                        : '미해당'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={watch(field)}
                      aria-label={field === 'isKeep' ? '킵셀원' : '새가족'}
                      onClick={() =>
                        setValue(field, !watch(field), { shouldDirty: true })
                      }
                      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
                        watch(field) ? 'bg-blue-600' : 'bg-gray-300'
                      }`}
                    >
                      <span
                        className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${
                          watch(field) ? 'left-6' : 'left-1'
                        }`}
                      />
                    </button>
                  </span>
                </div>
              ))}
            </div>
            <WorshipRadioGroup control={control} errors={errors} />
            <MeetingRadioGroup control={control} errors={errors} />
            <DescriptionTextArea
              data={member.data}
              errors={errors}
              watch={watch}
              register={register}
            />
          </fieldset>
        </form>
        {saving && (
          <p role="status" className="mt-2 text-sm text-blue-600">
            저장 중입니다…
          </p>
        )}
      </Container>
    </div>
  )
}
