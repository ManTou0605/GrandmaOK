import argon2 from 'argon2';
import { AppError } from '../../common/errors/app-error';
import { HashQueue } from './hash-queue';
import { PasswordService } from './password.service';

const ACCOUNT = 'player@example.test';
const PASSWORD = 'correct horse battery';

describe('PasswordService', () => {
  let service: PasswordService;

  beforeEach(() => {
    service = new PasswordService(
      new HashQueue({ maxConcurrency: 4, maxQueue: 50, queueTimeoutMs: 5000 }),
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('U6 should use the approved Argon2id parameters and a random salt', async () => {
    const [first, second] = await Promise.all([
      service.hash(PASSWORD),
      service.hash(PASSWORD),
    ]);

    expect(first).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(first).not.toBe(second);
    await expect(service.verify(first, PASSWORD)).resolves.toBe(true);
    await expect(service.verify(second, PASSWORD)).resolves.toBe(true);
    await expect(service.verify(first, `${PASSWORD}!`)).resolves.toBe(false);
  });

  it('U7 should treat NFC and NFD as the same password', async () => {
    const nfc = 'Crème-brûlée'.normalize('NFC');
    const nfd = nfc.normalize('NFD');
    expect(nfd).not.toBe(nfc);

    await expect(service.verify(await service.hash(nfc), nfd)).resolves.toBe(
      true,
    );
    await expect(service.verify(await service.hash(nfd), nfc)).resolves.toBe(
      true,
    );
  });

  it('U14 should keep leading and trailing spaces', async () => {
    const hash = await service.hash(` ${PASSWORD} `);

    await expect(service.verify(hash, ` ${PASSWORD} `)).resolves.toBe(true);
    await expect(service.verify(hash, PASSWORD)).resolves.toBe(false);
  });

  it.each(['12345678', 'password1', 'Password123', 'QWERTY123', '1q2w3e4r'])(
    'U8 should reject the common password %s',
    (password) => {
      expect(() => service.assertNotWeak(password, ACCOUNT)).toThrow(
        new AppError('VALIDATION_ERROR'),
      );
    },
  );

  it('U8 should reject a password equal to the account', () => {
    for (const password of [ACCOUNT, ACCOUNT.toUpperCase()]) {
      expect(() => service.assertNotWeak(password, ACCOUNT)).toThrow(AppError);
    }
  });

  it('U8 should not require any character combination', () => {
    for (const password of [PASSWORD, '阿嬤愛打匹克球喔', 'zmvkqpwjxe']) {
      expect(() => service.assertNotWeak(password, ACCOUNT)).not.toThrow();
    }
  });

  describe.each([
    ['U12 ASCII', 'a'],
    ['U13 Chinese', '球'],
    ['U13 emoji', '🏓'],
    ['U13 decomposed', 'e\u0301'],
  ])('%s length', (_name, character) => {
    it.each([
      [7, false],
      [8, true],
      [128, true],
      [129, false],
    ])('%i characters: %p', (length, expected) => {
      const password = character.repeat(length);
      expect(PasswordService.hasValidLength(password)).toBe(expected);
    });
  });

  it('U13 should reject lone surrogates', () => {
    for (const value of ['\ud83c', '\udfd3', '\udfd3\ud83c']) {
      expect(PasswordService.isWellFormed(`password${value}`)).toBe(false);
    }
    expect(PasswordService.isWellFormed('password🏓')).toBe(true);
  });

  it('should not hash an input that can never be a valid password', async () => {
    const hash = await service.hash(PASSWORD);
    const verify = jest.spyOn(argon2, 'verify');

    for (const value of ['short', 'x'.repeat(129), 'password\ud83c']) {
      await expect(service.verify(hash, value)).resolves.toBe(false);
    }
    expect(verify).not.toHaveBeenCalled();
  });
});
