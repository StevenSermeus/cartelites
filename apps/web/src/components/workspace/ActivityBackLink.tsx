import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { activityReturnTarget } from '../../lib/activityReturn';
import { useAuth } from '../../providers/AuthProvider';

export function ActivityBackLink({
  fallback,
  fallbackState,
  children,
}: {
  fallback?: string;
  fallbackState?: unknown;
  children?: ReactNode;
}) {
  const { request } = useAuth();
  const target = activityReturnTarget(request, useLocation());
  const to = target?.pathname ?? fallback;
  if (!to) return null;
  return (
    <Link className="back-link" to={to} state={target?.state ?? fallbackState}>
      {target ? '← Retour à l’activité' : children}
    </Link>
  );
}
