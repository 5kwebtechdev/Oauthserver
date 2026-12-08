package com.pkce.authserver.logging;

import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.concurrent.atomic.AtomicInteger;

/**
 * Prints one step of a login / authorization-code / token-issuance attempt, framed by dashed
 * separator lines, into the normal application log - so every step belonging to the same login
 * can be found and read together (grep between a pair of separators) instead of being buried in
 * unrelated request noise. Writes through the ordinary slf4j root config (same file/console
 * appenders as everything else), at INFO, so no logback change was needed to see these.
 *
 * Steps within the SAME request are numbered 1, 2, 3... (AuthFlowStepSequenceFilter resets the
 * counter at the start of every request and clears it at the end, so it never leaks across a
 * pooled Tomcat thread reused for an unrelated later request). An event that is not part of one
 * discrete login/logout attempt - a refresh-token rotation, which happens on its own later
 * request with no "login" around it - is logged with generalStep() instead: unnumbered, so it
 * doesn't look like step N of some login that never otherwise occurred on that request.
 */
@Slf4j
@Component
public class AuthFlowStepLogger {

    private static final String LINE =
            "----------------------------------------------------------------------";

    private static final ThreadLocal<AtomicInteger> SEQUENCE = new ThreadLocal<>();

    public void resetSequence() {
        SEQUENCE.set(new AtomicInteger(0));
    }

    public void clearSequence() {
        SEQUENCE.remove();
    }

    /**
     * @param step       what happened, in a few words, upper case ("CREDENTIALS CHECKED")
     * @param clientType WEB, ANDROID, ADMIN or UNKNOWN - see AuthClientClassifier
     * @param clientId   the OAuth client_id this step belongs to, or null if not yet known
     * @param identifier the email/phone the user is signing in as, or null
     * @param result     SUCCESS, FAILURE or a short outcome word
     * @param detail     anything step-specific worth knowing; null/blank is omitted
     */
    public void step(String step, String clientType, String clientId, String identifier,
                      String result, String detail) {
        AtomicInteger counter = SEQUENCE.get();
        String label = counter == null ? "STEP" : "STEP " + counter.incrementAndGet();
        write(label, step, clientType, clientId, identifier, result, detail);
    }

    /** Same formatting, but never numbered - for events outside a discrete login/logout attempt. */
    public void generalStep(String step, String clientType, String clientId, String identifier,
                             String result, String detail) {
        write("STEP (general)", step, clientType, clientId, identifier, result, detail);
    }

    private void write(String label, String step, String clientType, String clientId, String identifier,
                        String result, String detail) {
        StringBuilder body = new StringBuilder();
        body.append('\n').append(LINE)
                .append('\n').append(label).append("    : ").append(step)
                .append("\nClient    : ").append(clientType == null ? "UNKNOWN" : clientType);
        if (clientId != null && !clientId.isBlank()) {
            body.append(" (").append(clientId).append(')');
        }
        body.append("\nIdentifier: ").append(identifier == null || identifier.isBlank() ? "(none)" : identifier)
                .append("\nResult    : ").append(result == null ? "N/A" : result);
        if (detail != null && !detail.isBlank()) {
            body.append("\nDetail    : ").append(detail);
        }
        body.append('\n').append(LINE);
        log.info(body.toString());
    }
}
