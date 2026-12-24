import { useCallback } from 'react';
import { useAuth } from '@libraryofages/auth';
import { useDownloadsOptional } from '@libraryofages/downloads';
import { downloadId, parseDocumentAnswer, type DocumentAnswer } from './content';
import { useShell } from './context';

/** Whose download it is: a text one account may read must not open for the next person on the phone. */
const takenByKey = (id: string) => `download-by:${id}`;
const GUEST = 'guest';

/** The text downloads of the work page and what the reader opens from them without a connection. */
export function useDownloadedText() {
  const { kv } = useShell();
  const auth = useAuth();
  const downloads = useDownloadsOptional();
  const reader = auth.user ? String(auth.user.id) : GUEST;
  const settled = !!downloads?.ready && auth.status !== 'restoring';
  const readText = downloads?.readText;
  const downloadText = downloads?.downloadText;
  const retry = downloads?.retry;

  /** Starts the download, or a failed one again: whoever asks is the one it is for. */
  const download = useCallback(async (workId: string, editionId: string, failedKey?: string) => {
    const id = downloadId(workId, editionId);
    await kv.set(takenByKey(id), reader);
    await (failedKey ? retry?.(failedKey) : downloadText?.(id));
  }, [kv, reader, downloadText, retry]);

  /** The document as the server gave it when it was downloaded; null when there is none for this reader. */
  const open = useCallback(async (workId: string, editionId: string): Promise<DocumentAnswer | null> => {
    const id = downloadId(workId, editionId);
    const takenBy = await kv.get(takenByKey(id));
    // Downloads from before this was noted: some account's, so not a guest's.
    if (takenBy === null ? reader === GUEST : takenBy !== GUEST && takenBy !== reader) return null;
    const text = await readText?.(id);
    return text ? parseDocumentAnswer(JSON.parse(text), id, { state: 'free' }) : null;
  }, [kv, reader, readText]);

  return { settled, download, open };
}
