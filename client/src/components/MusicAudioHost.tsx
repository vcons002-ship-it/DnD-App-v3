import { useEffect, useMemo, useRef, useState } from 'react';
import { activeAmbientLayers, type MusicPlayback } from '../../../shared/music';
import {
  attachYouTubeContainer,
  getYouTubeError,
  isMusicAutoplayBlocked,
  stopAllMusicLocally,
  subscribeMusicPrefs,
  syncMusicPlayback,
  unlockMusicPlayback,
} from '../lib/musicPlayer';

/**
 * Headless audio host mounted in DmView and PlayerView.
 * Keeps the local crossfading HTML5 Audio + YouTube IFrame player in sync
 * with `snapshot.music`, and renders a one-click unlock pill if the browser
 * blocks autoplay.
 */
export function MusicAudioHost({ music }: { music?: MusicPlayback }) {
  const ytRef = useRef<HTMLDivElement | null>(null);
  const [blocked, setBlocked] = useState(isMusicAutoplayBlocked());
  const [ytErr, setYtErr] = useState(getYouTubeError());

  useEffect(() => {
    attachYouTubeContainer(ytRef.current);
    return () => {
      attachYouTubeContainer(null);
      stopAllMusicLocally();
    };
  }, []);

  useEffect(() => {
    return subscribeMusicPrefs(() => {
      setBlocked(isMusicAutoplayBlocked());
      setYtErr(getYouTubeError());
    });
  }, []);

  const ambienceKey = useMemo(() => JSON.stringify(music?.ambience ?? {}), [music?.ambience]);
  const hasActiveAmbience = activeAmbientLayers(music?.ambience).length > 0;

  useEffect(() => {
    syncMusicPlayback(music);
  }, [
    music?.source,
    music?.trackId,
    music?.trackUrl,
    music?.youtubeId,
    music?.youtubeListId,
    music?.playing,
    music?.loop,
    music?.revision,
    ambienceKey,
  ]);

  return (
    <>
      <div
        ref={ytRef}
        aria-hidden="true"
        style={{
          position: 'fixed',
          width: 1,
          height: 1,
          opacity: 0,
          pointerEvents: 'none',
          bottom: 0,
          right: 0,
          overflow: 'hidden',
        }}
      />
      {blocked && (music?.playing || hasActiveAmbience) && (
        <button
          type="button"
          className="music-unlock-pill"
          onClick={unlockMusicPlayback}
          title="Your browser paused automatic audio playback — click once to hear table audio"
        >
          🔊 Enable audio{music?.playing && music.title ? `: ${music.title}` : hasActiveAmbience ? ': Ambience' : ''}
        </button>
      )}
      {ytErr && music?.source === 'youtube' && (
        <div className="music-error-pill" role="status">
          ⚠ {ytErr}
        </div>
      )}
    </>
  );
}
