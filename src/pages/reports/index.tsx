import PageHeader from '@/components/Blocks/Headers/PageHeader'
//components
import Spacer from '@/components/Atoms/Spacer'
import { stateUserInfo } from '@/stores/stateUserInfo'
import Layout from '@components/Atoms/Layout/Layout'
import Head from 'next/head'
import { useRouter } from 'next/router'
import { useRecoilValue } from 'recoil'

interface ReportsProps {}

const Reports = ({}: ReportsProps) => {
  const router = useRouter()
  const userInfo = useRecoilValue(stateUserInfo)

  return (
    <Layout>
      <Head>
        <title>셀보고서 | INTOUCH CHURCH</title>
      </Head>

      <PageHeader title="셀보고서" cellName={userInfo?.cell?.name} />
      <Spacer size={'h-6'} />
    </Layout>
  )
}

export default Reports
