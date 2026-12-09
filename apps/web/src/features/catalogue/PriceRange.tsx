import { useEffect, useState } from 'react';
import { Slider } from 'radix-ui';
import { formatMoney } from '../../shopFormat';
export function PriceRange({
  minimum,
  maximum,
  ceiling,
  onCommit,
  disabled,
}: {
  minimum: number;
  maximum: number;
  ceiling: number;
  onCommit: (values: number[]) => void;
  disabled: boolean;
}) {
  const [value, setValue] = useState([minimum, maximum]);
  useEffect(() => setValue([minimum, maximum]), [minimum, maximum]);
  return (
    <div className="catalogue-price-range">
      <div className="catalogue-price-label">
        <span>Budget</span>
        <strong>
          {formatMoney(value[0] * 100)} — {formatMoney(value[1] * 100)}
        </strong>
      </div>
      <Slider.Root
        className="price-slider"
        min={0}
        max={ceiling}
        step={1}
        value={value}
        onValueChange={setValue}
        onValueCommit={onCommit}
        disabled={disabled}
        minStepsBetweenThumbs={0}
      >
        <Slider.Track className="price-slider__track">
          <Slider.Range className="price-slider__range" />
        </Slider.Track>
        <Slider.Thumb
          className="price-slider__thumb"
          aria-label="Prix minimum"
          aria-valuetext={formatMoney(value[0] * 100)}
        />
        <Slider.Thumb
          className="price-slider__thumb"
          aria-label="Prix maximum"
          aria-valuetext={formatMoney(value[1] * 100)}
        />
      </Slider.Root>
    </div>
  );
}
