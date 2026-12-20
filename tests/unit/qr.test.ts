import { buildQrPayload, generateQrDataUrl, generateTicketCode, parseQrPayload } from '../../src/services/qr.service';

describe('QR service', () => {
  it('round-trips a signed payload', () => {
    const code = generateTicketCode();
    expect(parseQrPayload(buildQrPayload(code))).toBe(code);
  });
  it('rejects tampered or malformed payloads', () => {
    const p = buildQrPayload(generateTicketCode());
    const [pre, , sig] = p.split('.');
    expect(parseQrPayload(`${pre}.${generateTicketCode()}.${sig}`)).toBeNull();
    expect(parseQrPayload('not-a-ticket')).toBeNull();
    expect(parseQrPayload(p.slice(0, -1) + 'x')).toBeNull();
  });
  it('generates a PNG data URL', async () => {
    expect(await generateQrDataUrl(generateTicketCode())).toMatch(/^data:image\/png;base64,/);
  });
});
