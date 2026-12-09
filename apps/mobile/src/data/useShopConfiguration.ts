import { useRef, useState } from 'react';
import { instanceFetch, getApiBaseUrl } from '../auth/session';
import { setShopFormatting } from '../theme/shopFormatting';

type ShopConfiguration = { name: string; currency: string; timezone: string; logo: string; logoDark?: string };

/** Account-instance configuration, independent of any visual theme or provider. */
export function useShopConfiguration() {
  const [configuration, setConfiguration] = useState<ShopConfiguration | null>(null);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const cache = useRef(new Map<string, ShopConfiguration>());
  const clear = () => {
    generation.current++;
    setShopFormatting(null);
    setConfiguration(null);
    setError('');
  };
  const load = async () => {
    const revision = ++generation.current;
    const instance = getApiBaseUrl();
    setShopFormatting(null);
    setConfiguration(null);
    setError('');
    if (!instance) return;
    try {
      const response = await instanceFetch('/public/shop-config');
      if (!response.ok) throw new Error('Configuration de la boutique indisponible.');
      const data = await response.json();
      if (data?.version !== 1 || typeof data.branding?.name !== 'string' || typeof data.branding?.logo !== 'string')
        throw new Error('Configuration de boutique incompatible.');
      if (typeof data.currency !== 'string' || typeof data.timezone !== 'string')
        throw new Error('Devise ou fuseau horaire manquant.');
      new Intl.NumberFormat('fr-BE', { style: 'currency', currency: data.currency });
      new Intl.DateTimeFormat('fr-BE', { timeZone: data.timezone });
      const logoUrl = (path: string) => {
        const url = new URL(path, instance);
        if (!['https:', 'http:'].includes(url.protocol)) throw new Error('URL de logo invalide.');
        return url.toString();
      };
      const value: ShopConfiguration = {
        name: data.branding.name, currency: data.currency, timezone: data.timezone,
        logo: logoUrl(data.branding.logo),
        logoDark: data.branding.logoDark ? logoUrl(data.branding.logoDark) : undefined,
      };
      if (revision !== generation.current || instance !== getApiBaseUrl()) return;
      cache.current.set(instance, value);
      setShopFormatting(value);
      setConfiguration(value);
    } catch (reason) {
      if (revision !== generation.current || instance !== getApiBaseUrl()) return;
      const previous = cache.current.get(instance);
      if (previous) { setShopFormatting(previous); setConfiguration(previous); }
      else setError(reason instanceof Error ? reason.message : 'Chargement de la boutique impossible.');
    }
  };
  return { configuration, error, load, clear };
}
