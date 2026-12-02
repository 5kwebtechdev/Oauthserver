import { usernameLengthError } from './username-length';

export type UsernameRuleError =
  | 'usernameMinLength' | 'usernameMaxLength' | 'usernameSpaces'
  | 'usernameUppercase' | 'usernameInvalidCharacters'
  | 'usernameStartsWithUnderscore' | 'usernameMissingLetter'
  | 'usernameReserved' | 'usernameProfanity' | 'usernameLooksLikeRealName';

const RESERVED = new Set([
  'admin', 'support', 'help', 'moderator', 'mod', 'team', 'staff', 'official',
  'verified', 'superme', 'supermeofficial', 'settings', 'profile', 'home',
  'notifications', 'feed', 'about', 'privacy', 'terms', 'habits', 'goals',
  'rewards', 'leaderboard', 'friends', 'messages', 'activity', 'progress',
  'dashboard', 'stats', 'achievements', 'calendar', 'tutors', 'pets',
  'gamification', 'challenges', 'community', 'discover', 'academy',
  'learnings', 'tasks', 'badges', 'coins', 'parents', 'abuse', 'report',
  'spam', 'fake', 'scam', 'phishing', 'bot', 'superme_official', 'supermeapp',
  'super_me', 'superme_team', 'superme_help'
]);

// This client-side list is immediate feedback, not the authoritative safety
// database. The registration/profile API must enforce the current full list.
const INAPPROPRIATE_TERMS = [
  'fuck', 'shit', 'bitch', 'cunt', 'dick', 'pussy', 'asshole',
  'chutiya', 'madarchod', 'bhenchod', 'behenchod', 'bhosdike', 'randi'
];

export const USERNAME_RULE_MESSAGES: Record<UsernameRuleError, string> = {
  usernameMinLength: 'Username must be at least 3 characters.',
  usernameMaxLength: 'Username cannot exceed 10 characters.',
  usernameSpaces: "Spaces aren't allowed. Use _ instead",
  usernameUppercase: 'Only lowercase letters allowed',
  usernameInvalidCharacters: 'Only lowercase letters, numbers, underscores, and emojis are allowed.',
  usernameStartsWithUnderscore: 'Username cannot start with an underscore.',
  usernameMissingLetter: 'Username must include at least one letter.',
  usernameReserved: 'This username is reserved. Choose another.',
  usernameProfanity: 'This username contains inappropriate language. Choose another.',
  usernameLooksLikeRealName: 'This looks like a real name. Try a nickname for privacy.'
};

const emojiCharacter = String.raw`(?!\p{Regional_Indicator}|\p{Emoji_Modifier})(?:\p{Emoji_Modifier_Base}\uFE0F?\p{Emoji_Modifier}|\p{Emoji_Presentation}\uFE0F?|\p{Emoji}\uFE0F)`;
const usernameEmoji = new RegExp(
  String.raw`[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|\u{1F3F4}[\u{E0061}-\u{E007A}]+\u{E007F}|${emojiCharacter}(?:\u200D${emojiCharacter})*`,
  'gu'
);

export function usernameRuleError(value: string, fullName = ''): UsernameRuleError | null {
  if (!value) return null;
  if (/\s/.test(value)) return 'usernameSpaces';
  if (/[A-Z]/.test(value)) return 'usernameUppercase';
  // Count each emoji sequence once. Input whitespace has already been rejected.
  const countedValue = value.replace(usernameEmoji, ' ');
  const lengthError = usernameLengthError(countedValue);
  if (lengthError) return lengthError;
  if (!/^[a-z0-9_ ]+$/.test(countedValue)) return 'usernameInvalidCharacters';
  if (value.startsWith('_')) return 'usernameStartsWithUnderscore';
  const identifier = countedValue.replace(/ /g, '');
  if (!/[a-z]/.test(identifier)) return 'usernameMissingLetter';
  const letters = identifier.replace(/[0-9_]/g, '');
  if (INAPPROPRIATE_TERMS.some(term => letters.includes(term))) return 'usernameProfanity';
  if (RESERVED.has(identifier) || RESERVED.has(identifier.replace(/_/g, ''))) return 'usernameReserved';

  const nameParts = fullName.toLowerCase().split(/[^a-z]+/).filter(part => part.length >= 3);
  if (nameParts.length && (letters === nameParts.join('') || nameParts.some(part => letters === part))) {
    return 'usernameLooksLikeRealName';
  }
  return null;
}
