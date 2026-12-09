import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { setAppearance, readAppearance, type Appearance } from '../../providers/AppearanceProvider';
export function AppearanceSettings() {
  const [value, setValue] = useState(readAppearance);
  return (
    <section className="detail-panel">
      <p>Ce réglage s’applique à ce navigateur. Automatique suit le thème de votre appareil.</p>
      <div className="actions">
        {(['system', 'light', 'dark'] as Appearance[]).map((mode, index) => (
          <Button
            key={mode}
            variant={mode === value ? 'default' : 'outline'}
            aria-pressed={mode === value}
            onClick={() => {
              setAppearance(mode);
              setValue(mode);
            }}
          >
            {['Automatique', 'Clair', 'Sombre'][index]}
          </Button>
        ))}
      </div>
    </section>
  );
}
