const assert = require('node:assert/strict')
const { test } = require('node:test')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
function load(file, dependencies = {}) {
  const code = ts.transpileModule(
    readFileSync(path.join(__dirname, '..', file), 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
      },
    }
  ).outputText
  const evaluated = { exports: {} }
  vm.runInNewContext(code, {
    module: evaluated,
    exports: evaluated.exports,
    console: { log() {} },
    require(name) {
      if (Object.hasOwn(dependencies, name)) return dependencies[name]
      throw Error(`Unmocked dependency: ${name}`)
    },
  })
  return evaluated.exports
}
const types = load('src/types/evalutation.ts')
const helpers = load('src/utils/evaluation.ts', {
  '@/types/evalutation': types,
  '@/graphql/generated': { UserGrade: { A: 'A', B: 'B', C: 'C', D: 'D' } },
})
const complete = {
  userId: '1',
  previousCellId: '14',
  worship: types.WORSHIP_TYPE.INTOUCH_OFFLINE,
  meeting: types.MEETING_GRADE.FIRST,
  description: '기존 소개',
  isKeep: false,
  isNew: false,
}
const season = '2027FIRSTHALF'
const memberPath = (id) => `EvaluationForm/${season}/MEMBERLIST/${id}`
const cellPath = `EvaluationForm/${season}/SUBMISSION/14`
const settingPath = 'EvaluationForm/Settings'
const transfer = (id, completeDate, extra = {}) => ({
  status: 'CONFIRMED',
  user: { id },
  toCell: { id: '14' },
  completeDate,
  ...extra,
})
function fixture({
  records = {},
  transfers = [transfer('1', '2026-10-01')],
  queryFailure,
  transactionFailure,
} = {}) {
  const data = new Map(
    Object.entries({
      [settingPath]: {
        isActive: true,
        seasonName: season,
        entryPeriod: {
          from: { toMillis: () => 0 },
          to: { toMillis: () => Date.now() + 86400000 },
        },
      },
      ...records,
    })
  )
  const commits = []
  const snapshot = (ref) => ({
    exists: () => data.has(ref),
    data: () => data.get(ref),
  })
  const firestore = {
    doc: (_db, ...parts) => parts.join('/'),
    getDoc: async (ref) => snapshot(ref),
    serverTimestamp: () => 'timestamp',
    runTransaction: async (_db, action) => {
      const writes = []
      await action({
        get: async (ref) => {
          assert.equal(writes.length, 0, 'all reads precede writes')
          return snapshot(ref)
        },
        set: (ref, value, options) =>
          writes.push({ ref, value, merge: options?.merge }),
        update: (ref, value) => writes.push({ ref, value, merge: true }),
      })
      if (transactionFailure) throw Error(transactionFailure)
      for (const { ref, value, merge } of writes)
        data.set(ref, merge ? { ...data.get(ref), ...value } : value)
      commits.push(...writes)
    },
  }
  const dependencies = {
    '@/client/firebaseConfig': { db: {} },
    '@/client/graphqlRequestClient': {
      request: async () => {
        if (queryFailure) throw Error(queryFailure)
        return { findCell: { transfersIn: transfers } }
      },
    },
    '@/constants/constants': {
      EVALUATIONFORM_COLLCTION: {
        EVALUATIONFORM: 'EvaluationForm',
        SETTINGS: 'Settings',
        MEMBERLIST: 'MEMBERLIST',
        SUBMISSION: 'SUBMISSION',
      },
    },
    '@/graphql/generated': { FindUserCellTransferResultDocument: 'query' },
    '@/types/evalutation': types,
    '@/utils/evaluation': helpers,
    'firebase/firestore': firestore,
  }
  const lifecycle = load('src/firebase/evaluation/lifecycle.ts', dependencies)
  const evaluation = load('src/firebase/evaluation/evaluation.ts', {
    ...dependencies,
    './lifecycle': lifecycle,
    '@/utils/utils': { makeErrorMessage: (e) => e.message || String(e) },
    'react-hot-toast': { error() {} },
  })
  return { lifecycle, evaluation, data, commits }
}
const initializeInput = {
  seasonName: season,
  cellId: '14',
  cellName: '우리셀',
  members: [
    { id: '1', name: '첫째' },
    { id: '2', name: '둘째' },
    { id: '3', name: '셋째' },
  ],
}

