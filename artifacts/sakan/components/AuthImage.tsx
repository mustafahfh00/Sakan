import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Platform, type StyleProp, type ImageStyle } from 'react-native';
import { resolveApiUrl } from '@workspace/api-client-react';
import { useAuth } from '@/contexts/AuthContext';

/**
 * Shows a PRIVATE image (an ID photo or a maintenance photo). These are not public: the server wants the login token,
 * so a plain <Image> cannot load them. On the phone we send the token as a header; in the browser we download the
 * image with the token and show it from memory.
 */
export function AuthImage({ url, style, testID }: { url: string; style?: StyleProp<ImageStyle>; testID?: string }) {
  const { token } = useAuth();
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web' || !token) return;
    let revoked = false;
    let created: string | null = null;
    fetch(resolveApiUrl(url), { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('not allowed'))))
      .then((blob) => {
        if (revoked) return;
        created = URL.createObjectURL(blob);
        setBlobUrl(created);
      })
      .catch(() => setBlobUrl(null));
    return () => {
      revoked = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [url, token]);

  if (Platform.OS === 'web') return blobUrl ? <Image testID={testID} source={{ uri: blobUrl }} style={style} contentFit="cover" /> : null;
  return <Image testID={testID} source={{ uri: resolveApiUrl(url), headers: { Authorization: `Bearer ${token ?? ''}` } }} style={style} contentFit="cover" />;
}
