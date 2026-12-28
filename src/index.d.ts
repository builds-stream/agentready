export interface PageConfig {
  title?: string; description?: string; keywords?: string[]; type?: 'website' | 'article';
  image?: string; canonical?: string; noindex?: boolean; published?: string; modified?: string;
  section?: string; capabilities?: string[]; faq?: { q: string; a: string }[];
}
type Toggle<T = {}> = boolean | ({ enabled?: boolean } & T);
export interface Config {
  site: string | { url: string; name?: string; description?: string; language?: string; image?: string };
  pages?: Record<string, PageConfig>;
  organization?: { name: string; logo?: string; sameAs?: string[]; [key: string]: unknown };
  products?: ({ name: string; page?: string } & Record<string, unknown>)[];
  i18n?: { default?: string; locales: Record<string, string> };
  seo?: Toggle<{ canonical?: boolean; openGraph?: boolean; twitter?: boolean; jsonLd?: boolean; breadcrumbs?: boolean }>;
  geo?: Toggle<{ entities?: boolean }>;
  agents?: Toggle<{ manifest?: boolean; webmcp?: boolean; workflows?: { name: string; description?: string; steps?: string[] }[] }>;
  security?: Toggle<{ contact?: string | string[]; expires?: string; policy?: string; acknowledgments?: string; encryption?: string; hiring?: string; languages?: string[]; legacyRoot?: boolean; headers?: boolean }>;
  accessibility?: Toggle<{ autofix?: boolean }>;
  sitemap?: Toggle;
  llms?: Toggle<{ full?: boolean; sections?: Record<string, string> }>;
  robots?: Toggle<{ rules?: { userAgent?: string | string[]; allow?: string[]; disallow?: string[] }[]; aiCrawlers?: 'default' | 'allow' | 'block' }>;
  feed?: Toggle<{ include?: string[]; title?: string }>;
  exclude?: string[];
  cleanUrls?: boolean;
  inject?: boolean;
  overwrite?: boolean;
  removeComments?: boolean | { keepLicenses?: boolean };
}
export function defineConfig<T extends Config>(config: T): T;
export default function agentReady(config?: Config): any;
export { agentReady };