test('FIRST/SECOND and legacy HALF suffix display correctly without changing storage ids', () => {
  for (const suffix of ['FIRST', 'FIRSTHALF'])
    assert.equal(helpers.formatEvaluationSeason('2027' + suffix), '2027 상반기')
  for (const suffix of ['SECOND', 'SECONDHALF'])
    assert.equal(helpers.formatEvaluationSeason('2027' + suffix), '2027 하반기')
  assert.equal(helpers.formatEvaluationSeason('custom'), 'custom')
})
test('cutoff is season-based and invalid dates are rejected', () => {
  assert.equal(helpers.evaluationCutoff('2027FIRST'), '2026-10-01')
  assert.equal(helpers.evaluationCutoff('2028FIRSTHALF'), '2027-10-01')
  assert.equal(
    helpers.evaluationCutoff('2027SECOND', '2027-04-01'),
    '2027-04-01'
  )
  for (const value of ['2026-13-01', '2026-02-30', '', 'bad'])
    assert.throws(() => helpers.evaluationCutoff(season, value), /기준일/)
  assert.throws(() => helpers.evaluationCutoff('2027SECOND'), /기준일/)
})
test('October boundary uses Korea time, confirmed transfers, current cell, and nonfuture dates', () => {
  const now = Date.parse('2026-12-04T00:00:00+09:00')
  const detect = (transfers) =>
    helpers.detectNewMember(transfers, '1', '14', '2026-10-01', now)
  assert.equal(detect([transfer('1', '2026-09-30T14:59:59Z')]), false)
  assert.equal(detect([transfer('1', '2026-09-30T15:00:00Z')]), true)
  assert.equal(detect([transfer('1', '2026-10-01')]), true)
  for (const t of [
    transfer('1', null),
    transfer('1', 'bad'),
    transfer('1', '2027-01-01'),
    transfer('1', '2026-10-01', { status: 'ORDERED' }),
    transfer('1', '2026-10-01', { toCell: { id: '99' } }),
    transfer('2', '2026-10-01'),
  ])
    assert.equal(detect([t]), false)
  assert.equal(
    detect([transfer('1', '2026-02-01'), transfer('1', '2026-11-01')]),
    true
  )
})
test('placeholders remain unsubmitted while legacy complete evaluations remain saved', () => {
  assert.equal(
    helpers.evaluationStatus({ isNew: true, isKeep: false }),
    'NOT_SUBMITTED'
  )
  assert.equal(helpers.evaluationStatus(complete), 'SAVED')
  assert.equal(
    helpers.evaluationStatus({
      ...complete,
      evaluationStatus: 'NOT_SUBMITTED',
    }),
    'NOT_SUBMITTED'
  )
  assert.equal(
    helpers.evaluationStatus({ ...complete, description: '' }),
    'NOT_SUBMITTED'
  )
})
test('initialization atomically writes full roster as unsubmitted and INPROGRESS', async () => {
  const f = fixture()
  await f.lifecycle.initializeEvaluation(initializeInput)
  assert.equal(f.data.get(cellPath).submissionStatus, 'INPROGRESS')
  assert.equal(f.data.get(memberPath('1')).isNew, true)
  assert.equal(f.data.get(memberPath('2')).isNew, false)
  for (const m of initializeInput.members)
    assert.equal(
      helpers.evaluationStatus(f.data.get(memberPath(m.id))),
      'NOT_SUBMITTED'
    )
})
test('reinitialization preserves manually saved false, true and evaluation content; only adds missing members', async () => {
  const f = fixture({
    records: { [memberPath('1')]: { ...complete, isKeep: true, isNew: false } },
  })
  await f.lifecycle.initializeEvaluation(initializeInput)
  await f.lifecycle.initializeEvaluation(initializeInput)
  assert.equal(f.data.get(memberPath('1')).isNew, false)
  assert.equal(f.data.get(memberPath('1')).isKeep, true)
  assert.equal(f.data.get(memberPath('1')).description, '기존 소개')
  assert.equal(helpers.evaluationStatus(f.data.get(memberPath('1'))), 'SAVED')
  assert.equal(f.commits.filter((w) => w.ref === memberPath('1')).length, 0)
  await f.lifecycle.initializeEvaluation({
    ...initializeInput,
    members: [...initializeInput.members, { id: '4', name: '추가' }],
  })
  assert.equal(f.data.get(memberPath('4')).isKeep, false)
  assert.equal(f.data.get(memberPath('1')).isNew, false)
})
test('legacy evaluation without flags keeps fields and adds only missing flags', async () => {
  const { isKeep: _keep, isNew: _new, ...legacy } = complete
  const f = fixture({ records: { [memberPath('1')]: legacy } })
  await f.lifecycle.initializeEvaluation(initializeInput)
  assert.equal(f.data.get(memberPath('1')).description, '기존 소개')
  assert.equal(f.data.get(memberPath('1')).isNew, true)
  assert.equal(helpers.evaluationStatus(f.data.get(memberPath('1'))), 'SAVED')
})
test('transfer errors and transaction failures never leave partial initialization', async () => {
  for (const options of [
    { queryFailure: '네트워크 실패' },
    { transactionFailure: '쓰기 실패' },
  ]) {
    const f = fixture(options)
    await assert.rejects(
      f.lifecycle.initializeEvaluation(initializeInput),
      /실패/
    )
    assert.equal(f.data.has(cellPath), false)
    assert.equal(f.data.has(memberPath('1')), false)
  }
})
test('finalized or foreign-cell evaluations cannot be reinitialized or overwritten', async () => {
  for (const records of [
    { [cellPath]: { submissionStatus: 'COMPLETE' } },
    { [memberPath('2')]: { ...complete, previousCellId: '99' } },
  ]) {
    const f = fixture({ records })
    await assert.rejects(
      f.lifecycle.initializeEvaluation(initializeInput),
      /최종제출|다른 셀/
    )
    assert.equal(f.commits.length, 0)
  }
})
test('stale season and closed period reject initialization', async () => {
  for (const patch of [
    { seasonName: '2028FIRST' },
    { isActive: false },
    { entryPeriod: { from: { toMillis: () => 0 }, to: { toMillis: () => 1 } } },
  ]) {
    const f = fixture()
    f.data.set(settingPath, { ...f.data.get(settingPath), ...patch })
    await assert.rejects(
      f.lifecycle.initializeEvaluation(initializeInput),
      /기간 또는 시즌/
    )
    assert.equal(f.commits.length, 0)
  }
})
test('save persists both flags and all existing inputs without replacing initialization metadata', async () => {
  const f = fixture()
  await f.lifecycle.initializeEvaluation(initializeInput)
  await f.evaluation.createIndividaulEvaluation({
    ...complete,
    seasonName: season,
    previousCellName: '우리셀',
    userName: '첫째',
    isKeep: true,
    isNew: false,
  })
  assert.equal(f.data.get(memberPath('1')).evaluationStatus, 'SAVED')
  assert.equal(f.data.get(memberPath('1')).isNew, false)
  assert.equal(f.data.get(memberPath('1')).description, '기존 소개')
  assert.equal(f.data.get(cellPath).initializedAt, 'timestamp')
  assert.equal(f.data.get(memberPath('1')).seasonName, undefined)
})
test('finalization refuses empty roster, placeholder and missing member evaluations', async () => {
  const f = fixture()
  await f.lifecycle.initializeEvaluation(initializeInput)
  for (const ids of [[], ['1'], ['99']])
    await assert.rejects(
      f.lifecycle.finalizeEvaluation({
        seasonName: season,
        cellId: '14',
        memberIds: ids,
      }),
      /명단|모든 셀원/
    )
  assert.equal(f.data.get(cellPath).submissionStatus, 'INPROGRESS')
})
test('three keep members can save and finalize; completed evaluation cannot be modified', async () => {
  const f = fixture()
  await f.lifecycle.initializeEvaluation(initializeInput)
  for (const member of initializeInput.members)
    await f.evaluation.createIndividaulEvaluation({
      ...complete,
      seasonName: season,
      userId: member.id,
      userName: member.name,
      previousCellName: '우리셀',
      isKeep: true,
    })
  await f.lifecycle.finalizeEvaluation({
    seasonName: season,
    cellId: '14',
    memberIds: ['1', '2', '3'],
  })
  assert.equal(f.data.get(cellPath).submissionStatus, 'COMPLETE')
  await assert.rejects(
    f.evaluation.createIndividaulEvaluation({
      ...complete,
      seasonName: season,
    }),
    /최종제출/
  )
})

