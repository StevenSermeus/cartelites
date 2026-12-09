import { commitSearchQuery } from '../../lib/searchQuery';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
export function PageSearch({
  label,
  placeholder = label,
}: {
  label: string;
  placeholder?: string;
}) {
  const [params, setParams] = useSearchParams();
  const latest = useRef({ params, setParams });
  latest.current = { params, setParams };
  const query = params.get('q') ?? '';
  const [value, setValue] = useState(query);
  const written = useRef(query);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    if (query !== written.current) {
      clearTimeout(timer.current);
      written.current = query;
      setValue(query);
    }
  }, [query]);
  useEffect(() => () => clearTimeout(timer.current), []);
  function commit(value: string) {
    written.current = value;
    commitSearchQuery(
      value,
      () => latest.current.params,
      (next) => latest.current.setParams(next, { replace: true }),
    );
  }
  function update(value: string) {
    setValue(value);
    clearTimeout(timer.current);
    if (!value) commit(value);
    else timer.current = setTimeout(() => commit(value), 180);
  }
  return (
    <div className="page-search">
      <Search size={19} aria-hidden />
      <Input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => update(event.target.value)}
      />
      {value && (
        <Button
          variant="ghost"
          size="icon"
          onClick={() => update('')}
          aria-label="Effacer la recherche"
        >
          <X />
        </Button>
      )}
    </div>
  );
}
