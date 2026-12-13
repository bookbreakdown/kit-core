import { useState } from 'react';
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

type Props = { uri?: string; fallbackUri?: string; /** The host's app-wide fallback (PlayerProvider `artworkFallbackUrl`), tried last. */ hostFallbackUri?: string | null; style: StyleProp<ViewStyle>; backgroundColor: string; testID?: string };

/** Hosts supply the URLs; each is tried in turn when missing or failing. A changed track resets image loading state. */
export function Artwork(props: Props) {
  return <LoadingArtwork key={`${props.uri}|${props.fallbackUri}|${props.hostFallbackUri ?? ''}`} {...props} />;
}

function LoadingArtwork({ uri, fallbackUri, hostFallbackUri, style, backgroundColor, testID }: Props) {
  const [failed, setFailed] = useState<string[]>([]);
  const selected = [uri, fallbackUri, hostFallbackUri ?? undefined].find((candidate) => candidate && !failed.includes(candidate));
  return (
    <View style={[style, { backgroundColor, overflow: 'hidden' }]} testID={testID}>
      {selected ? <Image key={selected} source={{ uri: selected }} resizeMode="contain" accessible={false} style={StyleSheet.absoluteFill} testID={testID ? `${testID}-image` : undefined} onError={() => setFailed((old) => [...old, selected])} /> : null}
    </View>
  );
}
