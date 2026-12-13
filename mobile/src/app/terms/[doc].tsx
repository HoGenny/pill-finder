import { Stack, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { TERMS_VERSION } from '@/lib/auth';

/**
 * 이용약관·개인정보 처리방침·건강정보 동의 문서.
 * 초안이다. 출시 전에 [ ]로 표시한 곳(운영자·연락처)을 채우고 내용을 다시 확인한다.
 * 문서를 고치면 lib/auth.ts의 TERMS_VERSION도 올린다.
 */
const CONTACT = '[문의 이메일]';
const OPERATOR = '[운영자 이름]';

type Section = { title: string; body: string };
// undated: 동의 문서가 아니라 시행일을 보여 주지 않는다.
const DOCS: Record<string, { title: string; sections: Section[]; undated?: boolean }> = {
  terms: {
    title: '이용약관',
    sections: [
      {
        title: '1. 목적',
        body: `이 약관은 ${OPERATOR}(이하 "운영자")가 제공하는 알록 앱(이하 "서비스")을 이용하는 데 필요한 사항을 정합니다.`,
      },
      {
        title: '2. 서비스 내용',
        body: '서비스는 알약 사진·모양·각인으로 약을 찾고, 약 정보와 병용금기를 확인하고, 내 약통·복약 알림·가까운 약국·회수·판매중지 알림 기능을 제공합니다. 약 정보는 식품의약품안전처 등 공공데이터를 바탕으로 합니다.',
      },
      {
        title: '3. 의료 정보가 아님',
        body: '서비스가 보여 주는 결과와 정보는 참고용이며 의사·약사의 진단이나 처방, 복약 지도를 대신하지 않습니다. 약을 먹기 전에는 반드시 의사나 약사에게 확인하세요. 식별 결과나 공공데이터에는 오류가 있을 수 있습니다.',
      },
      {
        title: '4. 계정',
        body: '로그인하지 않아도 서비스를 쓸 수 있습니다. 애플 또는 카카오 계정으로 로그인하면 내 약통과 복약 알림 설정을 계정에 백업할 수 있습니다. 계정은 앱의 설정 > 계정 삭제에서 언제든 지울 수 있고, 지우면 백업한 정보도 함께 지워집니다. 카카오에서 이 서비스와의 연결을 끊거나 카카오계정을 탈퇴한 경우에도 같은 방식으로 지웁니다.',
      },
      {
        title: '5. 이용자의 의무',
        body: '이용자는 다른 사람의 계정을 쓰거나 서비스를 방해하거나, 서비스를 법령에 어긋나는 목적으로 써서는 안 됩니다.',
      },
      {
        title: '6. 서비스 변경과 중단',
        body: '운영자는 서비스 내용을 바꾸거나, 점검·장애·공공데이터 제공 중단 등의 사유로 서비스를 잠시 또는 완전히 중단할 수 있습니다. 중요한 변경은 앱 안에서 미리 알립니다.',
      },
      {
        title: '7. 책임의 제한',
        body: '운영자는 고의 또는 중대한 과실이 없는 한, 이용자가 서비스의 정보를 믿고 한 판단이나 행동으로 생긴 손해에 책임을 지지 않습니다.',
      },
      { title: '8. 문의', body: `서비스에 관한 문의는 ${CONTACT}로 보내 주세요.` },
    ],
  },
  privacy: {
    title: '개인정보 처리방침',
    sections: [
      {
        title: '1. 처리하는 개인정보',
        body: '로그인한 경우에만 다음을 처리합니다.\n· 계정 정보: 애플·카카오의 회원 식별자, 이메일(제공한 경우), 닉네임\n· 백업 정보(건강 정보 동의 시): 내 약통에 등록한 약과 복용법, 복약 알림 시간, 먹었다고 표시한 기록\n· 동의 기록: 약관·개인정보·건강 정보 동의 시각',
      },
      {
        title: '2. 기기에서만 쓰는 정보',
        body: '알약 사진, 약봉투 사진, 현재 위치는 기기 안에서만 쓰고 운영자에게 보내거나 저장하지 않습니다. 로그인하지 않으면 내 약통과 복약 알림도 기기에만 저장됩니다.',
      },
      {
        title: '3. 이용 목적',
        body: '회원 확인, 내 약통과 복약 알림의 백업·복원, 서비스 문의 응대에 씁니다.',
      },
      {
        title: '4. 보관 기간과 파기',
        body: '계정을 지우면 계정 정보와 백업 정보를 지체 없이 지웁니다. 카카오에서 이 서비스와의 연결을 끊거나 카카오계정을 탈퇴해 카카오가 그 사실을 알려 온 경우에도 같습니다. 법령에서 보관하도록 정한 정보가 있으면 그 기간 동안만 따로 보관합니다.',
      },
      {
        title: '5. 처리 위탁',
        body: '회원 인증과 데이터 저장을 Supabase Inc.(미국)에 맡깁니다. 데이터는 Supabase의 [서울(ap-northeast-2)] 지역 서버에 저장합니다. 로그인할 때 애플(Apple Inc.) 또는 카카오(주식회사 카카오)의 인증을 이용합니다.',
      },
      {
        title: '6. 이용자의 권리',
        body: '이용자는 언제든 자신의 정보를 확인·수정하거나 삭제를 요청할 수 있습니다. 닉네임은 설정에서 바꿀 수 있고, 계정 삭제는 설정 > 계정 삭제에서 할 수 있습니다.',
      },
      {
        title: '7. 개인정보 보호책임자',
        body: `${OPERATOR} · ${CONTACT}`,
      },
    ],
  },
  health: {
    title: '건강 정보(민감정보) 수집·이용 동의',
    sections: [
      {
        title: '수집 항목',
        body: '내 약통에 등록한 약 이름과 복용법(1회 양, 하루 횟수, 기간), 복약 알림 시간, 먹었다고 표시한 기록',
      },
      { title: '이용 목적', body: '계정에 백업해 다른 기기에서 복원하고, 여러 기기에서 같은 내용을 쓰기 위해' },
      { title: '보관 기간', body: '계정을 지우거나 동의를 철회할 때까지' },
      {
        title: '동의를 거부할 권리',
        body: '동의하지 않을 수 있습니다. 동의하지 않으면 계정에 가입할 수 없지만, 로그인 없이 기기에만 저장해 모든 기능을 그대로 쓸 수 있습니다.',
      },
    ],
  },
  sources: {
    title: '데이터 출처',
    undated: true,
    sections: [
      {
        title: '약 정보',
        body: '식품의약품안전처 의약품 낱알식별 정보, 의약품 제품 허가정보 (공공데이터포털)',
      },
      { title: '병용금기·중복 성분', body: '식품의약품안전처 DUR 성분정보 (공공데이터포털)' },
      { title: '회수·판매중지', body: '식품의약품안전처 의약품 회수·판매중지 정보 (공공데이터포털)' },
      { title: '약국과 영업시간', body: '국립중앙의료원 전국 약국 정보 (공공데이터포털)' },
      {
        title: '사진 인식 모델',
        body: '이 앱의 알약 사진 인식 모델은 과학기술정보통신부의 재원으로 한국지능정보사회진흥원의 지원을 받아 구축된 "약품식별 인공지능 개발을 위한 경구약제 이미지 데이터"를 활용하여 학습했습니다. 이 데이터는 AI 허브(aihub.or.kr)에서 내려받을 수 있습니다.',
      },
    ],
  },
};

export default function TermsScreen() {
  const theme = useTheme();
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const content = DOCS[doc] ?? DOCS.terms;
  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: content.title }} />
      {!content.undated && (
        <ThemedText themeColor="textSecondary" style={styles.version}>
          시행일 {TERMS_VERSION}
        </ThemedText>
      )}
      <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
        {content.sections.map((section) => (
          <View key={section.title} style={styles.section}>
            <ThemedText style={styles.title}>{section.title}</ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.body}>
              {section.body}
            </ThemedText>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    gap: 10,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  version: {
    paddingHorizontal: 4,
    fontSize: 13,
  },
  card: {
    padding: 16,
    borderRadius: 24,
    gap: 16,
  },
  section: {
    gap: 4,
  },
  title: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  body: {
    fontSize: 14,
    lineHeight: 21,
  },
});
