import './global.css';
import { AppProviders } from './src/providers/AppProviders';
import { SessionGate } from './src/providers/SessionGate';
export default function App() {
  return (
    <AppProviders>
      <SessionGate />
    </AppProviders>
  );
}
