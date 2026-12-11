import type { ReactNode } from 'react';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { Backdrop, BackdropPainted } from './Backdrop';
export function BackdropSafeArea({ children, edges }: { children: ReactNode; edges?: Edge[] }) {
  return (
    <SafeAreaView edges={edges} style={{ flex: 1 }}>
      <Backdrop />
      <BackdropPainted.Provider value>{children}</BackdropPainted.Provider>
    </SafeAreaView>
  );
}
