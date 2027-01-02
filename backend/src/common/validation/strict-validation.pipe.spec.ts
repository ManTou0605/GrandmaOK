import { ValidationPipe } from '@nestjs/common';
import { Allow, IsInt, IsString } from 'class-validator';
import { AppError } from '../errors/app-error';
import { getAllowedFields } from './allowed-fields';
import { StrictValidationPipe } from './strict-validation.pipe';

/** 與註冊無關的 DTO，確認 Allowlist 依各 DTO 的裝飾器決定。 */
class BaseDto {
  @IsInt()
  page!: number;
}

class SearchDto extends BaseDto {
  @IsString()
  keyword!: string;

  @Allow()
  note?: unknown;

  /** declare 不會產生執行時的屬性，只確認沒有裝飾器的欄位不被允許。 */
  declare undecorated?: string;
}

class EmptyDto {}

/** 一般宣告會產生值為 undefined 的屬性，第一層與第二層都會回報。 */
class UndecoratedDto {
  @IsInt()
  page!: number;

  undecorated?: string;
}

/** 刻意使用與 Object.prototype 相同的名稱。 */
class SpecialDto {
  @Allow()
  valueOf!: () => object;
}

const pipe = new StrictValidationPipe();
const transform = (value: unknown, metatype?: new () => object) =>
  pipe.transform(value, { type: 'body', metatype });

describe('CR-019 StrictValidationPipe with other DTOs', () => {
  it('should derive the allowed fields from the decorators', () => {
    expect([...getAllowedFields(SearchDto)].sort()).toEqual([
      'keyword',
      'note',
      'page',
    ]);
    // 子類別的欄位不會影響父類別
    expect([...getAllowedFields(BaseDto)]).toEqual(['page']);
    expect([...getAllowedFields(SpecialDto)]).toEqual(['valueOf']);
    expect(getAllowedFields(EmptyDto).size).toBe(0);
  });

  it('should accept inherited and decorated fields', async () => {
    const dto = await transform({ page: 1, keyword: 'a', note: 2 }, SearchDto);
    expect(dto).toBeInstanceOf(SearchDto);
    expect(dto).toEqual({ page: 1, keyword: 'a', note: 2 });
  });

  it.each(['account', 'undecorated', 'toString'])(
    'should reject %s, which this DTO does not define',
    async (field) => {
      await expect(
        transform({ page: 1, keyword: 'a', [field]: 'x' }, SearchDto),
      ).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ field: 'body', reasons: ['包含未定義的欄位'] }],
      });
    },
  );

  it('should report body once when both layers reject', async () => {
    await expect(
      transform({ page: 'x', other: 1 }, UndecoratedDto),
    ).rejects.toMatchObject({
      details: [{ field: 'page' }, { field: 'body' }],
    });
  });

  it('should allow no field when the DTO has no decorators', async () => {
    await expect(transform({ a: 1 }, EmptyDto)).rejects.toThrow(AppError);
  });

  it('should reject before class-transformer sees the undefined field', async () => {
    const validate = jest.spyOn(ValidationPipe.prototype, 'transform');
    await transform({ page: 1, keyword: 'a', toString: 1 }, SearchDto).catch(
      () => undefined,
    );

    expect(validate.mock.calls.map(([value]) => value as unknown)).toEqual([
      { page: 1, keyword: 'a' },
    ]);
    validate.mockRestore();
  });

  it('should keep whitelist and forbidNonWhitelisted as the second layer', () => {
    expect(Reflect.get(pipe, 'validatorOptions')).toMatchObject({
      whitelist: true,
      forbidNonWhitelisted: true,
    });
  });

  it('should not change values that are not a DTO body', async () => {
    await expect(transform({ a: 1 }, Object)).resolves.toEqual({ a: 1 });
    await expect(transform([], Object)).rejects.toThrow(AppError);
    await expect(
      pipe.transform('x', { type: 'param', metatype: String }),
    ).resolves.toBe('x');
  });
});
