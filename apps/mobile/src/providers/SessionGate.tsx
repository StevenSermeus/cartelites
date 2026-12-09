import { ScannerProvider } from '../features/scanner/ScannerProvider';
import { useState } from 'react';
import { CartProvider } from '../features/sales/CartProvider';
import { PurchaseDraftProvider } from '../features/purchases/PurchaseDraftProvider';
import { ActivityIndicator, Text, View } from 'react-native';
import { Button } from 'heroui-native/button';
import { useAuth } from './AuthProvider';
import { RootNavigator } from '../navigation/RootNavigator';
import { SearchProvider } from './SearchProvider';
import { AuthPage } from '../features/auth/AuthPage';
import { markUserActivity } from '../auth/session';
import { usePalette } from '../theme/usePalette';
export function SessionGate() {
  const [reconnecting, setReconnecting] = useState(false);
  const auth = useAuth(),
    colors = usePalette();
  if (!auth.ready)
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.background,
        }}
      >
        <ActivityIndicator
          accessibilityLabel="Vérification de la session"
          color={colors.foreground}
        />
      </View>
    );
  if (!auth.authenticated || (auth.error && reconnecting)) return <AuthPage />;
  if (auth.error)
    return (
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          padding: 24,
          gap: 20,
          backgroundColor: colors.background,
        }}
      >
        <Text
          accessibilityRole="header"
          style={{ fontSize: 26, fontWeight: '700', color: colors.foreground }}
        >
          Connexion à la boutique interrompue
        </Text>
        <Text
          accessibilityRole="alert"
          style={{ fontSize: 16, lineHeight: 24, color: colors.foreground }}
        >
          La boutique ne répond pas pour le moment. Vérifiez votre connexion, puis réessayez. Vos
          brouillons restent conservés sur cet appareil.
        </Text>
        <Button onPress={() => void auth.verify()}>
          <Button.Label>{'Réessayer'}</Button.Label>
        </Button>
        <Button variant="secondary" onPress={() => setReconnecting(true)}>
          <Button.Label>Revenir à la connexion</Button.Label>
        </Button>
      </View>
    );
  return (
    <View style={{ flex: 1 }} onTouchStart={markUserActivity}>
      <SearchProvider key={auth.scope}>
        <PurchaseDraftProvider>
          <CartProvider>
            <ScannerProvider>
              <RootNavigator />
            </ScannerProvider>
          </CartProvider>
        </PurchaseDraftProvider>
      </SearchProvider>
    </View>
  );
}
