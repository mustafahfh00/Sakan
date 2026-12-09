import { Platform } from 'react-native';
import { resolveApiUrl } from '@workspace/api-client-react';

/**
 * Downloads a protected file (the rental record PDF, a calendar .ics). The server wants the login token, so a plain
 * link would not work: we fetch the file with the token and let the browser save it.
 * Returns false when the platform cannot save files (the phone apps do not have a file-saving library yet).
 */
export async function downloadProtectedFile(path: string, token: string, filename: string): Promise<boolean> {
  if (Platform.OS !== 'web') return false;
  const response = await fetch(resolveApiUrl(path), { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error('Download failed');
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
