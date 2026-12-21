// Backend milestones and signup screen numbers are different.
const steps = {
  OTP_SENT: [2, 0.2],
  OTP_VERIFIED: [4, 2],
  REGISTERED_WITHOUT_PET: [5, 4],
  PET_SELECTED: [6, 5],
  UNLOCK_POTENTIAL_DONE: [7, null]
} as const;

export function registrationStep(status: unknown) {
  return typeof status === 'string' && Object.prototype.hasOwnProperty.call(steps, status)
    ? steps[status as keyof typeof steps] : undefined;
}

export function loginUser<T extends { registrationStatus?: string; onboardingStep?: number }>(
  user: T, status: unknown
): T {
  const value = typeof status === 'string' ? status : user?.registrationStatus;
  const step = registrationStep(value);
  if (!user || !step) return user;
  return { ...user, registrationStatus: value, onboardingStep: step[0] };
}
