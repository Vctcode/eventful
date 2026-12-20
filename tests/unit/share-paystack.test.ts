import crypto from 'crypto';
import { buildShareLinks, renderSharePage } from '../../src/services/share.service';
import { isValidPaystackSignature, toKobo } from '../../src/services/paystack.service';

const ev = { _id: '65a000000000000000000001', title: 'Jazz & Wine <Night>', venue: 'Lekki', startsAt: new Date('2030-01-01') };

describe('share service', () => {
  it('builds links for every major platform', () => {
    const s = buildShareLinks(ev);
    expect(Object.keys(s.links).sort()).toEqual(['email', 'facebook', 'linkedin', 'telegram', 'whatsapp', 'x']);
    expect(s.links.x).toContain(encodeURIComponent(s.url));
  });
  it('escapes HTML in the Open Graph page', () => {
    const html = renderSharePage(ev);
    expect(html).toContain('Jazz &amp; Wine &lt;Night&gt;');
    expect(html).not.toContain('<Night>');
  });
});

describe('paystack helpers', () => {
  it('validates webhook signatures', () => {
    const body = JSON.stringify({ event: 'charge.success' });
    const sig = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY!).update(body).digest('hex');
    expect(isValidPaystackSignature(body, sig)).toBe(true);
    expect(isValidPaystackSignature(body, 'bad')).toBe(false);
    expect(isValidPaystackSignature(body, undefined)).toBe(false);
  });
  it('converts naira to kobo', () => {
    expect(toKobo(1500.5)).toBe(150050);
  });
});
