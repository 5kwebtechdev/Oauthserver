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
import java.util.function.Supplier;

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

    @Transactional(readOnly = true)
    public Optional<RegistrationStatus> currentStatus(String email) {
        return repository.findByEmail(normalize(email)).map(RegistrationProgress::getStatus);
    }

    /**
     * True once this email has completed the whole flow. For an email with no progress row at all
     * (an account created before this table existed, or through a path - e.g. Google sign-up - that
     * never called send-otp/verify-otp), {@code legacyFallback} decides based on whatever that
     * caller already knows about the User row itself.
     */
    @Transactional(readOnly = true)
    public boolean isFullyDone(String email, Supplier<Boolean> legacyFallback) {
        Optional<RegistrationStatus> status = currentStatus(email);
        if (status.isPresent()) {
            return status.get() == RegistrationStatus.UNLOCK_POTENTIAL_DONE;
        }
        return legacyFallback.get();
    }
}
