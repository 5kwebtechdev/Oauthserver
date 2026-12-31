package com.pkce.authserver.web;

import com.pkce.authserver.security.HostAwareIssuerResolver;
import com.pkce.authserver.service.AndroidDevGoogleHandoffStore;
import com.pkce.authserver.service.TurnstileVerificationService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.oauth2.server.authorization.client.RegisteredClient;
import org.springframework.security.oauth2.server.authorization.client.RegisteredClientRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.URI;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;
import java.util.Optional;

/** Hosted Cloudflare check for Android DEV native Google sign-in; unrelated to website login. */
@RestController
@RequiredArgsConstructor
@Slf4j
public class AndroidDevGoogleTurnstileController {

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final long TRANSACTION_TTL_SECONDS = 300;
    private static final long TICKET_TTL_SECONDS = 300;

    private final AndroidDevGoogleHandoffStore handoffs;
    private final RegisteredClientRepository clients;
    private final TurnstileVerificationService turnstile;
    private final HostAwareIssuerResolver issuerResolver;

    @Value("${app.security.android-dev-client.id:}")
    private String androidClientId;
    @Value("${app.turnstile.site-key:}")
    private String turnstileSiteKey;

    /** Starts the browser-hosted check. Initiation data stays in the HTTPS request body. */
    @PostMapping("/v1/auth/android-dev/google/turnstile")
    public ResponseEntity<Map<String, Object>> initiate(@Valid @RequestBody InitiateRequest request,
            HttpServletRequest httpRequest) {
        String rid = httpRequest.getRequestId();
        log.info("[google-signin][initiate][requestId={}] received: clientId='{}' redirectUri='{}' "
                + "codeChallengeMethod='{}' remoteAddr='{}'",
                rid, request.clientId(), request.redirectUri(), request.codeChallengeMethod(),
                httpRequest.getRemoteAddr());
        if (!StringUtils.hasText(androidClientId) || !androidClientId.equals(request.clientId())) {
            log.warn("[google-signin][initiate][requestId={}] rejected: invalid_client - request clientId='{}', "
                    + "configured androidClientId='{}' (blank means not configured at all)",
                    rid, request.clientId(), androidClientId);
            return error(HttpStatus.BAD_REQUEST, "invalid_client", "Android DEV client is not available.");
        }
        RegisteredClient client = clients.findByClientId(androidClientId);
        if (client == null || !client.getRedirectUris().contains(request.redirectUri())) {
            log.warn("[google-signin][initiate][requestId={}] rejected: invalid_redirect_uri - requested '{}', "
                    + "registered redirect URIs for '{}': {}",
                    rid, request.redirectUri(), androidClientId,
                    client == null ? "client not found" : client.getRedirectUris());
            return error(HttpStatus.BAD_REQUEST, "invalid_redirect_uri",
                    "The redirect URI is not registered for this Android client.");
        }
        if (!"S256".equals(request.codeChallengeMethod())
                || !request.codeChallenge().matches("^[A-Za-z0-9_-]{43}$")) {
            log.warn("[google-signin][initiate][requestId={}] rejected: invalid_pkce - codeChallengeMethod='{}', "
                    + "codeChallenge length={}",
                    rid, request.codeChallengeMethod(), request.codeChallenge() == null ? -1 : request.codeChallenge().length());
            return error(HttpStatus.BAD_REQUEST, "invalid_pkce", "A valid S256 code challenge is required.");
        }

        String transaction = randomValue();
        handoffs.createTransaction(transaction, new AndroidDevGoogleHandoffStore.LoginAttempt(
                androidClientId, request.redirectUri(), request.codeChallenge(), request.googleNonce(),
                request.oidcNonce(), request.state()), Instant.now().plusSeconds(TRANSACTION_TTL_SECONDS));
        String securityCheckUrl = UriComponentsBuilder.fromUriString(issuerResolver.resolve(httpRequest))
                .path("/android-dev/google-security")
                .queryParam("transaction", transaction).build().encode().toUriString();
        log.info("[google-signin][initiate][requestId={}] accepted: transaction={} expires_in={}s redirectUri='{}'",
                rid, shortId(transaction), TRANSACTION_TTL_SECONDS, request.redirectUri());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).header("Pragma", "no-cache")
                .body(Map.of("transactionId", transaction, "securityCheckUrl", securityCheckUrl,
                        "expires_in", TRANSACTION_TTL_SECONDS));
    }

    /**
     * The Custom Tab opens this auth-hosted page. The Cloudflare widget has been removed from
     * native Google sign-in (kept only on the plain email/password /login form, see
     * TurnstileLoginFilter) - this now issues the handoff ticket immediately and redirects back
     * to the app without requiring any check, keeping the existing initiate/exchange contract so
     * the Android app needs no changes.
     */
    @GetMapping("/android-dev/google-security")
    public ResponseEntity<Void> securityPage(@RequestParam("transaction") String transaction,
            HttpServletRequest httpRequest) {
        String rid = httpRequest.getRequestId();
        log.info("[google-signin][security-page][requestId={}] opened: transaction={} remoteAddr='{}' "
                + "userAgent='{}'", rid, shortId(transaction), httpRequest.getRemoteAddr(),
                httpRequest.getHeader("User-Agent"));
        Optional<AndroidDevGoogleHandoffStore.LoginAttempt> attempt = handoffs.findTransaction(transaction);
        if (attempt.isEmpty()) {
            log.info("[google-signin][security-page][requestId={}] transaction={} not found - either never "
                    + "existed, already expired past its {}s window, or was already turned into a ticket/"
                    + "cancelled earlier. Redirecting back to the app silently, no error text shown.",
                    rid, shortId(transaction), TRANSACTION_TTL_SECONDS);
            return redirectToAppSilently("transaction_not_found", rid);
        }

        String ticket = randomValue();
        Optional<AndroidDevGoogleHandoffStore.LoginAttempt> issued = handoffs.issueTicket(
                transaction, ticket, Instant.now().plusSeconds(TICKET_TTL_SECONDS));
        if (issued.isEmpty()) {
            log.info("[google-signin][security-page][requestId={}] transaction={} found but issueTicket() "
                    + "returned empty - lost a race against a concurrent request for the same transaction, "
                    + "or it expired in the instant between findTransaction and issueTicket. Redirecting back "
                    + "to the app silently, no error text shown.", rid, shortId(transaction));
            return redirectToAppSilently("ticket_issue_failed", rid);
        }
        log.info("[google-signin][security-page][requestId={}] transaction={} issued ticket={} (valid {}s), "
                + "redirecting to registered redirectUri='{}'",
                rid, shortId(transaction), shortId(ticket), TICKET_TTL_SECONDS, issued.get().redirectUri());
        URI callback = UriComponentsBuilder.fromUriString(issued.get().redirectUri())
                .queryParam("android_google_ticket", ticket)
                .queryParam("state", issued.get().state()).build().encode().toUri();
        return ResponseEntity.status(HttpStatus.FOUND).location(callback)
                .cacheControl(CacheControl.noStore()).header("Pragma", "no-cache").build();
    }

    /**
     * An expired/invalid transaction has no stored redirectUri or state to redirect with, so
     * this falls back to the Android DEV client's own registered redirect URI with no query
     * parameters at all - the app's AuthWebViewPolicy still recognizes it as the callback
     * scheme/host/path and closes the WebView immediately, with no readable text ever rendered
     * on screen. The app's own validation (missing ticket/state) then surfaces its own generic
     * "please try again" message instead of a blank page with backend error text on it.
     */
    private ResponseEntity<Void> redirectToAppSilently(String reason, String requestId) {
        RegisteredClient client = clients.findByClientId(androidClientId);
        if (client == null || client.getRedirectUris().isEmpty()) {
            // No registered redirect to send the user to at all; nothing safe to redirect to,
            // so end the request with no body rather than render any error text.
            log.error("[google-signin][security-page][requestId={}] reason={}: no registered redirect URI for "
                    + "client '{}' ({}) - cannot redirect back to the app at all. Check the Android DEV client "
                    + "registration (app.security.android-dev-client.redirect-uris).",
                    requestId, reason, androidClientId, client == null ? "client not found" : "no redirect URIs");
            return ResponseEntity.status(HttpStatus.NO_CONTENT).cacheControl(CacheControl.noStore()).build();
        }
        URI fallback = URI.create(client.getRedirectUris().iterator().next());
        log.info("[google-signin][security-page][requestId={}] reason={}: falling back to registered "
                + "redirectUri='{}' with no query parameters", requestId, reason, fallback);
        return ResponseEntity.status(HttpStatus.FOUND).location(fallback)
                .cacheControl(CacheControl.noStore()).header("Pragma", "no-cache").build();
    }

    /** Cloudflare posts its response to this same-origin endpoint; the CAPTCHA token is never redirected. */
    @PostMapping(value = "/android-dev/google-security/complete", consumes = "application/x-www-form-urlencoded")
    public ResponseEntity<String> completeHostedCheck(@RequestParam("transaction") String transaction,
            @RequestParam(name = "cf-turnstile-response", required = false) String captcha,
            HttpServletRequest request) {
        Optional<AndroidDevGoogleHandoffStore.LoginAttempt> attempt = handoffs.findTransaction(transaction);
        if (attempt.isEmpty()) {
            return html(HttpStatus.GONE, simplePage("Security check expired", "Start Google sign-in again."));
        }
        if (!turnstile.verify(captcha, request.getRemoteAddr())) {
            CsrfToken csrf = (CsrfToken) request.getAttribute(CsrfToken.class.getName());
            return html(HttpStatus.UNAUTHORIZED, renderSecurityPage(transaction,
                    csrf == null ? null : csrf.getParameterName(), csrf == null ? null : csrf.getToken(),
                    "The check was not accepted. Complete it again to continue."));
        }

        String ticket = randomValue();
        Optional<AndroidDevGoogleHandoffStore.LoginAttempt> issued = handoffs.issueTicket(
                transaction, ticket, Instant.now().plusSeconds(TICKET_TTL_SECONDS));
        if (issued.isEmpty()) {
            return html(HttpStatus.GONE, simplePage("Security check expired", "Start Google sign-in again."));
        }
        URI callback = UriComponentsBuilder.fromUriString(issued.get().redirectUri())
                .queryParam("android_google_ticket", ticket)
                .queryParam("state", issued.get().state()).build().encode().toUri();
        return ResponseEntity.status(HttpStatus.FOUND).location(callback)
                .cacheControl(CacheControl.noStore()).header("Pragma", "no-cache").build();
    }

    @PostMapping("/v1/auth/android-dev/google/turnstile/cancel")
    public ResponseEntity<Map<String, Object>> cancel(@Valid @RequestBody CancelRequest request,
            HttpServletRequest httpRequest) {
        String rid = httpRequest.getRequestId();
        boolean cancelled = handoffs.cancelTransaction(request.transactionId());
        if (cancelled) {
            log.info("""

                    ===================================================================
                      GOOGLE SIGN-IN CANCEL  [requestId={}]  RESULT: SUCCESS
                    ===================================================================
                      transaction : {}
                      cancelled   : true
                    ===================================================================""",
                    rid, shortId(request.transactionId()));
        } else {
            // cancelled=false alone doesn't say WHY - describeTransactionState() reads the row
            // back (read-only, only for this log) to give the actual reason instead of leaving
            // it a mystery every time this is seen in the logs.
            String reason = handoffs.describeTransactionState(request.transactionId());
            log.info("""

                    ===================================================================
                      GOOGLE SIGN-IN CANCEL  [requestId={}]  RESULT: NOT CANCELLED
                    ===================================================================
                      transaction : {}
                      cancelled   : false
                      reason      : {}
                    ===================================================================""",
                    rid, shortId(request.transactionId()), field(reason));
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Map.of("cancelled", cancelled));
    }

    /** Readable log value: {@code **MISSING**} for a null/blank field, the value otherwise. */
    private static String field(Object value) {
        if (value == null) return "**MISSING**";
        String s = value.toString();
        return s.isBlank() ? "**MISSING**" : s;
    }

    private String renderSecurityPage(String transaction, String csrfName, String csrfToken, String error) {
        String csrfField = csrfName == null || csrfToken == null ? ""
                : "<input type=\"hidden\" name=\"" + escape(csrfName) + "\" value=\"" + escape(csrfToken) + "\">";
        String errorBlock = error == null ? "" : "<p role=\"alert\" style=\"color:#b42318\">" + escape(error) + "</p>";
        return """
                <!doctype html><html lang="en"><head><meta charset="utf-8">
                <meta name="viewport" content="width=device-width,initial-scale=1">
                <meta name="referrer" content="no-referrer"><title>Security check | SuperMe</title>
                <style>body{font:16px system-ui,sans-serif;max-width:32rem;margin:12vh auto;padding:1.5rem;color:#26213a}
                h1{color:#482779}button{margin-top:1rem;padding:.7rem 1.3rem;border:0;border-radius:.5rem;background:#482779;color:white}</style>
                <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
                </head><body><h1>Security check</h1><p>Complete the check to continue with Google.</p>
                %s<form id="check" method="post" action="/android-dev/google-security/complete">
                %s<input type="hidden" name="transaction" value="%s">
                <div class="cf-turnstile" data-sitekey="%s" data-action="android_google"
                     data-callback="turnstileComplete" data-expired-callback="turnstileExpired"></div>
                <button id="continue" type="submit" disabled>Continue</button></form>
                <script>function turnstileComplete(token){document.getElementById('continue').disabled=false;
                document.getElementById('check').requestSubmit();}
                function turnstileExpired(){document.getElementById('continue').disabled=true;}</script>
                </body></html>
                """.formatted(errorBlock, csrfField, escape(transaction), escape(turnstileSiteKey));
    }

    private static String simplePage(String title, String message) {
        return "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>"
                + escape(title) + "</title><h1>" + escape(title) + "</h1><p>" + escape(message) + "</p></html>";
    }

    private static String escape(String value) {
        return value == null ? "" : value.replace("&", "&amp;").replace("\"", "&quot;")
                .replace("<", "&lt;").replace(">", "&gt;").replace("'", "&#39;");
    }

    private static String randomValue() {
        byte[] bytes = new byte[32]; RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    /** Logs can't contain the real transaction token - this is only enough to correlate log lines. */
    private static String shortId(String transaction) {
        return transaction == null || transaction.length() < 8 ? "***" : transaction.substring(0, 8) + "...";
    }

    private static ResponseEntity<Map<String, Object>> error(HttpStatus status, String error, String description) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).header("Pragma", "no-cache")
                .body(Map.of("error", error, "error_description", description));
    }

    private static ResponseEntity<String> html(HttpStatus status, String html) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).header("Pragma", "no-cache")
                .contentType(MediaType.TEXT_HTML)
                .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src https://challenges.cloudflare.com 'unsafe-inline'; connect-src https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; worker-src blob:; img-src data: https://challenges.cloudflare.com; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")
                .header("X-Content-Type-Options", "nosniff").body(html);
    }

    public record InitiateRequest(@NotBlank String clientId, @NotBlank String redirectUri,
            @NotBlank @Pattern(regexp = "^[A-Za-z0-9_-]{43}$") String codeChallenge,
            @NotBlank String codeChallengeMethod,
            @NotBlank @Pattern(regexp = "^[A-Za-z0-9_-]{22,128}$") String googleNonce,
            @NotBlank @Pattern(regexp = "^[A-Za-z0-9_-]{22,128}$") String oidcNonce,
            @NotBlank @Pattern(regexp = "^[A-Za-z0-9_-]{22,128}$") String state) { }
    public record CancelRequest(@NotBlank @Pattern(regexp = "^[A-Za-z0-9_-]{43}$") String transactionId) { }
}
