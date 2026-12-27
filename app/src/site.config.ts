/**
 * Values only the site owner knows. They come from environment variables at build time, never invented here.
 * While one is empty the pages that need it show a "draft" notice (see docs/ADSENSE_SUBMISSION_CHECKLIST.md).
 */
const env = (name: string): string => (process.env[name] ?? '').trim();

export const SITE = {
  name: 'TetraTrack Test Data Generator',
  brand: 'TetraTrack',
  operator: env('OPERATOR_NAME') || 'TetraTrack',
  contactEmail: env('CONTACT_EMAIL'),
  logRetention: env('LOG_RETENTION'),
  /** Public AdSense publisher ID, listed in /ads.txt for site verification. It loads nothing on any page. */
  adsensePublisher: 'pub-8648402701007872',
  /** Empty = no advertising code is emitted anywhere. */
  adsenseClient: env('ADSENSE_CLIENT'),
  adsenseSlot: env('ADSENSE_SLOT'),
  /** 'local' = our accept/reject gate; 'google' = Google's certified consent message (configured in AdSense). */
  consentMode: env('CONSENT_MODE') === 'google' ? 'google' : 'local',
  updated: '2026-12-18',
} as const;

export const IS_DRAFT = !SITE.operator || !SITE.contactEmail || !SITE.logRetention;
