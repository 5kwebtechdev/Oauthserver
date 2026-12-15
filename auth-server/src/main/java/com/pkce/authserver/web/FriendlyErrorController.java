package com.pkce.authserver.web;

import jakarta.servlet.RequestDispatcher;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.error.ErrorController;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseBody;

import java.net.URI;
import java.util.Map;

/**
 * Sends browser errors back to the auth-server sign-in page instead of showing the
 * Spring Boot Whitelabel page. JSON clients receive a small, safe error response.
 */
@Controller
public class FriendlyErrorController implements ErrorController {

    private static final Logger log = LoggerFactory.getLogger(FriendlyErrorController.class);
    private static final String MESSAGE = "Something went wrong. Please try again.";

    // Was hardcoded to the prod domain - broke the dev auth server (main branch, now the
    // same codebase as authprod) by sending its own error redirects to the PROD login page
    // instead of its own. Each environment supplies its own value via AUTH_SERVER_LOGIN_URL;
    // the default below matches prod's previous hardcoded behavior unchanged.
    @Value("${app.security.login-url:https://authprod.supermeapp.com/login}")
    private String loginUrl = "https://authprod.supermeapp.com/login";

    @RequestMapping("${server.error.path:${error.path:/error}}")
    @ResponseBody
    public ResponseEntity<?> error(HttpServletRequest request) {
        HttpStatus status = resolveStatus(request);
        logErrorDispatch(request, status);
        String accept = request.getHeader("Accept");
        boolean jsonRequested = accept != null && accept.contains(MediaType.APPLICATION_JSON_VALUE)
                && !accept.contains(MediaType.TEXT_HTML_VALUE);
        if (jsonRequested) {
            return ResponseEntity.status(status)
                    .contentType(MediaType.APPLICATION_JSON)
                    .header("Cache-Control", "no-store, no-cache, must-revalidate")
                    .body(Map.of("status", status.value(), "error", status.getReasonPhrase(), "message", MESSAGE));
        }

        Object originalUri = request.getAttribute(RequestDispatcher.ERROR_REQUEST_URI);

        // A rejected login POST (for example, an expired CSRF token) should get a fresh
        // login page. A failure while serving the GET /login itself must not loop.
        if (isLoginPage(originalUri) && "POST".equalsIgnoreCase(request.getMethod())) {
            return redirectToLogin();
        }

        // OAuth/API errors must retain their protocol status instead of being converted
        // into a sign-in redirect (for example, invalid redirect_uri and logout hints).
        // Also avoid a redirect loop if the sign-in page itself is unavailable.
        if (isLoginPage(originalUri) || isProtocolEndpoint(originalUri)) {
            return ResponseEntity.status(status)
                    .contentType(MediaType.TEXT_HTML)
                    .header("Cache-Control", "no-store, no-cache, must-revalidate")
                    .body("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><title>Request unavailable</title>"
                            + "<p>The request could not be completed. Please try again.</p>"
                            + "<a href=\"" + loginUrl + "\">Open sign in</a></html>");
        }

        return redirectToLogin();
    }

    private ResponseEntity<Void> redirectToLogin() {
        return ResponseEntity.status(HttpStatus.FOUND)
                .location(URI.create(loginUrl))
                .header("Cache-Control", "no-store, no-cache, must-revalidate")
                .build();
    }

    private boolean isLoginPage(Object originalUri) {
        if (!(originalUri instanceof String path)) {
            return false;
        }
        return "/login".equals(path) || "/adminlogin".equals(path) || "/apklogin".equals(path);
    }

    private boolean isProtocolEndpoint(Object originalUri) {
        if (!(originalUri instanceof String path)) {
            return false;
        }
        return path.startsWith("/oauth2/") || path.startsWith("/.well-known/")
                || path.startsWith("/connect/") || path.startsWith("/api/") || path.startsWith("/v1/");
    }

    // This controller is the actual final destination for every error dispatch (an uncaught
    // exception, or a non-2xx status with no handler), including the generic client-side
    // failures an Android app reports as "Could not open sign in" / "Unable to connect to
    // secure sign in" - without this, nothing here records which original request/exception
    // produced the friendly message the client ends up showing.
    private void logErrorDispatch(HttpServletRequest request, HttpStatus status) {
        Object originalUri = request.getAttribute(RequestDispatcher.ERROR_REQUEST_URI);
        Object originalMethod = request.getAttribute("jakarta.servlet.error.method");
        Throwable exception = (Throwable) request.getAttribute(RequestDispatcher.ERROR_EXCEPTION);
        if (exception != null) {
            log.error("Error dispatch: method={} originalUri={} status={} userAgent=\"{}\"",
                    originalMethod, originalUri, status.value(), request.getHeader("User-Agent"), exception);
        } else {
            log.warn("Error dispatch: method={} originalUri={} status={} userAgent=\"{}\" (no exception attribute - plain non-2xx status)",
                    originalMethod, originalUri, status.value(), request.getHeader("User-Agent"));
        }
    }

    private HttpStatus resolveStatus(HttpServletRequest request) {
        Object statusAttribute = request.getAttribute(RequestDispatcher.ERROR_STATUS_CODE);
        if (statusAttribute instanceof Number statusNumber) {
            HttpStatus resolved = HttpStatus.resolve(statusNumber.intValue());
            if (resolved != null) {
                return resolved;
            }
        }
        return HttpStatus.INTERNAL_SERVER_ERROR;
    }
}
