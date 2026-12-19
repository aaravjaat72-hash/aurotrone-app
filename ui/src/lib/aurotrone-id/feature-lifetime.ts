let current: AbortController | undefined;

export function startAurotroneIdFeatureLifetime(): () => void {
  const lifetime = new AbortController();
  current = lifetime;
  return () => {
    lifetime.abort();
    if (current === lifetime) {
      current = undefined;
    }
  };
}

export function aurotroneIdFeatureSignal(): AbortSignal {
  return current?.signal ?? AbortSignal.abort();
}
