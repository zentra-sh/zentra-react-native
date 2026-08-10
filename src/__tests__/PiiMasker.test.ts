import { PiiMasker } from '../core/PiiMasker';
import { REDACTED } from '../utils/constants';

describe('PiiMasker', () => {
  const masker = new PiiMasker();

  it('redacts default PII keys (email, password, token, api_key)', () => {
    const out = masker.mask({
      email: 'a@b.com',
      password: 'hunter2',
      auth_token: 'abc',
      api_key: 'sk_123',
      screen: 'Home',
    })!;
    expect(out.email).toBe(REDACTED);
    expect(out.password).toBe(REDACTED);
    expect(out.auth_token).toBe(REDACTED);
    expect(out.api_key).toBe(REDACTED);
    // Non-PII keys pass through untouched.
    expect(out.screen).toBe('Home');
  });

  it('does not mutate the input object', () => {
    const input = { email: 'a@b.com', plan: 'pro' };
    const out = masker.mask(input)!;
    expect(input.email).toBe('a@b.com'); // original intact
    expect(out.email).toBe(REDACTED);
    expect(out).not.toBe(input);
  });

  it('recurses into nested objects', () => {
    const out = masker.mask({
      user: { email: 'a@b.com', name: 'Ada' },
      meta: { nested: { password: 'x' } },
    })!;
    expect((out.user as any).email).toBe(REDACTED);
    expect((out.user as any).name).toBe('Ada');
    expect(((out.meta as any).nested as any).password).toBe(REDACTED);
  });

  it('masks PII inside arrays of objects but leaves primitive arrays alone', () => {
    const out = masker.mask({
      contacts: [{ email: 'a@b.com' }, { email: 'c@d.com' }],
      tags: ['red', 'blue'],
    })!;
    expect((out.contacts as any[])[0].email).toBe(REDACTED);
    expect((out.contacts as any[])[1].email).toBe(REDACTED);
    expect(out.tags).toEqual(['red', 'blue']);
  });

  it('applies custom string (substring) and regex rules', () => {
    const custom = new PiiMasker(['secret', /^ip$/i]);
    const out = custom.mask({ my_secret: 'x', ip: '1.2.3.4', city: 'NYC' })!;
    expect(out.my_secret).toBe(REDACTED); // substring match
    expect(out.ip).toBe(REDACTED); // regex match
    expect(out.city).toBe('NYC');
  });

  it('passes through undefined', () => {
    expect(masker.mask(undefined)).toBeUndefined();
  });
});
