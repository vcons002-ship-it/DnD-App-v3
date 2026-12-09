/** Quality-and-speed defaults verified against Google's model catalog, 2026-12-03. */
export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_GEMINI_THINKING_LEVEL = 'LOW' as const;
export type GeminiThinkingLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export const DEFAULT_GEMINI_IMAGE_MODEL = 'gemini-nano-banana-3';

export function upgradeLegacyGeminiModel(value: string | undefined, image = false): string {
  const name = value?.trim() ?? '';
  const old = image
    ? /^gemini-(?:2\.5-flash-image(?:-preview)?|3\.1-flash-image|3-pro-image(?:-preview)?)$/
    : /^gemini-(?:flash-latest|pro-latest|2\.5-(?:flash(?:-lite)?|pro)|3(?:\.1)?-(?:flash(?:-lite)?|pro)(?:-preview)?|3\.[5-8]-flash(?:-lite)?)$/;
  return !name || old.test(name)
    ? image
      ? DEFAULT_GEMINI_IMAGE_MODEL
      : DEFAULT_GEMINI_MODEL
    : name;
}

/** Return thinkingConfig for models that support `thinkingLevel` (Gemini 3 & 4 text models). */
export function geminiThinkingConfigFor(
  model: string,
  level: GeminiThinkingLevel = DEFAULT_GEMINI_THINKING_LEVEL,
): { thinkingLevel: GeminiThinkingLevel } | undefined {
  if (/^gemini-(?:4-|3(?:\.\d+)?-)/.test(model) && !/(?:image|tts|live|transcribe|embedding)/i.test(model)) {
    return { thinkingLevel: level };
  }
  return undefined;
}

export function preferredGeminiTextModel(names: string[]): string | undefined {
  if (names.includes(DEFAULT_GEMINI_MODEL)) return DEFAULT_GEMINI_MODEL;
  const candidates = names.filter((n) =>
    /^gemini-(?:4-(?:hydrogen|neon|carbon|argon)|\d+(?:\.\d+)?-(?:pro|flash)(?:-preview(?:-\d+)?)?)$/.test(n),
  );
  return candidates.sort((a, b) => {
    const score = (n: string) =>
      n === DEFAULT_GEMINI_MODEL
        ? 4
        : n.startsWith('gemini-4-')
          ? 3
          : n.includes('-pro')
            ? 2
            : 1;
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    const va = Number(a.match(/^gemini-([\d.]+)/)?.[1] ?? 0);
    const vb = Number(b.match(/^gemini-([\d.]+)/)?.[1] ?? 0);
    return vb - va;
  })[0];
}
