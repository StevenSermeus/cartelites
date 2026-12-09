import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button } from 'heroui-native/button';
import { pages, pageLinks } from '@tcg-marge/navigation';
import type { RootStack } from '../navigation/types';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { DestinationCard } from '../components/workspace/DestinationCard';
export function MorePage({ id = 'more' }: { id?: 'more' }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStack>>();
  return (
    <ScreenLayout>
      <PageHeading title={pages[id].title} description={pages[id].description} />
      <Button variant="secondary" onPress={() => navigation.navigate('CardScanner')}>
        <Button.Label>Scanner une carte</Button.Label>
      </Button>
      {(pageLinks[id] ?? []).map((target) => (
        <DestinationCard key={target} id={target} />
      ))}
    </ScreenLayout>
  );
}
