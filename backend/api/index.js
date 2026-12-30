const app = require('../server-supabase');

module.exports = (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const route = url.searchParams.get('__route');

  if (route !== null) {
    url.searchParams.delete('__route');
    req.url = `/api/${route}${url.search}`;
  }

  return app(req, res);
};
