/** Redirect only within this workspace, never to an external or protocol-relative URL. */
export function safeReturnPath(value: string | null) {
  if (!value || !value.startsWith('/admin/') || /[\\\u0000-\u0020]/.test(value)) return '/admin/dashboard';
  return value;
}
