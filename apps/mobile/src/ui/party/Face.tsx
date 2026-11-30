import { View } from 'react-native';

import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';

const SIDE = 28;
const SMALL_SIDE = 20;
/** How far each disc of a group lies over the one before it. */
const OVERLAP = 6;

export interface FaceProps {
  /** The name of the member; the disc shows its first letter and says nothing itself. */
  readonly name: string;
  /** The person holding the phone: the disc takes the accent. */
  readonly me?: boolean;
  readonly small?: boolean;
}

/** A member of a Party as a disc with the first letter of the name (parts/party.js, `face`). */
export function Face({ name, me = false, small = false }: FaceProps) {
  const theme = useTheme();
  const side = small ? SMALL_SIDE : SIDE;
  return (
    <View
      aria-hidden
      style={{
        width: side,
        height: side,
        borderRadius: theme.radius.full,
        backgroundColor: me ? theme.color.accent : theme.color.ink,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Txt
        type={small ? 'micro' : 'labelStrong'}
        tone={me ? 'onAccent' : 'surface'}
        style={small ? { fontFamily: theme.text('labelStrong').fontFamily } : null}
      >
        {name.slice(0, 1)}
      </Txt>
    </View>
  );
}

/** The members of a Party as overlapping discs; `label` is what a screen reader says of them. */
export function Faces({
  names,
  label,
}: {
  readonly names: readonly string[];
  readonly label: string;
}) {
  const theme = useTheme();
  return (
    <View role="img" aria-label={label} style={{ flexDirection: 'row', alignSelf: 'flex-start' }}>
      {names.map((name, index) => (
        <View
          key={`${name}${index}`}
          style={{
            marginRight: -OVERLAP,
            borderRadius: theme.radius.full,
            boxShadow: `0 0 0 2px ${theme.color.surface}`,
          }}
        >
          <Face name={name} />
        </View>
      ))}
    </View>
  );
}
