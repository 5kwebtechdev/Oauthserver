package com.pkce.authserver.entity;

/**
 * Tracks a SuperMeApp signup's progress across the whole registration flow, independent of
 * User.onboardingStep (which exists for a different purpose and should not be read for this).
 * Ordered: each later value is a strict superset of what the one before it guarantees.
 */
public enum RegistrationStatus {
    OTP_SENT,
    OTP_VERIFIED,
    REGISTERED_WITHOUT_PET,
    PET_SELECTED,
    UNLOCK_POTENTIAL_DONE
}
