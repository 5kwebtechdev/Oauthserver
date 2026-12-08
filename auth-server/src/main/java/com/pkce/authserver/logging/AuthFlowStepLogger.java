package com.pkce.authserver.logging;

import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

/**
 * Prints one step of a login / authorization-code / token-issuance attempt, framed by dashed
 * separator lines, into the normal application log - so every step belonging to the same login
 * can be found and read together (grep between a pair of separators) instead of being buried in
 * unrelated request noise. Writes through the ordinary slf4j root config (same file/console
 * appenders as everything else), at INFO, so no logback change was needed to see these.
 */
@Slf4j
@Component
public class AuthFlowStepLogger {

    private static final String LINE =
            "----------------------------------------------------------------------";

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
        StringBuilder body = new StringBuilder();
        body.append('\n').append(LINE)
                .append("\nSTEP      : ").append(step)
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