// Exercise real screen event handlers with isolated form/router/query adapters.
function screenFixture() {
  const sessions = new Map(),
    forms = new Map(),
    routes = [],
    saves = [],
    grades = []
  let context = '',
    cursor = 0
  const query = { seasonName: season, id: '1' }
  const members = ['1', '2', '3'].map((id) => ({
    id,
    name: `회원${id}`,
    roles: [],
  }))
  const react = {
    createElement: (type, props, ...children) => ({
      type,
      props: { ...props, children },
    }),
    useRef: (value) => {
      const key = `${context}:${cursor++}`
      if (!sessions.has(key)) sessions.set(key, { current: value })
      return sessions.get(key)
    },
    useState: (initial) => [initial, () => {}],
    useEffect() {},
  }
  const formHook = ({ defaultValues }) => {
    if (!forms.has(context))
      forms.set(context, { values: { ...defaultValues }, dirty: false })
    const form = forms.get(context)
    return {
      handleSubmit: (action) => () => action(form.values),
      control: {},
      register() {},
      watch: (field) => form.values[field],
      getValues: () => ({ ...form.values }),
      setValue: (field, value) => {
        form.values[field] = value
        form.dirty = true
      },
      reset: (values) => {
        form.values = { ...values }
        form.dirty = false
      },
      formState: { errors: {}, isDirty: form.dirty },
    }
  }
  const dependencies = {
    react,
    '@/client/graphqlRequestClient': {},
    '@/firebase/evaluation/evaluation': {
      createIndividaulEvaluation() {},
      getIndividaulEvaluationSubmission() {},
      getCellSubmissionStatus() {},
    },
    '@/graphql/generated': {
      RoleType: { CellLeader: 'CELL_LEADER' },
      useFindMyCellMemberQuery: () => ({
        data: {
          user: {
            ...members.find((m) => m.id === query.id),
            cell: { id: '14' },
          },
        },
      }),
      useUpdateUserMutation: () => ({
        mutateAsync: async (input) => grades.push(input),
      }),
    },
    '@/types/evalutation': types,
    '@/utils/utils': {
      textForFirebase: (s) => s,
      textViewForFirebaseText: (s) => s,
    },
    '@/utils/evaluation': helpers,
    '@/hooks/useFindCellMembers': {
      useFindCellMembers: () => ({ data: { myCellMembers: members } }),
    },
    '@/hooks/useAuth': {
      useAuth: () => ({ userInfo: { cell: { id: '14', name: '우리셀' } } }),
    },
    '@heroicons/react/20/solid': {
      ChevronLeftIcon: 'left',
      ChevronRightIcon: 'right',
    },
    '@tanstack/react-query': {
      useQueryClient: () => ({ invalidateQueries: async () => {} }),
      useQuery: ({ queryKey }) => ({
        data:
          queryKey[0] === 'getCellSubmissionStatus'
            ? { initializedAt: 'timestamp', submissionStatus: 'INPROGRESS' }
            : { ...complete, userId: query.id, isNew: query.id === '2' },
      }),
      useMutation: () => ({ mutateAsync: async (input) => saves.push(input) }),
    },
    'next/router': {
      useRouter: () => ({
        query,
        push: (route) => {
          routes.push(route)
          if (route !== '/cell') query.id = route.split('/').pop()
        },
      }),
    },
    'react-hook-form': { useForm: formHook },
    'react-hot-toast': { success() {}, error() {} },
    recoil: { useSetRecoilState: () => () => {} },
    '@/stores/stateSetting': {},
  }
  for (const name of [
    'Atoms/Container/Container',
    'Blocks/EvaluationForm/DescriptionTextArea',
    'Blocks/EvaluationForm/MeetingRadioGroup',
    'Blocks/EvaluationForm/WorshipRadioGroup',
    'Organisms/Cell/CellEvaluationForm/EvaluationBadges',
  ])
    dependencies['@/components/' + name] = name
  const Screen = load(
    'src/components/Templates/Cell/CellEvaluationDetailScreen/index.tsx',
    dependencies
  ).default
  const render = () => {
    context = 'screen'
    cursor = 0
    const editor = Screen()
    context = editor.props.key
    cursor = 0
    return editor.type(editor.props)
  }
  return { render, forms, routes, saves, grades, query }
}
function findNode(node, predicate) {
  if (!node || typeof node !== 'object') return null
  if (predicate(node)) return node
  for (const child of [node.props?.children ?? []].flat(Infinity)) {
    const found = findNode(child, predicate)
    if (found) return found
  }
  return null
}
test('previous/next retain per-member drafts and independent flags, with disabled boundary buttons', () => {
  const f = screenFixture()
  let tree = f.render()
  assert.equal(
    findNode(tree, (n) => n.props?.['aria-label'] === '이전 셀원').props
      .disabled,
    true
  )
  findNode(
    tree,
    (n) => n.props?.role === 'switch' && n.props['aria-label'] === '킵셀원'
  ).props.onClick()
  const first = f.forms.get(`${season}:14:1`)
  first.values.description = '첫째 미저장 소개'
  first.dirty = true
  tree = f.render()
  findNode(tree, (n) => n.props?.['aria-label'] === '다음 셀원').props.onClick()
  tree = f.render()
  assert.equal(
    findNode(
      tree,
      (n) => n.props?.role === 'switch' && n.props['aria-label'] === '새가족'
    ).props['aria-checked'],
    true
  )
  const second = f.forms.get(`${season}:14:2`)
  second.values.description = '둘째 소개'
  second.dirty = true
  tree = f.render()
  findNode(tree, (n) => n.props?.['aria-label'] === '이전 셀원').props.onClick()
  // React Hook Form is remounted on keyed member changes.
  f.forms.delete(`${season}:14:1`)
  tree = f.render()
  assert.equal(
    f.forms.get(`${season}:14:1`).values.description,
    '첫째 미저장 소개'
  )
  assert.equal(
    findNode(
      tree,
      (n) => n.props?.role === 'switch' && n.props['aria-label'] === '킵셀원'
    ).props['aria-checked'],
    true
  )
  assert.equal(f.saves.length, 0, 'navigation never marks an evaluation saved')
  f.query.id = '3'
  tree = f.render()
  assert.equal(
    findNode(tree, (n) => n.props?.['aria-label'] === '다음 셀원').props
      .disabled,
    true
  )
})
test('detail keeps all three original input components and saves flags alongside their values', async () => {
  const f = screenFixture()
  const tree = f.render()
  for (const name of [
    'WorshipRadioGroup',
    'MeetingRadioGroup',
    'DescriptionTextArea',
  ])
    assert.ok(findNode(tree, (n) => n.type === `Blocks/EvaluationForm/${name}`))
  findNode(
    tree,
    (n) => n.props?.role === 'switch' && n.props['aria-label'] === '새가족'
  ).props.onClick()
  await findNode(tree, (n) => n.type === 'form').props.onSubmit()
  assert.equal(f.saves.length, 1)
  assert.equal(f.saves[0].isNew, true)
  assert.equal(f.saves[0].worship, complete.worship)
  assert.equal(f.saves[0].meeting, complete.meeting)
  assert.equal(f.saves[0].description, complete.description)
  assert.equal(f.grades[0].input.grade, 'A')
  assert.equal(
    f.routes.length,
    0,
    'saving stays in editor to retain other member drafts'
  )
})

