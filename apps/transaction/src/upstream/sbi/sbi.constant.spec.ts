import { EWalletEnum, TransactionStatusEnum } from '@app/microservice';
import {
  parseSbiInteger,
  parseSbiReplyFields,
  SBI_INTEGRATION_FAULT_CODES,
  SBI_PRODUCT_CODE,
  SBI_REPLY_FIELD,
  SBI_RESPONSE_CODE,
  SBI_REVERSAL_CODES,
  sbiMapperReply,
  sbiMapperResponseCode,
} from './sbi.constant';

/**
 * The product map is money-routing data: a wrong code pays the wrong wallet, and
 * an empty one is signed as an empty field and refused as `RC:97`, which reads
 * like an upstream fault rather than our mistake.
 */
describe('SBI_PRODUCT_CODE', () => {
  it('maps the three wallets SBI actually carries', () => {
    expect(SBI_PRODUCT_CODE[EWalletEnum.DANA]).toBe('DANAD');
    expect(SBI_PRODUCT_CODE[EWalletEnum.SHOPEEPAY]).toBe('SHOPEE');
    expect(SBI_PRODUCT_CODE[EWalletEnum.OVO]).toBe('OVO');
  });

  it('leaves GOPAY absent rather than empty', () => {
    // Absent is `undefined`, which a caller can refuse before reserving money.
    // An empty string reaches the provider and comes back looking like theirs.
    expect(EWalletEnum.GOPAY in SBI_PRODUCT_CODE).toBe(false);
  });

  it('never carries an empty or whitespace product code', () => {
    for (const [wallet, product] of Object.entries(SBI_PRODUCT_CODE)) {
      expect(product).toMatch(/^[A-Z0-9]+$/);
      expect(wallet).not.toBe('');
    }
  });
});

describe('sbiMapperResponseCode', () => {
  it('treats only 00 as success', () => {
    const success = Object.values(SBI_RESPONSE_CODE).filter(
      (code) => sbiMapperResponseCode(code) === TransactionStatusEnum.SUCCESS,
    );

    expect(success).toEqual([SBI_RESPONSE_CODE.SUCCESS]);
  });

  /**
   * The deviation from SBI's own table, pinned so it cannot be "corrected" back.
   * SBI calls 08, 94 and 98 GAGAL; all three are cases where it is reporting
   * that it does not know, and releasing a reservation on those risks paying a
   * recipient twice.
   */
  it('holds exactly the four codes whose outcome is unknown', () => {
    const pending = Object.values(SBI_RESPONSE_CODE).filter(
      (code) => sbiMapperResponseCode(code) === TransactionStatusEnum.PENDING,
    );

    expect(pending.sort()).toEqual(['02', '08', '94', '98']);
  });

  it('never returns a status that is terminal-but-not-failed', () => {
    // SBI has no concept of an expired or cancelled top-up, so nothing may map
    // there - a wrong terminal status strands the reservation instead.
    for (const code of Object.values(SBI_RESPONSE_CODE)) {
      expect(sbiMapperResponseCode(code)).not.toBe(
        TransactionStatusEnum.EXPIRED,
      );
      expect(sbiMapperResponseCode(code)).not.toBe(
        TransactionStatusEnum.CANCELLED,
      );
    }
  });

  it('leaves an unrecognised code unresolved rather than failed', () => {
    // 405-407 were appended to a two-digit scheme, so more will come.
    for (const unknown of ['01', '13', '408', '999', '', 'XX']) {
      expect(sbiMapperResponseCode(unknown)).toBe(
        TransactionStatusEnum.PENDING,
      );
    }
  });

  it('classifies a refund as a reversal, not just a failure', () => {
    expect(SBI_REVERSAL_CODES).toContain(SBI_RESPONSE_CODE.REFUNDED);
    // Right while the row is still PENDING; the reversal case has no path yet.
    expect(sbiMapperResponseCode(SBI_RESPONSE_CODE.REFUNDED)).toBe(
      TransactionStatusEnum.FAILED,
    );
  });

  it('keeps integration faults inside the failed set', () => {
    // They release the reservation safely - nothing moved - but they are our
    // fault, not the payout's, so they must not be reported to a merchant as a
    // rejected transfer.
    for (const code of SBI_INTEGRATION_FAULT_CODES) {
      expect(sbiMapperResponseCode(code)).toBe(TransactionStatusEnum.FAILED);
    }
  });
});

/**
 * The replies below are **verbatim**, each from a different source, because the
 * separator around `RC:` is spelled three different ways across SBI's own
 * material. A regex written against any single one of them breaks on the others.
 */
