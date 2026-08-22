export function safeNextPath(value: string | null): string | null {
  if (!value || value.length > 500 || !value.startsWith('/') || value.startsWith('//')) {
    return null;
  }
  if (value.includes('\\') || /[\u0000-\u001f]/.test(value)) {
    return null;
  }
  try {
    const parsed = new URL(value, 'https://darsyria.invalid');
    if (parsed.origin !== 'https://darsyria.invalid') return null;
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
}
