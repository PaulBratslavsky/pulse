import type { Core } from '@strapi/strapi';

const allowedMediaTypes = [
  'image/*',
  'video/*',
  'audio/*',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.*',
  'text/plain',
  'text/csv',
];

const deniedExecutableTypes = [
  'application/vnd.microsoft.portable-executable',
  'application/x-msdownload',
  'application/x-msdos-program',
  'application/x-executable',
  'application/x-dosexec',
  'application/x-sh',
  'text/x-shellscript',
  'application/x-mach-binary',
];

const config = ({ env }: Core.Config.Shared.ConfigParams): Core.Config.Plugin => ({
  // Octolens integration — local plugin (earned: it ships admin UI — sync page + widget)
  octolens: { enabled: true, resolve: './src/plugins/octolens' },

  // Marketing-brain data hub, phase 1: YouTube channel + video numbers, reports
  // and decisions — local plugin, self-contained: its own content types, sync,
  // cron, MCP tools and permissions (see its README). Pulse code never imports it.
  // The daily sync is off unless BRAIN_YOUTUBE_SYNC=true.
  brain: {
    enabled: true,
    resolve: './src/plugins/brain',
    config: { youtubeUploadsLimit: env.int('BRAIN_YOUTUBE_UPLOADS_LIMIT', 100) },
  },

  // AEO Tracker (npm: strapi-plugin-aeo-tracker): how often AI models name
  // Strapi and its competitors. Runs cost money and need ANTHROPIC_API_KEY,
  // GEMINI_API_KEY and/or OPENAI_API_KEY (a missing key only switches that
  // model off). AEO_DEMO=true shows made-up answers and makes no API calls.
  // The admin's Settings > AEO Tracker > Configuration can override both.
  // Its schedule stays off unless switched on in this config.
  'aeo-tracker': {
    enabled: true,
    config: { demo: env.bool('AEO_DEMO', false) },
  },

  'users-permissions': {
    config: {
      // DECISION 2026-07-28: long-lived JWTs matching the 7-day auth cookie.
      // 'refresh' mode issues 10-MINUTE access tokens (docs default:
      // sessions.accessTokenLifespan = 600) and the Next app has no
      // refresh-token loop yet — users were signed out every ~10 minutes.
      // Revisit refresh mode when the frontend implements token rotation
      // (parked item in 06-build-spec).
      jwtManagement: 'legacy-support',
      jwt: { expiresIn: '7d' },
      // Dev/test only: the default auth rate limit (small max per interval) trips
      // repeated e2e runs ("Too many requests"). Production keeps the default.
      ...(process.env.NODE_ENV !== 'production'
        ? { ratelimit: { interval: 60000, max: 100 } }
        : {}),
    },
  },
  upload: {
    config: {
      security: {
        allowedTypes: allowedMediaTypes,
        deniedTypes: deniedExecutableTypes,
      },
    },
  },
});

export default config;
