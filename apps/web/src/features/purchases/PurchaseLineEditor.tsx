import { purchaseQuantity } from '../../../../../packages/domain/src/purchaseQuantity';
import {
  catalogLanguageName,
  manualCatalogLanguages,
} from '../../../../../packages/domain/src/localCatalog';
import { GradeSelect } from '../../components/forms/GradeSelect';
import { useEffect, useRef, useState } from 'react';
import { optimizeUploadImage } from '../../optimizeImage';
import { API } from '../../realtime';
import { Input } from '../../components/ui/input';
import { Button } from '../../components/ui/button';
import { GradingCompanyPicker } from '../settings/GradingCompanies';
import { useAuth } from '../../providers/AuthProvider';
import { formatMoney } from '../../shopFormat';
import {
  purchaseEntryValue,
  type PurchaseEntry,
} from '../../../../../packages/domain/src/purchaseEntry';
import { MarketPrices } from '../stock/MarketPrices';
import {
  marketAutoPriceAmount,
  marketAutoPriceCanReplace,
  marketAutoPriceIdentity,
  type MarketAutoPriceRequest,
} from '../../../../../packages/domain/src/marketAutoPrice';
export function PurchaseLineEditor({
  row,
  onChange,
  onRemove,
  onQuantity,
  rowCount = 1,
  disabled,
}: {
  row: PurchaseEntry;
  onChange: (row: PurchaseEntry) => void;
  onRemove: () => void;
  onQuantity?: (quantity: string) => void;
  rowCount?: number;
  disabled?: boolean;
}) {
  const [quantity, setQuantity] = useState('1');
  const count = purchaseQuantity(quantity, rowCount);
  const [quantityApplied, setQuantityApplied] = useState(false);
  const latest = useRef(row);
  latest.current = row;
  const manualMarketPrice = useRef(false);
  const manualPriceRevision = useRef(0);
  const autoOwned = useRef<{ amount: string; identity: string } | null>(null);
  const priceIdentity = marketAutoPriceIdentity(row);
  const marketRequest = useRef<MarketAutoPriceRequest>({ generation: -1, condition: row.condition, manualRevision: 0, identity: priceIdentity });
  const priceScope = JSON.stringify([priceIdentity, row.condition]);
  const lastPriceScope = useRef(priceScope);
  const conditionRefresh = useRef(false);
  useEffect(() => {
    if (lastPriceScope.current !== priceScope) {
      const old = JSON.parse(lastPriceScope.current) as unknown[];
      const next = JSON.parse(priceScope) as unknown[];
      conditionRefresh.current = old[1] !== next[1];
      if (conditionRefresh.current) manualMarketPrice.current = false;
      lastPriceScope.current = priceScope;
    }
  }, [priceScope]);
  const [photoError, setPhotoError] = useState(''),
    [photoBusy, setPhotoBusy] = useState(false);
  const { request } = useAuth(),
    value = purchaseEntryValue(row);
  return (
    <fieldset disabled={disabled} className="purchase-line">
      <header>
        <strong>{row.name || 'Carte ajoutée manuellement'}</strong>
        <Button type="button" variant="ghost" onClick={onRemove} aria-label={`Retirer ${row.name}`}>
          Retirer
        </Button>
      </header>
      <div className="form-grid">
        <label>
          Nom
          <Input
            value={row.name}
            onChange={(event) => onChange({ ...row, name: event.target.value })}
          />
        </label>
        <label>
          Série
          <Input
            value={row.series}
            onChange={(event) => onChange({ ...row, series: event.target.value })}
          />
        </label>
        <label>
          Valeur du marché
          <Input
            inputMode="decimal"
            value={row.marketValue}
            onChange={(event) => {
              manualMarketPrice.current = true;
              autoOwned.current = null;
              manualPriceRevision.current++;
              conditionRefresh.current = false;
              onChange({ ...row, marketValue: event.target.value });
            }}
          />
        </label>
        <label>
          Part reversée au client (%)
          <Input
            inputMode="decimal"
            value={row.discountPercent}
            onChange={(event) => onChange({ ...row, discountPercent: event.target.value })}
          />
        </label>
        <label>
          Prix de vente demandé
          <Input
            inputMode="decimal"
            value={row.askingPrice}
            placeholder={row.marketValue || '0,00'}
            onChange={(event) => onChange({ ...row, askingPrice: event.target.value })}
          />
        </label>
        <label>
          État
          <select
            value={row.condition}
            onChange={(event) =>
              onChange({ ...row, condition: event.target.value as PurchaseEntry['condition'] })
            }
          >
            {['M', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'].map((condition) => (
              <option key={condition}>{condition}</option>
            ))}
          </select>
        </label>
      </div>
      {!row.gradingCompany && !row.gradingGrade && (row.productType ?? 'card') === 'card' && (
        <MarketPrices
          request={request}
          item={{ ...row, language: row.catalogueReference?.printedLanguage ?? row.language }}
          autoPrice={{
            condition: row.condition ?? 'NM',
            onRequestStart: (generation, condition, variantFlags) => {
              marketRequest.current = {
                generation,
                condition,
                manualRevision: manualPriceRevision.current,
                identity: marketAutoPriceIdentity({ ...latest.current, variantFlags }),
              };
            },
            onResult: (result, generation, condition, variantFlags) => {
              const amountMinor = marketAutoPriceAmount(result, marketRequest.current, {
                generation,
                condition: latest.current.condition ?? 'NM',
                manualRevision: manualPriceRevision.current,
                graded: !!latest.current.gradingCompany || !!latest.current.gradingGrade,
                identity: marketAutoPriceIdentity({ ...latest.current, variantFlags }),
              });
              if (
                amountMinor !== null && condition === latest.current.condition &&
                marketAutoPriceCanReplace({
                  value: latest.current.marketValue,
                  manual: manualMarketPrice.current,
                  conditionChanged: conditionRefresh.current,
                  identity: marketAutoPriceIdentity(latest.current),
                  autoOwned: autoOwned.current,
                })
              ) {
                conditionRefresh.current = false;
                const marketValue = (amountMinor / 100).toFixed(2);
                autoOwned.current = {
                  amount: marketValue,
                  identity: marketAutoPriceIdentity(latest.current),
                };
                onChange({ ...latest.current, marketValue });
              }
            },
          }}
        />
      )}
      <p className="line-total">
        À verser au client :{' '}
        <strong>{value ? formatMoney(value.purchaseCents) : 'Prix à compléter'}</strong>
      </p>
      <label>
        Photo personnelle
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={photoBusy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            setPhotoBusy(true);
            setPhotoError('');
            void optimizeUploadImage(file, API)
              .then(
                (photo) =>
                  new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(String(reader.result));
                    reader.onerror = () => reject(new Error('Lecture de la photo impossible.'));
                    reader.readAsDataURL(photo);
                  }),
              )
              .then((dataUrl) =>
                onChange({
                  ...latest.current,
                  localPhoto: { dataUrl, filename: file.name, operationId: crypto.randomUUID() },
                }),
              )
              .catch((error) => setPhotoError(String(error)))
              .finally(() => setPhotoBusy(false));
          }}
        />
      </label>
      {photoBusy && <p role="status">Préparation de la photo…</p>}
      {photoError && <p role="alert">{photoError}</p>}
      {row.localPhoto && (
        <div>
          <img
            src={row.localPhoto.dataUrl}
            alt={`Exemplaire de ${row.name}`}
            style={{ maxHeight: 160 }}
          />
          <Button
            type="button"
            variant="ghost"
            onClick={() => onChange({ ...row, localPhoto: undefined })}
          >
            Retirer la photo
          </Button>
        </div>
      )}
      {row.catalogueReference && (
        <p>
          Catalogue · {catalogLanguageName(row.catalogueReference.printedLanguage)}{' '}
          <Button
            type="button"
            variant="ghost"
            onClick={() =>
              onChange({
                ...row,
                catalogueReference: undefined,
                catalogueCardId: undefined,
                catalogueSetId: undefined,
                catalogueImageUrl: undefined,
              })
            }
          >
            Détacher du catalogue
          </Button>
        </p>
      )}
      {onQuantity && (
        <div>
          <label>
            Quantité (carte actuelle comprise)
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={501 - rowCount}
              step={1}
              value={quantity}
              onChange={(event) => {
                setQuantity(event.target.value);
                setQuantityApplied(false);
              }}
            />
          </label>
          <p>Les prix sont unitaires. Chaque exemplaire aura sa propre fiche dans le stock.</p>
          {count === null && (
            <p role="alert">
              Quantité entière positive requise, maximum {Math.max(1, 501 - rowCount)}.
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={count === null || count <= 1 || photoBusy}
            onClick={() => {
              onQuantity(quantity);
              setQuantity('1');
              setQuantityApplied(true);
            }}
          >
            Ajouter {count && count > 1 ? count - 1 : 'les'} autre(s) exemplaire(s)
          </Button>
          {quantityApplied && <p role="status">Exemplaires ajoutés séparément au rachat.</p>}
        </div>
      )}
      <details>
        <summary>Numéro, langue et gradation</summary>
        <div className="form-grid">
          <label>
            Numéro
            <Input
              value={row.identifier}
              onChange={(event) => onChange({ ...row, identifier: event.target.value })}
            />
          </label>
          <label>
            Langue
            <select
              value={row.language}
              disabled={!!row.catalogueReference}
              onChange={(event) =>
                onChange({ ...row, language: event.target.value as PurchaseEntry['language'] })
              }
            >
              {manualCatalogLanguages.map((language) => (
                <option key={language} value={language}>
                  {catalogLanguageName(language)}
                </option>
              ))}
            </select>
          </label>
          <GradingCompanyPicker
            request={request}
            value={row.gradingCompany}
            onChange={(gradingCompany) => onChange({ ...row, gradingCompany })}
          />
          <label>
            Note
            <GradeSelect
              value={row.gradingGrade ?? ''}
              onChange={(event) => onChange({ ...row, gradingGrade: event.target.value })}
            />
          </label>
          <label>
            Notes privées de gradation
            <Input
              value={row.gradingNotes || ''}
              onChange={(event) => onChange({ ...row, gradingNotes: event.target.value })}
            />
          </label>
          <label>
            Certificat
            <Input
              value={row.gradingCertificate ?? ''}
              onChange={(event) => onChange({ ...row, gradingCertificate: event.target.value })}
            />
          </label>
        </div>
      </details>
    </fieldset>
  );
}
