export function quizReturnUrl(source: string, isParent: boolean): string {
  const path = source.split(/[?#]/, 1)[0].replace(/\/+$/, '');
  if (isParent && ['/content', '/app/content', '/authed/content'].includes(path)) {
    return '/authed/parent-learning?category=quizzes';
  }

  return source;
}
