import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { type PageId, type PrimaryPage, primaryPages, purchaseSteps } from '@tcg-marge/navigation';
import { useCallback } from 'react';
import type { RootStack, SecondaryPage } from './types';
export function useOpenPage() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStack>>();
  return useCallback(
    (id: PageId) => {
      if ((primaryPages as readonly string[]).includes(id))
        navigation.navigate('Workspace', { screen: id as PrimaryPage });
      else {
        const state = navigation.getState();
        const current = state.routes[state.index]?.name;
        // The typed overloads stop resolving once the page union grows past TypeScript's limit.
        const open = navigation as unknown as Record<
          'replace' | 'navigate',
          (screen: SecondaryPage) => void
        >;
        if (
          (purchaseSteps as readonly string[]).includes(id) &&
          (purchaseSteps as readonly string[]).includes(current)
        )
          open.replace(id as SecondaryPage);
        else open.navigate(id as SecondaryPage);
      }
    },
    [navigation],
  );
}
