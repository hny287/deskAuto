import type { MetadataRoute } from 'next';

/** The public site may be indexed; the app behind sign-in may not. */
export const dynamic = 'force-static'; // also a plain file in the static GitHub Pages export

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{
      userAgent: '*',
      allow: ['/$', '/welcome', '/product', '/use-cases', '/works-with', '/security', '/faq', '/get-started', '/docs', '/site/'],
      disallow: ['/api/', '/s/', '/sessions', '/prompts', '/models', '/integrations', '/memory', '/vault', '/profiles', '/team', '/account', '/observability', '/login', '/setup', '/invite/'],
    }],
  };
}
