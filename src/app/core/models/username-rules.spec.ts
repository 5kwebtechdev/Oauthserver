import { usernameRuleError } from './username-rules';

describe('username rules shared by onboarding and Edit Profile', () => {
  it('accepts a short lowercase public identifier', () => {
    expect(usernameRuleError('super')).toBeNull();
    expect(usernameRuleError('user_123')).toBeNull();
  });

  it('rejects invalid format and structure with specific errors', () => {
    expect(usernameRuleError('Abc')).toBe('usernameUppercase');
    expect(usernameRuleError('a bc')).toBe('usernameSpaces');
    expect(usernameRuleError('ab!')).toBe('usernameInvalidCharacters');
    expect(usernameRuleError('ab')).toBe('usernameMinLength');
    expect(usernameRuleError('abcdefghijk')).toBe('usernameMaxLength');
    expect(usernameRuleError('_abc')).toBe('usernameStartsWithUnderscore');
    expect(usernameRuleError('123_456')).toBe('usernameMissingLetter');
  });

  it('blocks reserved, obfuscated inappropriate, and real-name identifiers', () => {
    expect(usernameRuleError('superme')).toBe('usernameReserved');
    expect(usernameRuleError('super_me')).toBe('usernameReserved');
    expect(usernameRuleError('f_u_c_k')).toBe('usernameProfanity');
    expect(usernameRuleError('john_23', 'John Smith')).toBe('usernameLooksLikeRealName');
  });

  it('accepts emojis and counts multi-code-point emojis as one character', () => {
    for (const emoji of ['😈', '👩🏽‍💻', '🇮🇳', '1️⃣', '❤️']) {
      expect(usernameRuleError(`abcdefghi${emoji}`)).toBeNull();
      expect(usernameRuleError(`abcdefghij${emoji}`)).toBe('usernameMaxLength');
    }
  });

  it('preserves identifier checks when emojis are present', () => {
    expect(usernameRuleError('ad😈min')).toBe('usernameReserved');
    expect(usernameRuleError('fu😈ck')).toBe('usernameProfanity');
    expect(usernameRuleError('john😈', 'John Smith')).toBe('usernameLooksLikeRealName');
    expect(usernameRuleError('devil\u200D')).toBe('usernameInvalidCharacters');
    expect(usernameRuleError('😈123')).toBe('usernameMissingLetter');
  });
});
