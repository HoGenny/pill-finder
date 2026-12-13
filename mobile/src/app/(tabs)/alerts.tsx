import { ComingSoon } from '@/components/coming-soon';
import { TabScreen } from '@/components/tab-screen';

export default function AlertsScreen() {
  return (
    <TabScreen title="알림">
      <ComingSoon
        icon="bell"
        title="복약 시간과 안전 소식"
        items={['아침·점심·저녁 복용 시간을 알려 드려요', '내 약통의 약이 회수·판매중지되면 바로 알려 드려요']}
      />
    </TabScreen>
  );
}
