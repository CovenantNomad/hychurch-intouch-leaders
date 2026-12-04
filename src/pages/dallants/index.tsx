import PageHeader from '@/components/Blocks/Headers/PageHeader'
import React from 'react'
import Head from 'next/head'
//components
import Layout from '@components/Atoms/Layout/Layout'
import CellDallantScreen from '@/components/Templates/Dallant/CellDallantScreen'
import GridMenu from '@/components/Atoms/GridMenu/GridMenu'
import CellDayScreen from '@/components/Templates/Dallant/CellDayScreen/CellDayScreen'
import { useRecoilState, useRecoilValue } from 'recoil'
import { stateSetting } from '@/stores/stateSetting'
import { dallantMenu } from '@/constants/menu'
import Spacer from '@/components/Atoms/Spacer'
import { stateUserInfo } from '@/stores/stateUserInfo'

const categories = [
  {
    id: 0,
    name: '달란트통장',
    component: <CellDallantScreen />,
  },
  {
    id: 1,
    name: '셀모임의 날',
    component: <CellDayScreen />,
  },
]

const DallantPage = () => {
  const userInfo = useRecoilValue(stateUserInfo)
  const [setting, setSetting] = useRecoilState(stateSetting)

  return (
    <Layout>
      <Head>
        <title>달란트관리 | INTOUCH CHURCH</title>
      </Head>

      <PageHeader title="달란트통장" cellName={userInfo?.cell?.name} />
      <Spacer size={'h-6'} />
      <div className="relative pl-4">
        <GridMenu
          menuList={dallantMenu}
          onSelectHandler={(id: number) =>
            setSetting({ ...setting, dallantSelectedCategoryId: id })
          }
        />
      </div>
      <Spacer />
      <>{categories[setting.dallantSelectedCategoryId].component}</>
    </Layout>
  )
}

export default DallantPage
