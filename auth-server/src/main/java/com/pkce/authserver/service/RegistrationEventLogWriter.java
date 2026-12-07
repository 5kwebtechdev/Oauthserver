package com.pkce.authserver.service;

import com.pkce.authserver.repository.RegistrationEventLogRepository;
import com.pkce.authserver.superme.model.RegistrationEventLog;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.ZoneId;

/**
 * The actual write behind {@link RegistrationEventLogService#record}, split into its own bean so
 * the facade's try/catch sits outside this method's @Transactional proxy boundary: if the insert
 * fails, Hibernate marks a REQUIRES_NEW transaction's resources rollback-only at the JDBC/session
 * level regardless of whether the Java exception is caught, so a try/catch inside this same method
 * would not stop the proxy's subsequent commit from throwing UnexpectedRollbackException into
 * whatever called record() - e.g. a future call from inside UserRegistrationService.register()'s
 * own @Transactional method. Splitting this out avoids that trap entirely.
 */
@Component
@RequiredArgsConstructor
class RegistrationEventLogWriter {

    // This JVM's default zone is UTC while SuperMeBE's own rows use LocalDateTime.now() in its
    // JVM's IST default - explicit here so both services' rows land in the same wall-clock
    // timezone and sort correctly together (confirmed live: without this, a Google step from
    // 20:56 IST stored as 15:26 and sorted behind backend_otp rows from 20:54 IST in a
    // "ORDER BY created_at DESC" query, even though the Google step happened two minutes later).
    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    private final RegistrationEventLogRepository repository;

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    void write(String identifier, String source, String step, boolean success, String message, String payload) {
        repository.save(RegistrationEventLog.builder()
                .identifier(identifier)
                .source(source)
                .step(step)
                .success(success)
                .message(message)
                .payload(payload)
                .createdAt(LocalDateTime.now(IST))
                .build());
    }
}
