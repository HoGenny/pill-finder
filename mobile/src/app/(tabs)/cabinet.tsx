import { ComingSoon } from '@/components/coming-soon';
import { TabScreen } from '@/components/tab-screen';

export default function CabinetScreen() {
  return (
    <TabScreen title="내 약통">
      <ComingSoon
        icon="cabinet"
        title="먹고 있는 약을 한곳에"
        items={[
          '약봉투·처방전을 찍으면 약이 자동으로 등록돼요',
          '함께 먹는 약끼리 병용금기·중복 성분을 확인해요',
          '회수·판매중지된 약이 있으면 알려 드려요',
        ]}
      />
    </TabScreen>
  );
}
