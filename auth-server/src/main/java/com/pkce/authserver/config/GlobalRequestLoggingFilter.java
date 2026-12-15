package com.pkce.authserver.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.ContentCachingRequestWrapper;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Logs every request this server handles - method, URI, response status, caller IP and, for
 * JSON or form bodies, the payload - mirroring SuperMeBE's own RequestLoggingFilter so any
 * endpoint's failure (login, register, token exchange, OTP, claim-listing, admin) can be traced
 * from this one log alone, not just /api/auth/register.
 *
 * Registered as a plain servlet filter (not part of the Spring Security chain) with the
 * earliest possible order, so it also sees requests rejected before Spring Security runs, and
 * requests to endpoints that carry no security config at all. The request body is read via
 * ContentCachingRequestWrapper so the real handler downstream still gets to consume it.
 *
 * Known-sensitive values are redacted before logging - this filter exists to make debugging
 * easier, never to put a password, OTP, Google ID token, access/refresh token, client secret or
 * OAuth authorization code into a log file. PKCE's code_verifier/code_challenge are left
 * visible on purpose: they're single-use per authorization attempt and seeing them is often the
 * only way to tell why a token exchange failed.
 */
@Component
@Order(Integer.MIN_VALUE + 1)
public class GlobalRequestLoggingFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(GlobalRequestLoggingFilter.class);
    private static final int MAX_PAYLOAD_LOG_LENGTH = 4000;

    // JSON: any key ending in password/otp/token/secret (fooPassword, otp, idToken,
    // accessToken, refreshToken, googleIdToken, clientSecret, client_secret, ...).
    private static final Pattern JSON_SENSITIVE_SUFFIX = Pattern.compile(
            "(?i)(\"[a-zA-Z0-9_]*(?:password|otp|token|secret)\"\\s*:\\s*)\"[^\"]*\"");
    // JSON: the OAuth authorization "code" field specifically (exact key, not e.g. referralCode).
    private static final Pattern JSON_CODE_FIELD = Pattern.compile(
            "(?i)(\"code\"\\s*:\\s*)\"[^\"]*\"");
    // application/x-www-form-urlencoded or a query string: same two cases, key=value form.
    private static final Pattern FORM_SENSITIVE_SUFFIX = Pattern.compile(
            "(?i)([a-zA-Z0-9_]*(?:password|otp|token|secret)=)[^&\\s]*");
    private static final Pattern FORM_CODE_FIELD = Pattern.compile(
            "(?i)(?<![a-zA-Z0-9_])(code=)[^&\\s]*");

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                     HttpServletResponse response,
                                     FilterChain filterChain) throws ServletException, IOException {

        boolean cacheable = isLoggableBody(request);
        HttpServletRequest requestToUse = cacheable ? new ContentCachingRequestWrapper(request) : request;

        long startNanos = System.nanoTime();
        Throwable thrown = null;
        try {
            filterChain.doFilter(requestToUse, response);
        } catch (Throwable t) {
            // Rethrown as-is below - caught only so the Android debugging fields (status,
            // elapsed, headers) still get logged for a request that blew up instead of just
            // returning a status, and so the actual exception/stack trace is visible here
            // rather than only in whatever handles it further up (or not at all, for the
            // "Could not open sign in" / "Unable to connect" class of client-reported failures
            // where the client gives no detail of its own).
            thrown = t;
            throw t;
        } finally {
            long elapsedMs = (System.nanoTime() - startNanos) / 1_000_000;
            String uri = request.getRequestURI();
            String query = request.getQueryString();
            // User-Agent/Origin/Referer: the difference between a real Android app request (a
            // Custom Tabs / okhttp user agent, Origin absent or the app's own scheme) and the
            // Cloudflare-proxied browser noise that otherwise looks identical in method+URI+IP -
            // without these there is no way to tell, from this log alone, whether a failed
            // Android sign-in attempt ever actually reached this server or failed before that
            // (DNS, TLS, Custom Tabs launch) with nothing to show here at all.
            log.info("HTTP {} {}{} -> {} remoteAddr={} elapsedMs={} userAgent=\"{}\" origin=\"{}\" referer=\"{}\"{}",
                    request.getMethod(),
                    uri,
                    query != null ? "?" + redactForm(query) : "",
                    response.getStatus(),
                    request.getRemoteAddr(),
                    elapsedMs,
                    nullToDash(request.getHeader("User-Agent")),
                    nullToDash(request.getHeader("Origin")),
                    nullToDash(request.getHeader("Referer")),
                    thrown != null ? " threw=" + thrown.getClass().getName() + ": " + thrown.getMessage() : "");

            if (thrown != null) {
                log.error("Unhandled exception while processing {} {}", request.getMethod(), uri, thrown);
            }

            if (cacheable) {
                String payload = extractPayload((ContentCachingRequestWrapper) requestToUse);
                if (!payload.isEmpty()) {
                    boolean isJson = isJsonBody(request);
                    log.info("Payload for {} {}: {}", request.getMethod(), uri,
                            isJson ? redactJson(payload) : redactForm(payload));
                }
            }
        }
    }

    private static String nullToDash(String value) {
        return value == null ? "-" : value;
    }

    private boolean isJsonBody(HttpServletRequest request) {
        String contentType = request.getContentType();
        return contentType != null && contentType.toLowerCase().contains("application/json");
    }

    private boolean isLoggableBody(HttpServletRequest request) {
        String contentType = request.getContentType();
        if (contentType == null) {
            return false;
        }
        String lower = contentType.toLowerCase();
        return lower.contains("application/json") || lower.contains("application/x-www-form-urlencoded");
    }

    private String extractPayload(ContentCachingRequestWrapper wrapper) {
        byte[] buf = wrapper.getContentAsByteArray();
        if (buf.length == 0) {
            return "";
        }
        int length = Math.min(buf.length, MAX_PAYLOAD_LOG_LENGTH);
        String payload = new String(buf, 0, length, StandardCharsets.UTF_8);
        return length < buf.length ? payload + "...(truncated)" : payload;
    }

    private static String redactJson(String body) {
        Matcher m = JSON_SENSITIVE_SUFFIX.matcher(body);
        String redacted = m.replaceAll("$1\"[REDACTED]\"");
        Matcher m2 = JSON_CODE_FIELD.matcher(redacted);
        return m2.replaceAll("$1\"[REDACTED]\"");
    }

    private static String redactForm(String body) {
        Matcher m = FORM_SENSITIVE_SUFFIX.matcher(body);
        String redacted = m.replaceAll("$1[REDACTED]");
        Matcher m2 = FORM_CODE_FIELD.matcher(redacted);
        return m2.replaceAll("$1[REDACTED]");
    }
}
