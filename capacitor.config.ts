import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'pk.prorider.app',
  appName: 'PRO RIDER AI',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    allowNavigation: [
      'prorider.pk',
      '*.prorider.pk',
      '*.run.app',
      '*.firebaseapp.com',
      '*.googleapis.com',
    ],
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
