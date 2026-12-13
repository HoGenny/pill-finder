import Svg, { Circle, Path, Rect } from 'react-native-svg';

// 홈 화면 시안에 쓰인 선 아이콘. 모두 24×24 격자 기준이다.
export type IconName =
  'home' | 'cabinet' | 'camera' | 'pin' | 'bell' | 'person' | 'receipt' | 'shield' | 'chevron' | 'check' | 'clock';

type Props = {
  name: IconName;
  size?: number;
  color: string;
  strokeWidth?: number;
};

export function Icon({ name, size = 22, color, strokeWidth = 1.8 }: Props) {
  const stroke = {
    stroke: color,
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      {name === 'home' && <Path {...stroke} d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z" />}
      {name === 'cabinet' && (
        <>
          <Rect {...stroke} x={3} y={8.5} width={18} height={7} rx={3.5} transform="rotate(-45 12 12)" />
          <Path {...stroke} d="M9.5 9.5l5 5" />
        </>
      )}
      {name === 'camera' && (
        <>
          <Path {...stroke} d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
          <Circle {...stroke} cx={12} cy={13.5} r={3.5} />
        </>
      )}
      {name === 'pin' && (
        <>
          <Path {...stroke} d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z" />
          <Circle {...stroke} cx={12} cy={10} r={2.5} />
        </>
      )}
      {name === 'bell' && (
        <>
          <Path {...stroke} d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z" />
          <Path {...stroke} d="M10 20a2 2 0 0 0 4 0" />
        </>
      )}
      {name === 'person' && (
        <>
          <Circle {...stroke} cx={12} cy={8} r={4} />
          <Path {...stroke} d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" />
        </>
      )}
      {name === 'receipt' && (
        <>
          <Path {...stroke} d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
          <Path {...stroke} d="M9 8h6M9 12h6" />
        </>
      )}
      {name === 'shield' && (
        <>
          <Path {...stroke} d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />
          <Path {...stroke} d="M9 12l2 2 4-4" />
        </>
      )}
      {name === 'chevron' && <Path {...stroke} d="M9 5l7 7-7 7" />}
      {name === 'check' && <Path {...stroke} d="M5 12.5l4.5 4.5L19 7.5" />}
      {name === 'clock' && (
        <>
          <Circle {...stroke} cx={12} cy={12} r={8.5} />
          <Path {...stroke} d="M12 7.5V12l3 2" />
        </>
      )}
    </Svg>
  );
}
