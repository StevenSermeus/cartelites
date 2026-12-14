import { SegmentedControl } from '../../components/workspace/SegmentedControl';
export type ProductType = 'card' | 'sealed' | 'other';
export function ProductTypePicker({
  value,
  onChange,
}: {
  value: ProductType;
  onChange: (value: ProductType) => void;
}) {
  return (
    <SegmentedControl
      value={value}
      onChange={onChange}
      options={[
        { id: 'card', label: 'Carte' },
        { id: 'sealed', label: 'Scellé' },
        { id: 'other', label: 'Autre' },
      ]}
    />
  );
}
