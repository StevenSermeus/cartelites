import { useCallback } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { primaryPages, purchaseSteps, type PageId, type PrimaryPage } from '@tcg-marge/navigation';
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
        if ((purchaseSteps as readonly string[]).includes(id) && (purchaseSteps as readonly string[]).includes(current)) navigation.replace(id as SecondaryPage);
        else navigation.navigate(id as SecondaryPage);
      }
    },
    [navigation],
  );
}
