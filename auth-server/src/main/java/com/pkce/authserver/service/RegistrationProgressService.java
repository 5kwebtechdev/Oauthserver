package com.pkce.authserver.service;

import com.pkce.authserver.entity.RegistrationProgress;
import com.pkce.authserver.entity.RegistrationStatus;
import com.pkce.authserver.repository.RegistrationProgressRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.Optional;

/**
 * The single source of truth for where an email is in the signup flow - OTP_SENT, OTP_VERIFIED,
 * REGISTERED_WITHOUT_PET, PET_SELECTED, UNLOCK_POTENTIAL_DONE (see RegistrationStatus) - kept in
 * its own table rather than read off User.onboardingStep, which exists for a different purpose.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class RegistrationProgressService {

    private final RegistrationProgressRepository repository;

    /** Normalizes the same way SupermeOtpService/UserRegistrationService do, so lookups always agree. */
    private static String normalize(String email) {
        return email == null ? null : email.trim().toLowerCase();
    }

    /**
     * Moves this email's status forward to {@code target}. Never moves it backward - a retried or
     * out-of-order call (e.g. register() called twice with the same fields) must not undo progress
     * already recorded. Creates the row if this is the first time this email is seen.
     */
    @Transactional
    public RegistrationStatus advanceTo(String email, RegistrationStatus target) {
        String normalized = normalize(email);
        LocalDateTime now = LocalDateTime.now(java.time.ZoneId.of("Asia/Kolkata"));
        RegistrationProgress progress = repository.findByEmail(normalized).orElseGet(() -> {
            RegistrationProgress created = new RegistrationProgress();
            created.setEmail(normalized);
            created.setCreatedAt(now);
            return created;
        });
        if (progress.getStatus() == null || target.ordinal() > progress.getStatus().ordinal()) {
            progress.setStatus(target);
            progress.setUpdatedAt(now);
            repository.save(progress);
            log.info("Registration progress for {}: -> {}", normalized, target);
        }
        return progress.getStatus();
    }

    /**
     * Force-sets this email's status to {@code target}, overwriting any prior row instead of only
     * moving it forward. Used when a brand-new User is being created for this email (the
     * existingUser == null branch of UserRegistrationService.register()) - a leftover progress row
     * here belongs to a PREVIOUS account that used this email (deleted and the email reused, or a
     * row that otherwise predates this signup), not the new account being created, so advanceTo's
     * "never move backward" rule would incorrectly leave a stale UNLOCK_POTENTIAL_DONE row in
     * place and make isFullyDone() reject this brand-new account's own unlock-potential step.
     */
    @Transactional
    public RegistrationStatus reset(String email, RegistrationStatus target) {
        String normalized = normalize(email);
        LocalDateTime now = LocalDateTime.now(java.time.ZoneId.of("Asia/Kolkata"));
        RegistrationProgress progress = repository.findByEmail(normalized).orElseGet(() -> {
            RegistrationProgress created = new RegistrationProgress();
            created.setEmail(normalized);
            created.setCreatedAt(now);
            return created;
        });
        progress.setStatus(target);
        progress.setUpdatedAt(now);
        repository.save(progress);
        log.info("Registration progress for {} reset to {} (new account created for this email)",
                normalized, target);
        return progress.getStatus();
    }

    @Transactional(readOnly = true)
    public Optional<RegistrationStatus> currentStatus(String email) {
        return repository.findByEmail(normalize(email)).map(RegistrationProgress::getStatus);
    }

    /**
     * True once this email has completed the whole flow. Deliberately does NOT fall back to
     * User.onboardingStep - that field exists for a different purpose and isn't reliably populated
     * (e.g. a User built via its Lombok @Builder without @Builder.Default on that field leaves it
     * null). An email with no progress row at all is instead treated as already fully registered:
     * every new signup going through send-otp always gets one, so a User row with no progress row
     * can only be an account that predates this table or was created through a path that never
     * called send-otp (Google sign-up) - in both cases a real, already-existing account.
     */
    @Transactional(readOnly = true)
    public boolean isFullyDone(String email) {
        return currentStatus(email)
                .map(status -> status == RegistrationStatus.UNLOCK_POTENTIAL_DONE)
                .orElse(true);
    }

    /**
     * {@link #currentStatus} with the same "no row = already fully registered" default as
     * {@link #isFullyDone}, for callers (e.g. login) that want a status to report rather than a
     * yes/no answer.
     */
    @Transactional(readOnly = true)
    public RegistrationStatus currentStatusOrDone(String email) {
        return currentStatus(email).orElse(RegistrationStatus.UNLOCK_POTENTIAL_DONE);
    }
}
