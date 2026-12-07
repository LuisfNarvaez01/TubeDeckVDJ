import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GOOGLE_REVIEW_MESSAGE,
  GOOGLE_REVIEW_MAX_MESSAGE_LEN,
  googleReviewSchema,
  parseGoogleReviewUrl,
  resolveEffectiveGoogleReview,
  sanitizeGoogleReviewMessage
} from '../../../src/shared/googleReview';

describe('parseGoogleReviewUrl', () => {
  it('rejects unsafe schemes, non-Google domains, lookalike hosts, credentials, and custom ports', () => {
    expect(parseGoogleReviewUrl('javascript:alert(1)')).toBeNull();
    expect(parseGoogleReviewUrl('http://g.page/r/bar/review')).toBeNull();
    expect(parseGoogleReviewUrl('https://evil.com/review')).toBeNull();
    expect(parseGoogleReviewUrl('https://google.com.evil.tld/maps')).toBeNull();
    expect(parseGoogleReviewUrl('https://user:pass@g.page/r/bar/review')).toBeNull();
    expect(parseGoogleReviewUrl('https://user@search.google.com/local/writereview?placeid=1')).toBeNull();
    expect(parseGoogleReviewUrl('https://g.page:8443/r/bar/review')).toBeNull();
    expect(parseGoogleReviewUrl('https://www.google.com/url?q=https://evil.com')).toBeNull();
    expect(parseGoogleReviewUrl('https://docs.google.com/document/d/123')).toBeNull();
    expect(parseGoogleReviewUrl('')).toBeNull();
  });

  it('accepts valid HTTPS Google review links', () => {
    expect(parseGoogleReviewUrl('  https://g.page/r/CbXyZ123/review  ')).toBe('https://g.page/r/CbXyZ123/review');
    expect(parseGoogleReviewUrl('https://search.google.com/local/writereview?placeid=ChIJ123')).toBe(
      'https://search.google.com/local/writereview?placeid=ChIJ123'
    );
    expect(parseGoogleReviewUrl('https://maps.app.goo.gl/abc123XYZ')).toBe('https://maps.app.goo.gl/abc123XYZ');
    expect(parseGoogleReviewUrl('https://www.google.com/maps/place/Mi+Bar/@4.6,-74.0,15z')).toBe(
      'https://www.google.com/maps/place/Mi+Bar/@4.6,-74.0,15z'
    );
    expect(parseGoogleReviewUrl('https://google.com.co/maps/place/Bar')).toBe('https://google.com.co/maps/place/Bar');
    expect(parseGoogleReviewUrl('https://maps.google.com/?cid=123456')).toBe('https://maps.google.com/?cid=123456');
  });
});

describe('sanitizeGoogleReviewMessage and schema', () => {
  it('collapses whitespace/newlines, falls back to default on empty, and truncates to 120 chars', () => {
    expect(sanitizeGoogleReviewMessage()).toBe(DEFAULT_GOOGLE_REVIEW_MESSAGE);
    expect(sanitizeGoogleReviewMessage('   \n\t  ')).toBe(DEFAULT_GOOGLE_REVIEW_MESSAGE);
    expect(sanitizeGoogleReviewMessage('Gracias\npor\tvenir!')).toBe('Gracias por venir!');
    const long = 'a'.repeat(160);
    expect(sanitizeGoogleReviewMessage(long)).toHaveLength(GOOGLE_REVIEW_MAX_MESSAGE_LEN);
  });

  it('cleans invalid URLs in googleReviewSchema', () => {
    const parsed = googleReviewSchema.parse({
      enabled: true,
      url: 'http://evil.com/review',
      message: 'Hola\nmundo'
    });
    expect(parsed.url).toBe('');
    expect(parsed.message).toBe('Hola mundo');
  });
});

describe('resolveEffectiveGoogleReview', () => {
  it('gives priority to ecosystem when valid URL exists and falls back to local otherwise', () => {
    const local = { enabled: true, url: 'https://g.page/r/local/review', message: 'Local', source: 'local' as const };
    const eco = { enabled: true, url: 'https://g.page/r/eco/review', message: 'Ecosistema', source: 'ecosystem' as const };

    expect(resolveEffectiveGoogleReview(eco, local)).toEqual({
      enabled: true,
      url: 'https://g.page/r/eco/review',
      message: 'Ecosistema',
      source: 'ecosystem'
    });
    expect(resolveEffectiveGoogleReview({ ...eco, enabled: false }, local)).toEqual({
      enabled: false,
      url: 'https://g.page/r/eco/review',
      message: 'Ecosistema',
      source: 'ecosystem'
    });
    expect(resolveEffectiveGoogleReview({ enabled: true, url: 'http://invalid.com', message: '' }, local)).toEqual({
      enabled: true,
      url: 'https://g.page/r/local/review',
      message: 'Local',
      source: 'local'
    });
    expect(resolveEffectiveGoogleReview(null, local)).toEqual({
      enabled: true,
      url: 'https://g.page/r/local/review',
      message: 'Local',
      source: 'local'
    });
    expect(resolveEffectiveGoogleReview(null, null)).toBeNull();
  });
});
