package com.pkce.authserver.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import javax.sql.DataSource;
import java.time.LocalDateTime;
import java.time.ZoneId;

/**
 * Records one step of a Google sign-up/login attempt into SuperMeBE's shared
 * registration_event_log table (see RegistrationEventLog's class comment). Never throws, so a
 * problem recording a step can never block the actual sign-in/registration request.
 *
 * Deliberately plain JDBC via JdbcTemplate, not JPA/Hibernate, and deliberately not
 * @Transactional - same reasoning as SuperMeBE's own RegistrationEventLogService: a
 * JdbcTemplate.update() failure throws immediately at the call site, caught by the try/catch
 * below with nothing left pending, unlike a Hibernate-managed write whose failure only surfaces
 * at commit-time flush (after any try/catch around the call already returned normally) - the
 * gap that let a logging failure mark the caller's whole transaction rollback-only. No
 * REQUIRES_NEW, no second connection, nothing to self-deadlock with a caller already holding a
 * lock on the row being registered.
 */
@Service
@Slf4j
public class RegistrationEventLogService {

    private static final String SOURCE = "GOOGLE_OAUTH";
    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    private final JdbcTemplate jdbc;

    public RegistrationEventLogService(@Qualifier("dataSource") DataSource dataSource) {
        this.jdbc = new JdbcTemplate(dataSource);
    }

    public void record(String identifier, String step, boolean success, String message, String payload) {
        if (!StringUtils.hasText(identifier)) {
            return;
        }
        try {
            jdbc.update(
                    "INSERT INTO registration_event_log (identifier, source, step, success, message, payload, created_at) "
                            + "VALUES (?, ?, ?, ?, ?, ?, ?)",
                    identifier, SOURCE, step, success, message, payload, LocalDateTime.now(IST));
        } catch (Exception e) {
            log.warn("[registrationEvent] identifier='{}' step={} could not be recorded: {}",
                    identifier, step, e.getMessage());
        }
    }
}
