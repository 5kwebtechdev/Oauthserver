package com.pkce.authserver.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

/**
 * Records one step of a Google sign-up/login attempt into SuperMeBE's shared
 * registration_event_log table (see RegistrationEventLog's class comment). Never throws, so a
 * problem recording a step can never block the actual sign-in/registration request.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class RegistrationEventLogService {

    private static final String SOURCE = "GOOGLE_OAUTH";

    private final RegistrationEventLogWriter writer;

    public void record(String identifier, String step, boolean success, String message, String payload) {
        if (!StringUtils.hasText(identifier)) {
            return;
        }
        try {
            writer.write(identifier, SOURCE, step, success, message, payload);
        } catch (Exception e) {
            log.warn("[registrationEvent] identifier='{}' step={} could not be recorded: {}",
                    identifier, step, e.getMessage());
        }
    }
}
