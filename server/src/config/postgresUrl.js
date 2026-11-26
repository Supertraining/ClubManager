export function requirePostgresUrl(value, variableName) {
  const url = URL.parse(value ?? '');
  if (!url || !['postgresql:', 'postgres:'].includes(url.protocol)
    || !url.hostname || !url.username || !url.password || !/^\/[^/]+$/.test(url.pathname)
    || url.hash) {
    throw new Error(variableName + ' must be a PostgreSQL URL with a host, database, username and password.');
  }
  return value;
}
