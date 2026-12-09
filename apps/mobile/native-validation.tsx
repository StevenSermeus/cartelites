/** Development-only entry point for exercising the real Expo/native bridge.
 * It is not imported by the application entry. Place photo.png and pack/ under
 * Documents/scanner-validation, then start Expo with this file as package main. */
import React, { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { registerRootComponent } from 'expo';
import { Directory, File, Paths } from 'expo-file-system';
import runtime, { type ExecutionMode } from './modules/cardcorpus-runtime';
import { recognizePhoto } from './modules/cardcorpus-runtime/recognizePhoto';
import { scannerPacks } from './src/features/scanner/packs/expo';

function NativeValidation() {
  const [message, setMessage] = useState('Validation de la reconnaissance photo en cours…');
  useEffect(() => {
    if (!__DEV__) {
      setMessage('Validation réservée aux builds de développement.');
      return;
    }
    const root = new Directory(Paths.document, 'scanner-validation');
    const start = Date.now();
    const controller = new AbortController();
    let installMs = 0;
    async function run() {
      if (!runtime) throw new Error('Native runtime unavailable');
      const configFile = new File(root, 'execution.json');
      const config = configFile.exists ? JSON.parse(await configFile.text()) : { mode: 'cpu' };
      if (!['cpu', 'accelerated', 'auto'].includes(config.mode)) throw new Error('Invalid execution mode');
      await runtime.configureExecution(config.mode as ExecutionMode);
      if (!(await scannerPacks.getActive())) {
        setMessage('Installation et vérification du pack hors ligne…');
        await scannerPacks.install(new File(root, 'pack', 'manifest.json').uri);
      }
      installMs = Date.now() - start;
      if (controller.signal.aborted) throw new Error('Validation annulée');
      setMessage('Validation de la reconnaissance photo en cours…');
      return scannerPacks.withActive(active => recognizePhoto({
        photoUri: new File(root, 'photo.png').uri,
        packRootUri: active.rootUri,
        languages: ['en', 'fr', 'ja', 'zh-Hans', 'zh-Hant'],
        signal: controller.signal,
      }));
    }
    void run()
      .then(async (result) => {
        if (controller.signal.aborted) return;
        const report = { execution: await runtime?.getExecutionDiagnostics(), elapsedMs: Date.now() - start, installMs, recognitionMs: Date.now() - start - installMs, ...result };
        await new File(root, 'result.json').write(JSON.stringify(report, null, 2));
        setMessage(
          `${result.cards.length} cartes reconnues en ${Math.round(report.elapsedMs / 1000)} s\n${result.cards.map((c) => `${c.candidates[0]?.card.name ?? '?'} — ${c.candidates[0]?.card.reference.printedLanguage ?? '?'} (${c.verification})`).join('\n')}`,
        );
      })
      .catch(async (error) => {
        if (controller.signal.aborted) return;
        const message =
          error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error);
        await new File(root, 'error.json').write(
          JSON.stringify({ elapsedMs: Date.now() - start, error: message, execution: await runtime?.getExecutionDiagnostics() }),
        );
        setMessage(message);
      });
    return () => controller.abort();
  }, []);
  return (
    <ScrollView contentContainerStyle={{ padding: 32, paddingTop: 64 }}>
      <Text style={{ color: '#111', fontSize: 18 }}>{message}</Text>
    </ScrollView>
  );
}
registerRootComponent(NativeValidation);
