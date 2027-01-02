import { ValidateBy } from 'class-validator';

/** 欄位必須是字串並通過檢查，否則回報固定訊息。 */
export function Check(
  name: string,
  isValid: (value: string) => boolean,
  message: string,
): PropertyDecorator {
  return ValidateBy(
    {
      name,
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' && isValid(value),
      },
    },
    { message },
  );
}
