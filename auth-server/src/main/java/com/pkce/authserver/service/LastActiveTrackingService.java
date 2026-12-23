package com.pkce.authserver.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

import javax.sql.DataSource;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Updates SuperMeBE's user_activity.last_active_time the moment this server issues an access or
 * refresh token for a SuperMeApp user (login, refresh_token grant, or the direct registration
 * issuance in TokenIssuanceService) - every path a client actually gets a usable token from,
 * whether or not that client ever calls an authenticated SuperMeBE endpoint afterwards.
 *
 * Deliberately a plain JDBC UPDATE against the shared superapp_db, not a JPA write through
 * SupermeUserRepository/User: this server only reads that entity graph (see SupermeUserRepository's
 * own comment on why User maps so many secondary tables), and a single UPDATE is the smallest
 * possible write - no need to load/manage a whole User aggregate just to touch one column.
 *
 * In-memory per-identifier throttle BEFORE touching the DB, same shape and reasoning as
 * SuperMeBE's own LastActiveService: a token can be requested repeatedly in a short window (token
 * refresh retries, multiple app instances for the same account), and running even a no-op UPDATE
 * on every one of those still claims a pooled DB connection - the exact burst pattern that caused
 * SuperMeBE's prod HikariCP exhaustion (see LastActiveService's Javadoc for that incident). This
 * walks away before ever reaching the pool for the 2nd..Nth call in a burst.
 */
@Slf4j
@Service
public class LastActiveTrackingService {

    private static final long THROTTLE_MILLIS = 60_000;
    // SuperMeBE's own last_active_time write stamps in IST, not server-default UTC (see its
    // LastActiveService / Article/Course/Challenge @PrePersist fixes) - this must match, or the
    // same column gets two different clocks depending on which write path touched it last.
    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    private final SupermeUserLookup userLookup;
    private final JdbcTemplate jdbcTemplate;
    private final Map<String, Long> lastUpdateMillis = new ConcurrentHashMap<>();

    public LastActiveTrackingService(SupermeUserLookup userLookup, DataSource dataSource) {
        this.userLookup = userLookup;
        this.jdbcTemplate = new JdbcTemplate(dataSource);
    }

    /** @param identifier the token's principal name - a SuperMeApp user's email or phone, or an admin's. */
    @Async
    public void touch(String identifier) {
        if (identifier == null || identifier.isBlank()) {
            return;
        }
        long now = System.currentTimeMillis();
        Long last = lastUpdateMillis.get(identifier);
        if (last != null && now - last < THROTTLE_MILLIS) {
            return;
        }
        // Optimistic: claim this slot before the DB call, same reasoning as LastActiveService -
        // a race lets through at most one extra write, harmless since the write is idempotent.
        lastUpdateMillis.put(identifier, now);
        try {
            userLookup.findByIdentifier(identifier).ifPresent(user -> {
                LocalDateTime nowTime = LocalDateTime.now(IST);
                LocalDateTime threshold = nowTime.minusSeconds(60);
                jdbcTemplate.update(
                        "UPDATE user_activity SET last_active_time = ? WHERE user_id = ? AND (last_active_time IS NULL OR last_active_time < ?)",
                        nowTime, user.getId(), threshold);
            });
        } catch (Exception e) {
            // Admin-client logins resolve to no SuperMeBE user at all (findByIdentifier returns
            // empty, handled above with no error) - this catch is only for a genuine DB failure,
            // and a token must still be handed back to the caller either way.
            log.debug("Failed to update last_active_time for {}: {}", identifier, e.getMessage());
        }
    }
}
