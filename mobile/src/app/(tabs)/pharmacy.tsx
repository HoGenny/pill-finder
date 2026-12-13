import { ComingSoon } from '@/components/coming-soon';
import { TabScreen } from '@/components/tab-screen';

export default function PharmacyScreen() {
  return (
    <TabScreen title="약국">
      <ComingSoon
        icon="pin"
        title="지금 문 연 가장 가까운 약국"
        items={['내 위치에서 가까운 순으로 보여 드려요', '지금 영업 중인지, 몇 시까지 여는지 알려 드려요']}
      />
    </TabScreen>
  );
}
