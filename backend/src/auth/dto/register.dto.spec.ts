import { AppError } from '../../common/errors/app-error';
import { StrictValidationPipe } from '../../common/validation/strict-validation.pipe';
import { RegisterDto } from './register.dto';

const VALID = {
  account: 'player@example.test',
  password: 'correct horse battery',
  name: '王小明',
};
const pipe = new StrictValidationPipe();

const validate = (body: unknown) =>
  pipe.transform(body, {
    type: 'body',
    metatype: RegisterDto,
  }) as Promise<RegisterDto>;

/** 回傳不合法的欄位名稱；合法時回傳空陣列。 */
async function findInvalidFields(body: unknown): Promise<string[]> {
  try {
    await validate(body);
    return [];
  } catch (error) {
    if (error instanceof AppError && error.code === 'VALIDATION_ERROR') {
      return (error.details ?? []).map((detail) => detail.field);
    }
    throw error;
  }
}

describe('RegisterDto', () => {
  it('U9 should normalize the account', async () => {
    const dto = await validate({
      ...VALID,
      account: ' \tPlayer@Example.TEST\n',
    });

    expect(dto).toBeInstanceOf(RegisterDto);
    expect(dto.account).toBe('player@example.test');
  });

  it('U9 should not merge Gmail aliases', async () => {
    const dto = await validate({ ...VALID, account: 'a.b+c@gmail.com' });
    expect(dto.account).toBe('a.b+c@gmail.com');
  });

  it.each([
    ['Kelvin sign', '\u212Aelvin@example.test'],
    ['Kelvin sign in the domain', 'a@\u212A.test'],
    ['full-width letter', 'ａ@example.test'],
    ['Chinese domain', 'player@匹克球.台灣'],
    ['dotted capital I', '\u0130@example.test'],
    ['space inside', 'play er@example.test'],
    ['zero-width space', 'player\u200b@example.test'],
    ['NUL', 'player\u0000@example.test'],
    ['no domain', 'player'],
    ['empty', ''],
    ['only spaces', '   '],
  ])('U9 should reject an account with %s', async (_name, account) => {
    expect(await findInvalidFields({ ...VALID, account })).toEqual(['account']);
  });

  it('U9 should accept at most 254 characters', async () => {
    const labels = `${'b'.repeat(63)}.${'c'.repeat(63)}`;
    const create = (length: number) => {
      const start = `${'a'.repeat(60)}@${labels}.`;
      return `${start}${'d'.repeat(length - start.length - 5)}.test`;
    };

    expect(create(254)).toHaveLength(254);
    expect(await findInvalidFields({ ...VALID, account: create(254) })).toEqual(
      [],
    );
    expect(await findInvalidFields({ ...VALID, account: create(255) })).toEqual(
      ['account'],
    );
  });

  it('U14 should not change the password', async () => {
    const password = '  Cre\u0300me  brulee ';
    expect((await validate({ ...VALID, password })).password).toBe(password);
  });

  it.each([
    ['7 characters', 'abcdefg'],
    ['7 emoji', '🏓'.repeat(7)],
    ['129 characters', 'x'.repeat(129)],
    ['a lone surrogate', 'password\ud83c'],
  ])('U12 U13 should reject a password with %s', async (_name, password) => {
    expect(await findInvalidFields({ ...VALID, password })).toEqual([
      'password',
    ]);
  });

  it('should trim the name and count code points', async () => {
    const name = '🏓'.repeat(100);
    expect((await validate({ ...VALID, name: `  ${name}\n` })).name).toBe(name);
  });

  it.each([
    ['empty', ''],
    ['only spaces', ' \u3000 '],
    ['101 emoji', '🏓'.repeat(101)],
    ['NUL', '王\u0000明'],
    ['a newline', '王\n明'],
    ['a C1 control', '王\u0085明'],
    ['a lone surrogate', '王\udfd3'],
  ])('should reject a name with %s', async (_name, name) => {
    expect(await findInvalidFields({ ...VALID, name })).toEqual(['name']);
  });

  it.each([
    ['role', 'ADMIN'],
    ['roles', ['ADMIN']],
    ['roleId', '1'],
    ['status', 'ACTIVE'],
    ['memberId', '1'],
    ['constructor', {}],
  ])('should reject the undefined field %s', async (key, value) => {
    expect(await findInvalidFields({ ...VALID, [key]: value })).toEqual([
      'body',
    ]);
  });

  it('should reject a __proto__ field sent as JSON', async () => {
    const json = JSON.stringify(VALID).replace(
      '{',
      '{"__proto__":{"role":"ADMIN"},',
    );
    expect(await findInvalidFields(JSON.parse(json))).toEqual(['body']);
  });

  describe('CR-019 raw field allowlist', () => {
    // 所有物件都會繼承的名稱，不需要逐一列入程式
    const inherited = Object.getOwnPropertyNames(Object.prototype);

    /** __proto__ 只有經過 JSON.parse 才會成為一般欄位。 */
    const withField = (field: string, value: unknown = 'x'): unknown =>
      JSON.parse(
        JSON.stringify(VALID).replace(
          '{',
          `{${JSON.stringify(field)}:${JSON.stringify(value)},`,
        ),
      );

    it.each([
      ...inherited,
      'prototype',
      'unknownField',
      'passwordHash',
      'Account',
      'account ',
      '',
      '0',
    ])('should reject "%s" before the transformation', async (field) => {
      for (const value of ['x', null, {}, []]) {
        expect(await findInvalidFields(withField(field, value))).toEqual([
          'body',
        ]);
      }
    });

    it('should still report every invalid field together', async () => {
      const body = {
        ...(withField('toString') as object),
        name: '',
        account: 1,
      };
      expect(await findInvalidFields(body)).toEqual([
        'account',
        'name',
        'body',
      ]);
    });

    it('should report several undefined fields once', async () => {
      expect(
        await findInvalidFields({ ...VALID, valueOf: 1, role: 1, other: 1 }),
      ).toEqual(['body']);
    });
  });

  it('CR-008 should not expose field names or values from the input', async () => {
    const secret = 'FAKE_SECRET';
    const error: unknown = await validate({
      account: secret,
      password: secret.slice(0, 5),
      name: `${secret}\u0000`,
      [secret]: secret,
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).details).toHaveLength(4);
    expect(JSON.stringify(error) + String(error)).not.toContain(secret);
  });

  it('should report one clear reason for each missing field', async () => {
    const error: unknown = await validate({}).catch(
      (caught: unknown) => caught,
    );

    expect((error as AppError).details).toEqual([
      {
        field: 'account',
        reasons: ['帳號須為有效的 Email，且不可含空白或非 ASCII 字元'],
      },
      { field: 'password', reasons: ['密碼長度須為 8 至 128 個字元'] },
      { field: 'name', reasons: ['姓名長度須為 1 至 100 個字元'] },
    ]);
  });

  it.each([
    ['missing fields', {}, ['account', 'password', 'name']],
    ['no body', undefined, ['account', 'password', 'name']],
    ['null', null, ['account', 'password', 'name']],
    ['an array', [VALID], ['body']],
    [
      'wrong types',
      { account: 1, password: ['correct horse'], name: { a: 1 } },
      ['account', 'password', 'name'],
    ],
  ])('should reject %s', async (_name, body, fields) => {
    expect((await findInvalidFields(body)).sort()).toEqual(fields.sort());
  });
});
