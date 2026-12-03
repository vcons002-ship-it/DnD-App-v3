import { useEffect, useMemo, useRef, useState } from 'react';
import type { StateSnapshot } from '../../../shared/types';
import {
  AMBIENT_LAYERS,
  AMBIENT_PRESETS,
  DEFAULT_MUSIC_PLAYBACK,
  LYRIA_MODELS,
  MUSIC_MOOD_PRESETS,
  activeAmbientLayers,
  buildLyriaPrompt,
  describeMapContext,
  parseYouTubeUrl,
  type AmbientLayerId,
  type AmbientMix,
  type LyriaModel,
  type MapMusicBinding,
  type MusicMapContext,
  type MusicMood,
  type MusicTrack,
} from '../../../shared/music';
import { apiFetch } from '../lib/api';
import { useStore } from '../state/socket';
import {
  getMusicVolume,
  isMusicMuted,
  setMusicMuted,
  setMusicVolume,
  subscribeMusicPrefs,
} from '../lib/musicPlayer';

type Tab = 'now' | 'ambience' | 'library' | 'compose' | 'youtube';

export function MusicModal({ snapshot, onClose }: { snapshot: StateSnapshot; onClose: () => void }) {
  const setMusic = useStore((s) => s.setMusic);
  const setMapMusicBinding = useStore((s) => s.setMapMusicBinding);
  const music = snapshot.music ?? DEFAULT_MUSIC_PLAYBACK;
  const activeMap = snapshot.maps.find((m) => m.id === snapshot.activeMapId) ?? snapshot.map ?? null;

  const [tab, setTab] = useState<Tab>('now');
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [geminiReady, setGeminiReady] = useState<boolean>(true);
  const [loadingTracks, setLoadingTracks] = useState<boolean>(false);
  const [search, setSearch] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Local device volume / mute (mirrors SoundSettings)
  const [muted, setMuted] = useState(isMusicMuted());
  const [volume, setVolume] = useState(getMusicVolume());
  useEffect(() => {
    return subscribeMusicPrefs(() => {
      setMuted(isMusicMuted());
      setVolume(getMusicVolume());
    });
  }, []);

  // Upload state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadMood, setUploadMood] = useState<MusicMood>('custom');
  const [uploading, setUploading] = useState(false);

  // AI Compose (Lyria 3) state
  const [aiTitle, setAiTitle] = useState('');
  const [aiMood, setAiMood] = useState<MusicMood>('dungeon');
  const [aiCustomDesc, setAiCustomDesc] = useState('');
  const [aiModel, setAiModel] = useState<LyriaModel>('lyria-3-pro-preview');
  const [aiAutoPlay, setAiAutoPlay] = useState(true);
  const [aiBindMap, setAiBindMap] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [promptOverride, setPromptOverride] = useState('');
  const [generating, setGenerating] = useState(false);

  // YouTube state
  const [ytUrl, setYtUrl] = useState(music.youtubeUrl ?? '');
  const [ytTitle, setYtTitle] = useState('');

  const mapContext: MusicMapContext | null = useMemo(() => {
    if (!activeMap) return null;
    return {
      mapName: activeMap.name,
      environment: activeMap.environment ?? null,
      inCombat: snapshot.round > 0,
    };
  }, [activeMap, snapshot.round]);

  const autoMapSummary = useMemo(() => describeMapContext(mapContext), [mapContext]);
  const builtPrompt = useMemo(
    () =>
      buildLyriaPrompt({
        customDescription: aiCustomDesc,
        mood: aiMood,
        model: aiModel,
        mapContext,
      }),
    [aiCustomDesc, aiMood, aiModel, mapContext],
  );

  const currentBinding: MapMusicBinding | null = useMemo(() => {
    if (!activeMap) return null;
    return (
      snapshot.mapMusicBindings?.find((b) => b.mapId === activeMap.id) ?? {
        mapId: activeMap.id,
        explorationTrackId: null,
        explorationYoutubeUrl: null,
        combatTrackId: null,
        combatYoutubeUrl: null,
      }
    );
  }, [activeMap, snapshot.mapMusicBindings]);

  const loadTracks = async () => {
    setLoadingTracks(true);
    try {
      const res = await apiFetch('/api/music/tracks');
      if (!res.ok) throw new Error('Could not load music library');
      const data = (await res.json()) as { tracks: MusicTrack[]; geminiEnabled?: boolean };
      setTracks(data.tracks ?? []);
      if (typeof data.geminiEnabled === 'boolean') setGeminiReady(data.geminiEnabled);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Could not load music library');
    } finally {
      setLoadingTracks(false);
    }
  };

  useEffect(() => {
    void loadTracks();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const filteredTracks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.mood.toLowerCase().includes(q) ||
        t.tags.some((tag) => tag.toLowerCase().includes(q)),
    );
  }, [tracks, search]);

  const handleUpload = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (uploadTitle.trim()) fd.append('title', uploadTitle.trim());
      fd.append('mood', uploadMood);
      const res = await apiFetch('/api/music/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Upload failed');
      const created = data as MusicTrack;
      setTracks((prev) => [created, ...prev]);
      setUploadTitle('');
      setStatusMsg(`Uploaded "${created.title}" to the library.`);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleGenerate = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setGenerating(true);
    try {
      const res = await apiFetch('/api/music/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: aiTitle.trim() || undefined,
          mood: aiMood,
          customDescription: aiCustomDesc.trim() || undefined,
          promptOverride: promptOverride.trim() || undefined,
          model: aiModel,
          mapContext,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'AI music generation failed');
      const created = data as MusicTrack;
      setTracks((prev) => [created, ...prev]);
      setStatusMsg(`Composed "${created.title}" and saved to the library.`);
      if (aiAutoPlay) {
        setMusic({ source: 'track', trackId: created.id, title: created.title, playing: true });
      }
      if (aiBindMap && activeMap && currentBinding) {
        setMapMusicBinding({
          ...currentBinding,
          mapId: activeMap.id,
          explorationTrackId: created.id,
          explorationYoutubeUrl: null,
        });
      }
      setAiTitle('');
      setPromptOverride('');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'AI music generation failed');
    } finally {
      setGenerating(false);
    }
  };

  const handleDeleteTrack = async (track: MusicTrack) => {
    setErrorMsg(null);
    try {
      const res = await apiFetch(`/api/music/tracks/${track.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not delete track');
      setTracks((prev) => prev.filter((t) => t.id !== track.id));
      if (music.source === 'track' && music.trackId === track.id) {
        setMusic({ source: 'none' });
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Could not delete track');
    }
  };

  const parsedYt = useMemo(() => parseYouTubeUrl(ytUrl), [ytUrl]);
  const ambientMix: AmbientMix = music.ambience ?? {};
  const activeAmbient = useMemo(() => activeAmbientLayers(ambientMix), [ambientMix]);

  const setAmbientLayer = (id: AmbientLayerId, level: number) => {
    const next: AmbientMix = { ...ambientMix };
    if (level <= 0.005) delete next[id];
    else next[id] = Math.round(Math.min(1, Math.max(0, level)) * 100) / 100;
    setMusic({ ambience: next });
  };

  const trackLabel = (id?: string | null) =>
    id ? tracks.find((t) => t.id === id)?.title ?? 'Saved track' : 'None';

  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal music-modal" role="dialog" aria-label="Ambiance Music Studio">
        <div className="modal-header">
          <h3>🎵 Ambiance &amp; Music Studio</h3>
          <button className="btn tiny" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <div className="music-tabs" role="tablist">
          <button
            type="button"
            className={`btn tiny ${tab === 'now' ? 'primary' : ''}`}
            onClick={() => setTab('now')}
          >
            🎛 Now Playing &amp; Sync
          </button>
          <button
            type="button"
            className={`btn tiny ${tab === 'ambience' ? 'primary' : ''}`}
            onClick={() => setTab('ambience')}
          >
            🌧 Ambience{activeAmbient.length ? ` (${activeAmbient.length})` : ''}
          </button>
          <button
            type="button"
            className={`btn tiny ${tab === 'library' ? 'primary' : ''}`}
            onClick={() => setTab('library')}
          >
            🎼 Library ({tracks.length})
          </button>
          <button
            type="button"
            className={`btn tiny ${tab === 'compose' ? 'primary' : ''}`}
            onClick={() => setTab('compose')}
          >
            ✨ AI Compose (Lyria 3)
          </button>
          <button
            type="button"
            className={`btn tiny ${tab === 'youtube' ? 'primary' : ''}`}
            onClick={() => setTab('youtube')}
          >
            ▶ YouTube Audio
          </button>
        </div>

        {errorMsg && <div className="music-banner music-banner-error">⚠ {errorMsg}</div>}
        {statusMsg && <div className="music-banner music-banner-ok">✓ {statusMsg}</div>}

        <div className="music-body">
          {tab === 'now' && (
            <div className="music-section">
              <div className="music-now-card">
                <div className="music-now-info">
                  <div className="music-now-label">
                    {music.source === 'none'
                      ? 'Silence'
                      : music.playing
                        ? 'Now Playing for All Players'
                        : 'Paused'}
                  </div>
                  <div className="music-now-title">
                    {music.source === 'none'
                      ? 'No track selected'
                      : `${music.source === 'youtube' ? '▶ ' : '🎵 '}${music.title || 'Untitled'}`}
                  </div>
                </div>
                <div className="music-transport">
                  <button
                    type="button"
                    className="btn tiny primary"
                    disabled={music.source === 'none'}
                    onClick={() => setMusic({ playing: !music.playing })}
                  >
                    {music.playing ? '⏸ Pause' : '▶ Play'}
                  </button>
                  <button
                    type="button"
                    className="btn tiny"
                    disabled={music.source === 'none'}
                    onClick={() => setMusic({ source: 'none' })}
                  >
                    ⏹ Stop
                  </button>
                  <label className="music-inline-check">
                    <input
                      type="checkbox"
                      checked={music.loop}
                      onChange={(e) => setMusic({ loop: e.target.checked })}
                    />
                    Loop
                  </label>
                </div>
              </div>

              <div className="music-local-vol">
                <label className="music-inline-check">
                  <input
                    type="checkbox"
                    checked={!muted}
                    onChange={(e) => setMusicMuted(!e.target.checked)}
                  />
                  My volume
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  disabled={muted}
                  value={Math.round(volume * 100)}
                  onChange={(e) => setMusicVolume(Number(e.target.value) / 100)}
                />
                <span className="muted">{Math.round(volume * 100)}%</span>
                <span className="muted" style={{ fontSize: 11 }}>
                  (this device only — each player has their own slider)
                </span>
              </div>

              <hr className="music-divider" />

              <div className="music-sync-block">
                <label className="settings-field settings-check">
                  <input
                    type="checkbox"
                    checked={music.autoSwitch}
                    onChange={(e) => setMusic({ autoSwitch: e.target.checked })}
                  />
                  Auto-switch music on map change &amp; combat start/end
                </label>

                <div className="music-binding-grid">
                  <label className="music-field">
                    <span>Session Default Combat Track</span>
                    <select
                      value={music.combatTrackId ?? ''}
                      onChange={(e) =>
                        setMusic({
                          combatTrackId: e.target.value || null,
                          ...(e.target.value ? { combatYoutubeUrl: null } : {}),
                        })
                      }
                    >
                      <option value="">None (keep exploration music)</option>
                      {tracks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} ({t.mood})
                        </option>
                      ))}
                    </select>
                  </label>

                  {activeMap && currentBinding && (
                    <>
                      <label className="music-field">
                        <span>Active Map Exploration ({activeMap.name})</span>
                        <select
                          value={currentBinding.explorationTrackId ?? ''}
                          onChange={(e) =>
                            setMapMusicBinding({
                              ...currentBinding,
                              mapId: activeMap.id,
                              explorationTrackId: e.target.value || null,
                              ...(e.target.value ? { explorationYoutubeUrl: null } : {}),
                            })
                          }
                        >
                          <option value="">
                            {currentBinding.explorationYoutubeUrl
                              ? `YouTube: ${currentBinding.explorationYoutubeUrl}`
                              : 'None'}
                          </option>
                          {tracks.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.title} ({t.mood})
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="music-field">
                        <span>Active Map Combat Override ({activeMap.name})</span>
                        <select
                          value={currentBinding.combatTrackId ?? ''}
                          onChange={(e) =>
                            setMapMusicBinding({
                              ...currentBinding,
                              mapId: activeMap.id,
                              combatTrackId: e.target.value || null,
                              ...(e.target.value ? { combatYoutubeUrl: null } : {}),
                            })
                          }
                        >
                          <option value="">
                            {currentBinding.combatYoutubeUrl
                              ? `YouTube: ${currentBinding.combatYoutubeUrl}`
                              : `Use session default (${trackLabel(music.combatTrackId)})`}
                          </option>
                          {tracks.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.title} ({t.mood})
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'ambience' && (
            <div className="music-section">
              <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                Pure non-musical environmental soundscapes synthesized live in every player&apos;s browser (0% music, zero API cost). Run solo or layer underneath any music track.
              </p>

              <div className="music-ambient-presets">
                {AMBIENT_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="btn tiny"
                    onClick={() => setMusic({ ambience: p.mix })}
                  >
                    {p.label}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn tiny danger"
                  disabled={activeAmbient.length === 0}
                  onClick={() => setMusic({ ambience: {} })}
                >
                  Clear All
                </button>
              </div>

              <div className="music-ambient-grid">
                {AMBIENT_LAYERS.map((layer) => {
                  const level = ambientMix[layer.id] ?? 0;
                  const on = level > 0.005;
                  return (
                    <div key={layer.id} className={`music-ambient-card ${on ? 'active' : ''}`}>
                      <div className="music-ambient-head">
                        <label className="music-inline-check">
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={(e) => setAmbientLayer(layer.id, e.target.checked ? 0.65 : 0)}
                          />
                          <span>
                            {layer.icon} <strong>{layer.label}</strong>
                          </span>
                        </label>
                        <span className="muted" style={{ fontSize: 11 }}>
                          {on ? `${Math.round(level * 100)}%` : 'Off'}
                        </span>
                      </div>
                      <div className="muted" style={{ fontSize: 11 }}>{layer.hint}</div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        aria-label={`${layer.label} intensity`}
                        value={Math.round(level * 100)}
                        onChange={(e) => setAmbientLayer(layer.id, Number(e.target.value) / 100)}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'library' && (
            <div className="music-section">
              <div className="music-upload-bar">
                <input
                  type="text"
                  placeholder="Optional title for upload…"
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                />
                <select
                  value={uploadMood}
                  onChange={(e) => setUploadMood(e.target.value as MusicMood)}
                  title="Mood tag"
                >
                  {MUSIC_MOOD_PRESETS.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </select>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".mp3,.ogg,.wav,.m4a,.webm,audio/*"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUpload(f);
                  }}
                />
                <button
                  type="button"
                  className="btn tiny primary"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploading ? 'Uploading…' : '⬆ Upload Audio'}
                </button>
              </div>

              <input
                type="search"
                className="music-search"
                placeholder="Filter tracks by title, mood, or tag…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />

              {loadingTracks ? (
                <p className="muted">Loading library…</p>
              ) : filteredTracks.length === 0 ? (
                <div className="music-empty">
                  No tracks in your library yet. Upload an MP3/OGG/WAV or compose one with{' '}
                  <button type="button" className="btn tiny" onClick={() => setTab('compose')}>
                    ✨ AI Compose
                  </button>
                  .
                </div>
              ) : (
                <div className="music-track-list">
                  {filteredTracks.map((t) => {
                    const isPlayingThis = music.source === 'track' && music.trackId === t.id && music.playing;
                    return (
                      <div key={t.id} className={`music-track-row ${isPlayingThis ? 'active' : ''}`}>
                        <div className="music-track-meta">
                          <strong>{t.title}</strong>
                          <div className="music-track-tags">
                            <span className="music-pill">{t.source === 'ai' ? '✨ Lyria 3' : '📁 Upload'}</span>
                            <span className="music-pill">{t.mood}</span>
                            {t.durationSec ? <span className="music-pill">{t.durationSec}s</span> : null}
                          </div>
                        </div>
                        <div className="music-track-actions">
                          <button
                            type="button"
                            className={`btn tiny ${isPlayingThis ? '' : 'primary'}`}
                            onClick={() =>
                              isPlayingThis
                                ? setMusic({ playing: false })
                                : setMusic({ source: 'track', trackId: t.id, title: t.title, playing: true })
                            }
                          >
                            {isPlayingThis ? '⏸ Pause' : '▶ Play'}
                          </button>
                          {activeMap && currentBinding && (
                            <button
                              type="button"
                              className="btn tiny"
                              title={`Bind as exploration music for ${activeMap.name}`}
                              onClick={() => {
                                setMapMusicBinding({
                                  ...currentBinding,
                                  mapId: activeMap.id,
                                  explorationTrackId: t.id,
                                  explorationYoutubeUrl: null,
                                });
                                setStatusMsg(`Bound "${t.title}" to map "${activeMap.name}".`);
                              }}
                            >
                              🗺 Map
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn tiny"
                            title="Set as session combat music"
                            onClick={() => {
                              setMusic({ combatTrackId: t.id, combatYoutubeUrl: null });
                              setStatusMsg(`Set "${t.title}" as session combat track.`);
                            }}
                          >
                            ⚔ Combat
                          </button>
                          <button
                            type="button"
                            className="btn tiny danger"
                            title="Delete track"
                            onClick={() => void handleDeleteTrack(t)}
                          >
                            🗑
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'compose' && (
            <div className="music-section">
              {!geminiReady && (
                <div className="music-banner music-banner-error">
                  Gemini API key is not configured. Add <code>GEMINI_API_KEY</code> in Settings to compose AI music with Lyria 3.
                </div>
              )}

              <div className={`music-context-pill ${builtPrompt.usedCustomDescription ? 'custom' : 'auto'}`}>
                {builtPrompt.soundscapeOnly ? (
                  <>
                    <strong>Pure soundscape detected:</strong> Musical cues stripped from the Lyria prompt.{' '}
                    <span className="muted">
                      (Lyria 3 is a music model and may still add light drones — for guaranteed 0% music, try the{' '}
                      <button type="button" className="btn tiny" onClick={() => setTab('ambience')}>
                        🌧 Ambience
                      </button>{' '}
                      tab.)
                    </span>
                  </>
                ) : builtPrompt.usedCustomDescription ? (
                  <>
                    <strong>Source:</strong> Using your custom description{' '}
                    <span className="muted">(automatic map info overridden)</span>
                  </>
                ) : (
                  <>
                    <strong>Source:</strong> Automatic map info — <em>{autoMapSummary}</em>
                  </>
                )}
              </div>

              <label className="music-field">
                <span>
                  Custom Description{' '}
                  <span className="muted">(optional — overrides automatic map info when filled)</span>
                </span>
                <textarea
                  rows={3}
                  placeholder="e.g. Haunted sunken cathedral with distant echoing bells, cold dripping water, and slow mournful cello..."
                  value={aiCustomDesc}
                  onChange={(e) => setAiCustomDesc(e.target.value)}
                />
              </label>

              <div className="music-field">
                <span>Mood &amp; Instrumentation Palette</span>
                <div className="music-mood-chips">
                  {MUSIC_MOOD_PRESETS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`btn tiny ${aiMood === m.id ? 'primary' : ''}`}
                      onClick={() => setAiMood(m.id)}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="music-compose-row">
                <label className="music-field" style={{ flex: 1 }}>
                  <span>Track Title (optional)</span>
                  <input
                    type="text"
                    placeholder={activeMap ? `${activeMap.name} (${aiMood})` : 'Leave blank for auto-title'}
                    value={aiTitle}
                    onChange={(e) => setAiTitle(e.target.value)}
                  />
                </label>

                <label className="music-field" style={{ flex: 1 }}>
                  <span>Lyria 3 Model</span>
                  <select value={aiModel} onChange={(e) => setAiModel(e.target.value as LyriaModel)}>
                    {LYRIA_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>{m.label}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="music-compose-checks">
                <label className="music-inline-check">
                  <input
                    type="checkbox"
                    checked={aiAutoPlay}
                    onChange={(e) => setAiAutoPlay(e.target.checked)}
                  />
                  Play immediately when ready
                </label>
                {activeMap && (
                  <label className="music-inline-check">
                    <input
                      type="checkbox"
                      checked={aiBindMap}
                      onChange={(e) => setAiBindMap(e.target.checked)}
                    />
                    Bind to active map ({activeMap.name})
                  </label>
                )}
              </div>

              <div className="music-prompt-preview">
                <button
                  type="button"
                  className="btn tiny"
                  onClick={() => setShowPromptPreview((v) => !v)}
                >
                  {showPromptPreview ? '▾ Hide Lyria Prompt' : '▸ Preview / Edit Lyria Prompt'}
                </button>
                {showPromptPreview && (
                  <textarea
                    rows={6}
                    value={promptOverride || builtPrompt.prompt}
                    onChange={(e) => setPromptOverride(e.target.value)}
                  />
                )}
              </div>

              <div className="music-compose-footer">
                <button
                  type="button"
                  className="btn primary"
                  disabled={generating || !geminiReady}
                  onClick={() => void handleGenerate()}
                >
                  {generating ? '✨ Composing with Lyria 3…' : '✨ Compose & Save Loop'}
                </button>
                <span className="muted" style={{ fontSize: 12 }}>
                  Saved permanently to your server library as a seamless MP3 loop.
                </span>
              </div>
            </div>
          )}

          {tab === 'youtube' && (
            <div className="music-section">
              <p className="muted" style={{ margin: '0 0 8px' }}>
                Paste any YouTube video or playlist URL. Every connected player streams it locally via the official YouTube IFrame Player API with their own volume slider.
              </p>

              <label className="music-field">
                <span>YouTube Video or Playlist URL</span>
                <input
                  type="url"
                  placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                  value={ytUrl}
                  onChange={(e) => setYtUrl(e.target.value)}
                />
              </label>

              <label className="music-field">
                <span>Display Title (optional)</span>
                <input
                  type="text"
                  placeholder="e.g. Tavern Hearth & Lute Ambience"
                  value={ytTitle}
                  onChange={(e) => setYtTitle(e.target.value)}
                />
              </label>

              {ytUrl.trim() && !parsedYt && (
                <div className="music-banner music-banner-error">
                  Enter a valid YouTube video or playlist URL (or 11-character video ID).
                </div>
              )}

              <div className="music-yt-actions">
                <button
                  type="button"
                  className="btn primary"
                  disabled={!parsedYt}
                  onClick={() => {
                    if (!parsedYt) return;
                    setMusic({
                      source: 'youtube',
                      youtubeUrl: parsedYt.normalizedUrl,
                      title: ytTitle.trim() || 'YouTube Ambiance',
                      playing: true,
                    });
                    setStatusMsg(`Playing YouTube audio for all players.`);
                  }}
                >
                  ▶ Play for Table
                </button>

                {activeMap && currentBinding && (
                  <button
                    type="button"
                    className="btn"
                    disabled={!parsedYt}
                    onClick={() => {
                      if (!parsedYt) return;
                      setMapMusicBinding({
                        ...currentBinding,
                        mapId: activeMap.id,
                        explorationTrackId: null,
                        explorationYoutubeUrl: parsedYt.normalizedUrl,
                      });
                      setStatusMsg(`Bound YouTube audio to map "${activeMap.name}".`);
                    }}
                  >
                    🗺 Bind to {activeMap.name}
                  </button>
                )}

                <button
                  type="button"
                  className="btn"
                  disabled={!parsedYt}
                  onClick={() => {
                    if (!parsedYt) return;
                    setMusic({
                      combatTrackId: null,
                      combatYoutubeUrl: parsedYt.normalizedUrl,
                    });
                    setStatusMsg(`Set YouTube audio as session combat music.`);
                  }}
                >
                  ⚔ Set as Combat Music
                </button>
              </div>

              <p className="muted" style={{ fontSize: 11, marginTop: 10 }}>
                Note: Videos that disable embedding will not play, and non-Premium YouTube viewers may occasionally hear YouTube ads. For ad-free, seamless crossfading loops, use the Library or AI Compose tab.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
