import { publicShopConfig } from '../../shop.config';
const brand = publicShopConfig.branding;
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
export default defineConfig({
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  plugins: [react(), tailwindcss(), {
    name: 'instance-branding',
    transformIndexHtml(html) {
      const escape = (value: string) => value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
      return html.replace('%BRAND_NAME%', escape(brand.name))
        .replace('%BRAND_DESCRIPTION%', escape(brand.description))
        .replace('%BRAND_COLOR%', escape(brand.theme.light.primary));
    },
  }],
  // Public card pages are rendered by the API, as behind Nginx in production.
  server: { host: '0.0.0.0', port: 5174, strictPort: true, proxy: { '/c/': (process.env.VITE_API_URL ?? 'http://localhost:3001').replace(/\/api\/v1\/?$/, '') } },
});
