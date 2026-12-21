import React from 'react';
import type { Language } from '../types';

export const StartupSplash: React.FC<{ lang?: Language }> = () => {
  // Pre-React splash lives inside index.html #root and clears automatically the instant React mounts,
  // avoiding any extra post-boot delay on mobile networks.
  return null;
};
