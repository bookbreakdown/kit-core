import { useCallback, useEffect, useRef, useState } from 'react';
import { nextQueueItem, playableQueueItem, stubPlaylist, type Playlist, type QueueItem } from '@libraryofages/kit-core';
import { usePlayer } from './PlayerProvider';

export interface ListeningQueueOptions {
  /** The queue, built by a kit-core rule (`buildQueue('summary-then-book', works)`). */
  items: QueueItem[];
  /** The recording of a ready item, from the host (its first chapter's playlist). Null: the item is passed over. */
  playlistFor(item: QueueItem): Promise<Playlist | null>;
}

export interface ListeningQueue {
  /** The item playing, or null before start. */
  current: QueueItem | null;
  /** The queue played to its end. */
  ended: boolean;
  /** Play from `key`, or from the first item that can sound. Returns the item started (the host may open its reader). */
  start(key?: string | null): Promise<QueueItem | null>;
}

/**
 * A listening queue on the shared player (kit feature, any app; G3c). Each item plays its recording, or its coming-soon stub;
 * at the recording's genuine end the next item starts, across works. A preview's cut, the commercial or a pause never
 * advance it: only the player's `onEnded`, which fires for a real end alone.
 */
export function useListeningQueue({ items, playlistFor }: ListeningQueueOptions): ListeningQueue {
  const player = usePlayer();
  const [current, setCurrent] = useState<QueueItem | null>(null);
  const [ended, setEnded] = useState(false);
  const playingId = useRef<string | null>(null);
  const opts = useRef({ items, playlistFor, player }); opts.current = { items, playlistFor, player };

  const playFrom = useCallback(async (item: QueueItem | null): Promise<QueueItem | null> => {
    for (let at = item; at; at = nextQueueItem(opts.current.items, at.key)) {
      const list = at.status === 'coming_soon' ? stubPlaylist(at) : await opts.current.playlistFor(at);
      if (!list) continue;
      playingId.current = list.id;
      setCurrent(at);
      setEnded(false);
      await opts.current.player.load(list, { trackIndex: 0, positionSeconds: 0 });
      opts.current.player.play();
      return at;
    }
    playingId.current = null;
    setEnded(true);
    return null;
  }, []);

  const start = useCallback(async (key: string | null = null) => {
    const list = opts.current.items;
    const asked = key === null ? null : list.find((i) => i.key === key) ?? null;
    return playFrom(asked && playableQueueItem(asked) ? asked : nextQueueItem(list, asked ? asked.key : null));
  }, [playFrom]);

  const currentRef = useRef(current); currentRef.current = current;
  useEffect(() => player.onEnded((id) => {
    const at = currentRef.current;
    if (!at || id !== playingId.current) return;
    void playFrom(nextQueueItem(opts.current.items, at.key));
  }), [player.onEnded, playFrom]);

  return { current, ended, start };
}
