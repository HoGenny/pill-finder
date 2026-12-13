import { Tabs } from 'expo-router/tabs';

import { TabBar } from '@/components/tab-bar';

export default function TabsLayout() {
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: '홈' }} />
      <Tabs.Screen name="cabinet" options={{ title: '내 약통' }} />
      <Tabs.Screen name="pharmacy" options={{ title: '약국' }} />
      <Tabs.Screen name="alerts" options={{ title: '알림' }} />
    </Tabs>
  );
}
