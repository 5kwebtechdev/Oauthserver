package com.pkce.authserver.security;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/**
 * Resolves the OAuth2/OIDC issuer per request instead of a single fixed value, so this one
 * auth-server instance can correctly answer both a direct domain (auth.supermeapp.com) and the
 * same traffic fronted by the API gateway (devapis.supermeapp.com, which the gateway forwards
 * under an "/auth" prefix externally, stripped before it reaches this app) - each with the
 * issuer/endpoint URLs its own client actually expects. Confirmed live: before this, a direct-
 * domain build's OIDC client rejected the discovery document because its reported issuer
 * (hardcoded to the gateway's URL via AUTH_ISSUER) never matched the domain the client called,
 * and it silently retried discovery forever instead of ever reaching /oauth2/authorize.
 *
 * Only Host values in the allowlist below are honored - anything else (an unrecognized or
 * forged Host/X-Forwarded-Host) falls back to the configured default issuer, so a client can't
 * make this server advertise an arbitrary issuer just by sending a spoofed header.
 */
@Component
public class HostAwareIssuerResolver {

    @Value("${app.security.issuer}")
    private String defaultIssuer;

    // host -> issuer. Add an entry here (and point the matching domain's nginx/gateway config
    // at this instance) whenever another domain needs to serve this same auth server with its
    // own issuer. Dev and prod entries both live here since this is the same compiled code
    // deployed to both - each environment's own instance only ever receives requests for its
    // own domains, so the other environment's entries are simply unused there, not a risk.
    private static final Map<String, String> ISSUER_BY_HOST = Map.of(
            "auth.supermeapp.com", "https://auth.supermeapp.com",
            "devapis.supermeapp.com", "https://devapis.supermeapp.com/auth",
            "sso.supermeapp.com", "https://sso.supermeapp.com",
            "gateway.supermeapp.com", "https://gateway.supermeapp.com/auth"
    );

    public String resolve(HttpServletRequest request) {
        String host = request.getHeader("X-Forwarded-Host");
        if (host == null || host.isBlank()) {
            host = request.getServerName();
        }
        // X-Forwarded-Host can carry a comma-separated proxy chain and/or a port; only the
        // first hostname matters for this lookup.
        int comma = host.indexOf(',');
        if (comma >= 0) {
            host = host.substring(0, comma);
        }
        int colon = host.indexOf(':');
        if (colon >= 0) {
            host = host.substring(0, colon);
        }
        return ISSUER_BY_HOST.getOrDefault(host.trim(), defaultIssuer);
    }

    /**
     * Every issuer value a token minted by this instance can carry - the allowlisted ones plus
     * the default fallback. A single-issuer validator (e.g. JwtIssuerValidator) would reject a
     * token minted for any domain other than its one configured value; anything that validates
     * a token's "iss" claim against this instance's own tokens needs to accept all of these, not
     * just the default.
     */
    public Set<String> allowedIssuers() {
        Set<String> issuers = new HashSet<>(ISSUER_BY_HOST.values());
        issuers.add(defaultIssuer);
        return issuers;
    }
}