describe('sbiMapperReply', () => {
  it('reads RC with spaces either side (Postman collection)', () => {
    const reply =
      'TRX T1.089652137194 GAGAL. MSG:  Saldo tidak cukup . RC : 96 ';

    expect(sbiMapperReply(reply)).toEqual({
      status: TransactionStatusEnum.FAILED,
      responseCode: '96',
      integrationFault: true,
    });
  });

  it('reads RC followed immediately by a period (technical document p. 10)', () => {
    const reply =
      'GAGAL, RC:14. TRX TP15.082236929165 KET:Nomor tujuan salah. SALDO:641093543 REFID:703674211.';

    expect(sbiMapperReply(reply)).toEqual({
      status: TransactionStatusEnum.FAILED,
      responseCode: '14',
      integrationFault: false,
    });
  });

  it('reads RC with a space before the period (live reply)', () => {
    const reply = 'GAGAL, RC:91 .TRX DANAD.0895393712855 KET:Invalid mitra. #4';

    expect(sbiMapperReply(reply)).toEqual({
      status: TransactionStatusEnum.FAILED,
      responseCode: '91',
      integrationFault: true,
    });
  });

  it('reads a three-digit code whole', () => {
    // `40` is not a code at all, so a greedy two-digit match would fall through
    // to the PENDING default and hold a reservation that should be released.
    expect(sbiMapperReply('GAGAL, RC:405. TRX').responseCode).toBe('405');
    expect(sbiMapperReply('GAGAL, RC:407. TRX').status).toBe(
      TransactionStatusEnum.FAILED,
    );
  });

  it('takes a success from the keyword, since success carries no RC', () => {
    const reply =
      'TRX T25.0895352090205 SUKSES, HRG:24493 SN:R240814.1900.210036. SALDO:640555995 REFID:703674299.';

    expect(sbiMapperReply(reply)).toEqual({
      status: TransactionStatusEnum.SUCCESS,
      responseCode: null,
      integrationFault: false,
    });
  });

  it('prefers the code over the keyword when both are present', () => {
    // A pending reply that still contains the word SUKSES somewhere must not be
    // read as settled.
    expect(sbiMapperReply('SUKSES ... RC:02').status).toBe(
      TransactionStatusEnum.PENDING,
    );
  });

  /**
   * The defensive half. None of these say whether the wallet was credited, so
   * none of them may release the merchant's reservation.
   */
  it.each([
    ['an empty body', ''],
    ['a bare GAGAL with no code', 'GAGAL, TRX DANAD.0895393712855'],
    ['a proxy error page', '<html><body>502 Bad Gateway</body></html>'],
    ['a line cut off mid-sentence', 'TRX DANAD.0895393712855 SUK'],
    ['an unknown code', 'GAGAL, RC:77. TRX'],
  ])('holds the reservation on %s', (_label, reply) => {
    expect(sbiMapperReply(reply).status).toBe(TransactionStatusEnum.PENDING);
  });

  it('survives a null-ish body without throwing', () => {
    expect(sbiMapperReply(undefined as unknown as string).status).toBe(
      TransactionStatusEnum.PENDING,
    );
  });
});

describe('parseSbiReplyFields', () => {
  /**
   * The case that rules out every simpler parser. `SN: R240814.1900.210036.`
   * has a space after the colon, two periods inside the value, and a period
   * terminating it - so a value runs to the next *label*, not to the next
   * punctuation mark. Doc p. 10.
   */
  it('reads a serial that contains periods of its own', () => {
    const fields = parseSbiReplyFields(
      'TRX T25.0895352090205 SUKSES, HRG:24493 SN: R240814.1900.210036. SALDO:640555995 REFID:703674299.',
    );

    expect(fields[SBI_REPLY_FIELD.SERIAL]).toBe('R240814.1900.210036');
    expect(fields[SBI_REPLY_FIELD.PRICE]).toBe('24493');
    expect(fields[SBI_REPLY_FIELD.BALANCE]).toBe('640555995');
    expect(fields[SBI_REPLY_FIELD.REF_ID]).toBe('703674299');
  });

  it('reads a serial with no space and no inner periods', () => {
    // Postman, TOPUP SUKSES - the same fields written the other way.
    const fields = parseSbiReplyFields(
      'TRX T1.089652137194 SUKSES, HRG:2000 SN:2406070152923229 REFID:id-plangg1.',
    );

    expect(fields[SBI_REPLY_FIELD.SERIAL]).toBe('2406070152923229');
    expect(fields[SBI_REPLY_FIELD.REF_ID]).toBe('id-plangg1');
  });

  it('reads the free-text reason on a failure', () => {
    const fields = parseSbiReplyFields(
      'GAGAL, RC:91 .TRX DANAD.0895393712855 KET:Invalid mitra. #4',
    );

    expect(fields[SBI_REPLY_FIELD.DESCRIPTION]).toBe('Invalid mitra. #4');
  });

  it('reads MSG as well as KET, since SBI uses both', () => {
    const fields = parseSbiReplyFields(
      'TRX T1.089652137194 GAGAL. MSG:  Saldo tidak cukup . RC : 96 ',
    );

    expect(fields[SBI_REPLY_FIELD.MESSAGE]).toBe('Saldo tidak cukup');
  });

  it('upper-cases Serverid, which SBI spells three ways', () => {
    const fields = parseSbiReplyFields(
      'SUKSES BAYAR TAGIHAN PLNPASC IDPEL:524030445147 @DATA: Nama:SUTARTO/Total:Rp32981/Serverid:2407171036369425. HRG:32831 SALDO:83695 REFID:hgf565.',
    );

    expect(fields[SBI_REPLY_FIELD.SERVER_ID]).toBe('2407171036369425');
    expect(fields[SBI_REPLY_FIELD.CUSTOMER_ID]).toBe('524030445147');
  });

  it('returns nothing for a reply with no labels', () => {
    expect(parseSbiReplyFields('-283695')).toEqual({});
    expect(parseSbiReplyFields('')).toEqual({});
    expect(parseSbiReplyFields(undefined as unknown as string)).toEqual({});
  });
});

describe('parseSbiInteger', () => {
  it('reads a negative balance, which SBI genuinely returns', () => {
    expect(parseSbiInteger('-283695')).toBe(-283695);
    expect(parseSbiInteger(' 640555995 ')).toBe(640555995);
  });

  it('gives null rather than zero for anything unreadable', () => {
    // Zero would read as "no float left", which is what causes RC:96 - so a
    // pre-flight balance check would refuse every payout on a parse failure.
    for (const bad of [
      undefined,
      '',
      'GAGAL, RC:93',
      '1.5',
      '1,000',
      'Rp2000',
    ]) {
      expect(parseSbiInteger(bad)).toBeNull();
    }
  });
});
