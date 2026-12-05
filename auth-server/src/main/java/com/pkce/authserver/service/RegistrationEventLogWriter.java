package com.pkce.authserver.service;

import com.pkce.authserver.repository.RegistrationEventLogRepository;
import com.pkce.authserver.superme.model.RegistrationEventLog;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;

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
                .createdAt(LocalDateTime.now())
                .build());
    }
}
