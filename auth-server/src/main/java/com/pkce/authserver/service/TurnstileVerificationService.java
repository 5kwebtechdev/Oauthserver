package com.pkce.authserver.service;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.pkce.authserver.config.TurnstileProperties;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

/**
 * Verifies a Cloudflare Turnstile token server-side (the client-side widget alone proves
 * nothing - a bot can just skip rendering it and omit the token, or replay an old one,
 * unless the backend actually checks with Cloudflare). Fails CLOSED (rejects) on a token
 * that doesn't verify or a verification call that errors out after its retries, but fails
 * OPEN (skips enforcement) when no secret key is configured at all - this project ships
 * without one, so this app stays usable out of the box; see ARCHITECTURE.md for how to get
 * a free key and turn real enforcement on.
 *
 * Distinguishes three failure classes (confirmed live in prod logs - real users on Chrome/
 * Android were hitting all three, not just automated test traffic):
 *   - a token Cloudflare evaluated and rejected as expired/already-used ("timeout-or-duplicate")
 *   - a token Cloudflare evaluated and rejected for any other reason (malformed, wrong site key, ...)
 *   - this server's own outbound call to Cloudflare failing before Cloudflare ever saw the token
 * Only the last one is retried - a token Cloudflare has already scored will not pass on a second
 * try, and retrying it risks Cloudflare treating the resubmission as a duplicate in its own right.
 */
@Service
@Slf4j
public class TurnstileVerificationService {

    private static final String VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
    // One retry only (2 attempts total), and only for the connectivity-error path.
    private static final int MAX_ATTEMPTS = 2;

    private final TurnstileProperties properties;
    private final RestClient restClient;
    private volatile boolean warnedNotConfigured = false;

    // The "turnstileRestClientBuilder" qualifier picks RestClientTimeoutConfig's dedicated,
    // timeout-bounded builder in production. A test passing its own plain RestClient.builder()
    // (optionally MockRestServiceServer-bound) directly to this constructor bypasses Spring's
    // injection entirely, so the qualifier has no effect there.
    public TurnstileVerificationService(TurnstileProperties properties,
                                         @Qualifier("turnstileRestClientBuilder") RestClient.Builder restClientBuilder) {
        this.properties = properties;
        this.restClient = restClientBuilder.build();
    }

    /** Which failure class a verification attempt landed in - see this class's own Javadoc. */
    public enum Outcome {
        SUCCESS,
        /** Turnstile not configured on this deployment - treated as "allow", same as before. */
        NOT_CONFIGURED,
        /** No token was submitted at all (widget never rendered/solved, or form tampered with). */
        MISSING_TOKEN,
        /** Cloudflare's own "timeout-or-duplicate": the token expired, or was already used. */
        EXPIRED_OR_DUPLICATE,
        /** Cloudflare rejected the token for any other reason. */
        INVALID_TOKEN,
        /** This server could not reach/parse a response from Cloudflare's siteverify endpoint. */
        CONNECTIVITY_ERROR
    }

    public record VerificationResult(Outcome outcome, List<String> errorCodes) {
        public boolean passed() {
            return outcome == Outcome.SUCCESS || outcome == Outcome.NOT_CONFIGURED;
        }
    }

    /** Backward-compatible boolean form for every caller that only needs pass/fail. */
    public boolean verify(String token, String remoteIp) {
        return verifyDetailed(token, remoteIp).passed();
    }

    /**
     * Same check as {@link #verify}, but with enough detail for a caller (the hosted login page,
     * specifically) to show a user why verification failed instead of one generic message.
     * Never logs the token itself, the user's password, or any other credential - only
     * Cloudflare's own error-codes, which describe the failure class, not the token's content.
     */
    public VerificationResult verifyDetailed(String token, String remoteIp) {
        if (!StringUtils.hasText(properties.getSecretKey())) {
            if (!warnedNotConfigured) {
                log.warn("Turnstile is not configured (app.turnstile.secret-key / TURNSTILE_SECRET_KEY is empty) "
                        + "- captcha verification is DISABLED on all forms. See ARCHITECTURE.md for how to enable it.");
                warnedNotConfigured = true;
            }
            return new VerificationResult(Outcome.NOT_CONFIGURED, List.of());
        }

        if (!StringUtils.hasText(token)) {
            return new VerificationResult(Outcome.MISSING_TOKEN, List.of());
        }

        // Reused across every retry of THIS attempt, never regenerated per retry - that is what
        // tells Cloudflare a retry is the same evaluation, not a second, independent submission.
        String idempotencyKey = UUID.randomUUID().toString();

        String lastConnectivityError = null;
        for (int attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            try {
                CloudflareSiteverifyResponse result = callSiteverify(token, remoteIp, idempotencyKey);
                if (result == null) {
                    return new VerificationResult(Outcome.INVALID_TOKEN, List.of());
                }
                if (result.success()) {
                    return new VerificationResult(Outcome.SUCCESS, List.of());
                }
                List<String> codes = result.errorCodes() == null ? List.of() : result.errorCodes();
                Outcome outcome = codes.contains("timeout-or-duplicate")
                        ? Outcome.EXPIRED_OR_DUPLICATE
                        : Outcome.INVALID_TOKEN;
                log.warn("Turnstile verification rejected by Cloudflare: error-codes={}", codes);
                // Cloudflare has already evaluated this token and said no - retrying would not
                // change that outcome, so this returns immediately rather than looping further.
                return new VerificationResult(outcome, codes);
            } catch (RestClientException e) {
                lastConnectivityError = e.getMessage();
                log.warn("Turnstile verification call failed (attempt {}/{}, idempotencyKey={}): {}",
                        attempt, MAX_ATTEMPTS, idempotencyKey, lastConnectivityError);
            }
        }
        log.error("Turnstile verification unreachable after {} attempt(s), idempotencyKey={}: {}",
                MAX_ATTEMPTS, idempotencyKey, lastConnectivityError);
        return new VerificationResult(Outcome.CONNECTIVITY_ERROR, List.of());
    }

    private CloudflareSiteverifyResponse callSiteverify(String token, String remoteIp, String idempotencyKey) {
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("secret", properties.getSecretKey());
        form.add("response", token);
        form.add("idempotency_key", idempotencyKey);
        if (StringUtils.hasText(remoteIp)) {
            form.add("remoteip", remoteIp);
        }
        return restClient.post()
                .uri(VERIFY_URL)
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .body(form)
                .retrieve()
                .body(CloudflareSiteverifyResponse.class);
    }

    /** Whether server-side verification is configured. Native credential login fails closed when it is not. */
    public boolean isConfigured() {
        return StringUtils.hasText(properties.getSecretKey());
    }

    /** Cloudflare's actual siteverify response shape - error-codes is the field this used to discard. */
    private record CloudflareSiteverifyResponse(
            boolean success,
            @JsonProperty("error-codes") List<String> errorCodes) {
    }
}