function listFixture({
  cellId = '14',
  initialized = false,
  records = {},
  empty = false,
  error = false,
} = {}) {
  const calls = []
  const members = empty
    ? []
    : ['1', '2', '3'].map((id) => ({ id, name: `회원${id}`, roles: [] }))
  const react = {
    createElement: (type, props, ...children) => ({
      type,
      props: { ...props, children },
    }),
    useState: (value) => [value, () => {}],
  }
  const List = load(
    'src/components/Organisms/Cell/CellEvaluationForm/CellEvaluationFormList.tsx',
    {
      react,
      '@/graphql/generated': { RoleType: { CellLeader: 'CELL_LEADER' } },
      '@/hooks/useFindCellMembers': {
        useFindCellMembers: () => ({ data: { myCellMembers: members } }),
      },
      '@/hooks/useAuth': {
        useAuth: () => ({ userInfo: { cell: { id: cellId, name: '우리셀' } } }),
      },
      '@tanstack/react-query': {
        useQueryClient: () => ({ invalidateQueries() {} }),
        useQuery: ({ queryKey }) => ({
          isError: error,
          data:
            queryKey[0] === 'getCellSubmissionStatus'
              ? {
                  initializedAt: initialized ? 'timestamp' : undefined,
                  submissionStatus: 'INPROGRESS',
                }
              : records,
        }),
        useMutation: () => ({ mutate: (values) => calls.push(values) }),
      },
      '@/firebase/evaluation/evaluation': {},
      '@/firebase/evaluation/lifecycle': {},
      '@/types/evalutation': types,
      '@/utils/evaluation': helpers,
      './CellEvaluationFormListItem': 'MemberRow',
      './CellEvaluationFormSubmissionModal': 'Confirmation',
      'react-hot-toast': {},
      dayjs: require('dayjs'),
    }
  ).default
  return { tree: List({ seasonName: season }), calls }
}
function textContent(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textContent).join('')
  return node?.props?.children ? textContent(node.props.children) : ''
}
test('initial screen shows readable season and only initializes on explicit button click', () => {
  const f = listFixture()
  assert.ok(textContent(f.tree).includes('2027 상반기'))
  assert.equal(f.calls.length, 0)
  const button = findNode(
    f.tree,
    (n) => n.type === 'button' && textContent(n) === '셀평가서 작성하기'
  )
  button.props.onClick()
  assert.equal(f.calls[0].seasonName, season)
  assert.equal(f.calls[0].members.length, 3)
})
test('list shows exact keep/new counts and prevents finalizing placeholders or an empty roster', () => {
  const f = listFixture({
    initialized: true,
    records: Object.fromEntries(
      ['1', '2', '3'].map((id) => [
        id,
        {
          ...complete,
          isKeep: true,
          isNew: false,
          evaluationStatus: 'NOT_SUBMITTED',
        },
      ])
    ),
  })
  assert.ok(textContent(f.tree).includes('킵셀원 3명'))
  assert.ok(textContent(f.tree).includes('새가족 0명'))
  assert.equal(
    findNode(
      f.tree,
      (n) => n.type === 'button' && textContent(n) === '최종제출'
    ).props.disabled,
    true
  )
  const empty = listFixture({ initialized: true, empty: true })
  assert.equal(
    findNode(empty.tree, (n) => n.type === 'button').props.disabled,
    true
  )
  const failed = listFixture({ error: true })
  assert.ok(findNode(failed.tree, (n) => n.props?.role === 'alert'))
  assert.equal(failed.calls.length, 0)
})

test('special cells cannot create evaluation member documents or show a start button', async () => {
  for (const cellId of ['39', '60', '47', '44']) {
    const f = fixture({ queryFailure: 'must not reach API' })
    const before = JSON.stringify(Array.from(f.data))
    await assert.rejects(
      f.lifecycle.initializeEvaluation({ ...initializeInput, cellId }),
      /작성 대상이 아닙니다/
    )
    assert.equal(JSON.stringify(Array.from(f.data)), before)
    assert.equal(f.commits.length, 0)
    for (const initialized of [false, true]) {
      const ui = listFixture({ cellId, initialized })
      assert.ok(textContent(ui.tree).includes('작성 대상이 아닙니다'))
      assert.equal(
        findNode(ui.tree, (n) => n.type === 'button'),
        null
      )
      assert.equal(ui.calls.length, 0)
    }
  }
  assert.equal(helpers.isExcludedEvaluationCell(47), true)
  assert.equal(helpers.isExcludedEvaluationCell('14'), false)
})
